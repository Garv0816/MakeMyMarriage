import { Types } from 'mongoose'
import {
  accessTime,
  denied,
  modules,
  isOwner,
  membershipFilter,
} from '../modules/weddings/common.js'

export const levels = ['none', 'view', 'edit', 'manage']
export const roles = ['owner', 'co-owner', 'organizer', 'finance-manager', 'photographer']
const manage = Object.fromEntries(modules.map((m) => [m, 'manage']))
const presets = {
  owner: manage,
  'co-owner': manage,
  organizer: {
    events: 'edit',
    calendar: 'view',
    guests: 'edit',
    invitations: 'edit',
    tasks: 'edit',
    vendors: 'view',
    albums: 'view',
  },
  'finance-manager': { finance: 'manage', vendors: 'edit', events: 'view', calendar: 'view' },
  photographer: { albums: 'edit', events: 'view', calendar: 'view' },
}
export const teamAdmin = (req) =>
  !!req.organizer?._id && (isOwner(req) || req.member?.role === 'co-owner')
export function permissions(member) {
  return Object.fromEntries(
    modules.map((k) => [k, member.permissions?.[k] ?? presets[member.role]?.[k] ?? 'none']),
  )
}
export function allowed(req, module, level = 'view') {
  return (
    !!req.member &&
    req.settings?.enabledModules?.includes(module) === true &&
    levels.indexOf(level) > 0 &&
    levels.indexOf(permissions(req.member)[module]) >= levels.indexOf(level)
  )
}
export const requireLevel = (module, level) => (req, res, next) => {
  if (!allowed(req, module, level)) denied()
  next()
}
export function eventAllowed(member, id) {
  return (
    member.scope === 'all' ||
    (member.scope === 'selected' && !!id && member.eventIds.some((e) => String(e) === String(id)))
  )
}
export const resources = {
  guestParties: 'guests',
  expenses: 'finance',
  gifts: 'gifts',
  budgets: 'finance',
  events: 'events',
  tasks: 'tasks',
  albums: 'albums',
  vendors: 'vendors',
}
export function privateSide(record) {
  return ['bride', 'groom'].includes(record.visibility) ? record.visibility : record.side
}
export function canRead(req, type, row, operation = 'view') {
  const now = accessTime(req)
  const module = resources[type]
  if (!module || !row || row.deletedAt || !allowed(req, module)) return false
  if (type === 'budgets' && !showBudget(req)) return false
  if (req.member.expiresAt && req.member.expiresAt <= now) return false
  if (operation === 'export' && !(isOwner(req) || req.member.exports?.includes(module)))
    return false
  if (!['view', 'export', 'download'].includes(operation)) return false
  if (type === 'guestParties' && req.member.scope !== 'all') return false
  if (type === 'vendors' && req.member.scope === 'selected') {
    if (!row.eventIds?.length || !row.eventIds.every((id) => eventAllowed(req.member, id)))
      return false
  } else if (!eventAllowed(req.member, type === 'events' ? row._id : row.eventId)) return false
  // Budget visibility is controlled by the wedding settings, including for the
  // initial wedding budget created before the owner shared the finance module.
  if (type === 'budgets' && !privateSide(row))
    return ['owner', 'finance', 'team', 'shared'].includes(row.visibility)
  if (row.visibility === 'owner' && !isOwner(req)) return false
  const side = privateSide(row)
  if (type === 'expenses' && !side && ['joint', 'owner'].includes(row.visibility)) return true
  if (type === 'gifts' && !['bride', 'groom'].includes(side)) return false
  if (row.visibility === 'private' && !['bride', 'groom'].includes(side)) return false
  if (
    row.visibility &&
    !['shared', 'joint', 'bride', 'groom', 'owner', 'private'].includes(row.visibility)
  )
    return false
  if (side === 'joint' || side === 'shared' || (!side && row.visibility === 'shared')) return true
  if (!side && ['events', 'tasks', 'vendors'].includes(type) && !row.visibility) return true
  if (!['bride', 'groom'].includes(side)) return false
  if (req.member.side === side) return true
  return (
    req.grants?.some(
      (g) =>
        g.resourceType === type &&
        String(g.resourceId) === String(row._id) &&
        g.side === side &&
        !g.revokedAt &&
        (!g.expiresAt || g.expiresAt > now),
    ) || false
  )
}
function delegateKey(id) {
  if (id instanceof Types.ObjectId) return id.toHexString()
  if (typeof id === 'string' && Types.ObjectId.isValid(id)) return id.toLowerCase()
  return null
}
export async function loadGrants(req, res, next) {
  await refreshGrants(req)
  next()
}
export async function refreshGrants(req, session) {
  if (!req.tenant || !req.organizer?._id || !req.master || !req.wedding?._id) denied()
  const now = accessTime(req)
  const grants = await req.tenant
    .collection('accessGrants')
    .find(
      {
        userId: req.organizer._id,
        revokedAt: null,
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      },
      { session },
    )
    .toArray()
  const delegateIds = new Set(grants.map((g) => delegateKey(g.grantedById)).filter(Boolean))
  if (!delegateIds.size) {
    req.grants = []
    return
  }
  const delegates = await req.master
    .collection('memberships')
    .find(
      {
        weddingId: req.wedding._id,
        userId: { $in: Array.from(delegateIds, (id) => new Types.ObjectId(id)) },
        role: { $in: ['owner', 'co-owner'] },
        ...membershipFilter(now),
      },
      { session },
    )
    .toArray()
  const byId = new Map(delegates.map((m) => [delegateKey(m.userId), m]))
  req.grants = grants.filter((g) => {
    const id = delegateKey(g.grantedById)
    const member = id && byId.get(id)
    return (
      member &&
      member.side === g.side &&
      permissions(member)[resources[g.resourceType]] === 'manage'
    )
  })
}
export function showBudget(req) {
  return (
    allowed(req, 'finance') &&
    (isOwner(req) ||
      req.settings.budgetVisibility === 'team' ||
      (req.settings.budgetVisibility === 'finance' && req.member.role === 'finance-manager'))
  )
}
