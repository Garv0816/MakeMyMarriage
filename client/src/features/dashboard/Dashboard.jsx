import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useParams, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard,
  CalendarDays,
  PartyPopper,
  ListChecks,
  Store,
  Users,
  Mail,
  Wallet,
  Gift,
  Images,
  Archive,
  UserRoundCog,
  Bell,
  Settings,
  LogOut,
  Menu,
  X,
  HardDrive,
  Plus,
  Clock,
  ChevronDown,
  ChevronsUpDown,
} from 'lucide-react'
import { useSession } from '../auth/Session'
import { useBottomBannerOffset } from '../planning/shared'
import { useData, useRequest } from '../weddings/api'
import { Button } from '@/components/ui/button'
import { BrandMark } from '@/components/common/BrandMark'
import { names, roleNames } from './labels'

const Team = lazy(() => import('./Team'))
const SettingsPanel = lazy(() => import('./Settings'))
const EventsPanel = lazy(() => import('../planning/EventsPanel'))
const CalendarPanel = lazy(() => import('../planning/CalendarPanel'))
const TasksPanel = lazy(() => import('../planning/TasksPanel'))
const VendorsPanel = lazy(() => import('../planning/VendorsPanel'))
const GuestsPanel = lazy(() => import('../guests/GuestsPanel'))
const InvitationsPanel = lazy(() => import('../guests/InvitationsPanel'))
const BudgetPanel = lazy(() => import('../finance/BudgetPanel'))
const GiftsPanel = lazy(() => import('../finance/GiftsPanel'))
const VaultPanel = lazy(() => import('../vault/VaultPanel'))

const icons = {
  overview: LayoutDashboard,
  calendar: CalendarDays,
  events: PartyPopper,
  tasks: ListChecks,
  vendors: Store,
  guests: Users,
  invitations: Mail,
  finance: Wallet,
  gifts: Gift,
  albums: Images,
  vault: Archive,
  team: UserRoundCog,
  settings: Settings,
}
const groups = [
  ['', 'overview', 'calendar'],
  ['Planning', 'events', 'tasks', 'vendors'],
  ['Guests', 'guests', 'invitations'],
  ['Finances', 'finance', 'gifts'],
  ['Memories & team', 'albums', 'vault', 'team', 'settings'],
]
const money = (v) =>
  v == null
    ? '—'
    : new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 2,
        minimumFractionDigits: 0,
      }).format(v / 100)
const date = (v, zone) =>
  new Date(v).toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: zone,
  })
const fmt = (v) => (v == null ? '—' : v.toLocaleString('en-IN'))
function days(d) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: d.zone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
      .formatToParts()
      .map((p) => [p.type, p.value]),
  )
  const diff = Math.round(
    (Date.parse(d.date) - Date.UTC(parts.year, parts.month - 1, parts.day)) / 86400000,
  )
  return diff > 0 ? diff + ' days remaining' : diff === 0 ? 'Wedding day' : 'Celebrated'
}
function Card({ title, children, id, badge }) {
  return (
    <section
      id={id}
      className="min-w-0 rounded-xl border border-outline-variant bg-surface-container-lowest p-5 md:p-6"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-sans text-lg font-semibold text-on-surface">{title}</h2>
        {badge}
      </div>
      {children}
    </section>
  )
}
function Empty({ children }) {
  return <p className="py-3 text-sm text-on-surface-variant">{children}</p>
}
function Metric({ title, value, icon: Icon, detail, accent = false }) {
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-on-surface-variant">{title}</p>
        <Icon size={18} className="shrink-0 text-primary" aria-hidden="true" />
      </div>
      <p
        className={`break-words font-headline text-3xl leading-tight font-semibold tabular-nums md:text-[34px] ${
          accent ? 'text-primary' : 'text-on-surface'
        }`}
      >
        {value}
      </p>
      <p className="text-xs text-on-surface-variant tabular-nums">{detail}</p>
    </section>
  )
}
function Feed({ rows, label }) {
  return rows.length ? (
    <div className="divide-y divide-outline-variant">
      {rows.map((r) => (
        <p className="py-3 text-sm text-on-surface" key={r.id}>
          {r.message}
        </p>
      ))}
    </div>
  ) : (
    <Empty>No {label} to show.</Empty>
  )
}
function Summary({ d }) {
  const b = d.budget
  const progress = b?.limitPaise ? Math.min(100, (100 * b.paidPaise) / b.limitPaise) : 0
  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {d.guests && (
          <Metric
            title="Total guests"
            icon={Users}
            value={fmt(d.guests.registered)}
            detail={d.guests.registered == null ? 'Assigned events only' : 'Registered people'}
          />
        )}
        {d.tasks && (
          <Metric
            title="Pending tasks"
            icon={ListChecks}
            value={fmt(d.tasks.pending)}
            detail="Open assignments"
          />
        )}
        {b && (
          <Metric
            title="Remaining budget"
            icon={Wallet}
            accent
            value={money(b.limitPaise == null ? null : b.limitPaise - b.paidPaise)}
            detail={b.limitPaise == null ? 'No budget set' : 'Based on visible payments'}
          />
        )}
        {d.storage && (
          <Metric
            title="Storage used"
            icon={HardDrive}
            value={(d.storage.usedBytes / 1000000).toFixed(1) + ' MB'}
            detail="of 500 MB"
          />
        )}
        {d.teamAdmin && (
          <Metric title="Organizers" icon={Users} value={d.teamSize} detail="of 20 team members" />
        )}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {d.enabledModules.includes('events') && (
          <Card title="Upcoming ceremonies">
            {d.upcoming.length ? (
              <div className="space-y-2.5">
                {d.upcoming.map((e) => (
                  <div
                    key={e.id}
                    className="rounded-lg border border-outline-variant bg-surface p-4"
                  >
                    <strong className="text-sm font-semibold text-on-surface">{e.name}</strong>
                    <p className="mt-0.5 text-xs text-on-surface-variant">
                      {date(e.startAt, d.zone)}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <Empty>No ceremonies scheduled yet.</Empty>
            )}
          </Card>
        )}
        {b && (
          <Card
            title="Budget overview"
            badge={
              b.limitPaise > 0 && (
                <span className="rounded bg-primary-container px-2.5 py-1 text-xs font-semibold text-on-primary-container tabular-nums">
                  {Math.round(progress)}% Used
                </span>
              )
            }
          >
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-outline-variant bg-surface p-4 text-sm">
              {[
                ['Budget', b.limitPaise],
                ['Committed', b.committedPaise],
                ['Paid', b.paidPaise],
                ['Outstanding', b.committedPaise - b.paidPaise],
              ].map(([k, v]) => (
                <div key={k}>
                  <p className="text-xs text-on-surface-variant">{k}</p>
                  <strong className="mt-0.5 block font-headline text-xl font-semibold text-on-surface tabular-nums">
                    {money(v)}
                  </strong>
                </div>
              ))}
            </div>
            {b.limitPaise > 0 && (
              <div className="mt-5 h-2 overflow-hidden rounded-full bg-surface-container">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-300"
                  style={{ width: progress + '%' }}
                />
              </div>
            )}
            <p className="mt-4 text-xs text-on-surface-variant">
              Only expenses you can access are included.
            </p>
          </Card>
        )}
        {d.guests && (
          <Card title="RSVP by ceremony">
            {d.guests.events.length ? (
              <div className="divide-y divide-outline-variant">
                {d.guests.events.map((e) => (
                  <div key={e.eventId} className="py-3 text-sm">
                    <strong className="font-semibold text-on-surface">{e.name}</strong>
                    <p className="mt-0.5 text-xs text-on-surface-variant tabular-nums">
                      {e.attending} attending · {e.maybe} maybe · {e.pending} pending · {e.declined}{' '}
                      declined
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <Empty>No ceremony replies to display.</Empty>
            )}
          </Card>
        )}
        {d.tasks && (
          <Card title="Task overview">
            {d.tasks.items.length ? (
              <div className="divide-y divide-outline-variant">
                {d.tasks.items.map((t) => (
                  <p key={t.id} className="py-3 text-sm text-on-surface">
                    {t.title}
                    {t.dueAt ? (
                      <span className="text-on-surface-variant"> · {date(t.dueAt, d.zone)}</span>
                    ) : null}
                  </p>
                ))}
              </div>
            ) : (
              <Empty>No pending tasks.</Empty>
            )}
          </Card>
        )}
        <Card
          title="Notifications"
          id="notifications"
          badge={
            d.notifications.length > 0 && (
              <span className="rounded bg-terracotta-container px-2.5 py-0.5 text-xs font-semibold text-on-terracotta-container tabular-nums">
                {d.notifications.length}
              </span>
            )
          }
        >
          <Feed rows={d.notifications} label="notifications" />
        </Card>
        <Card title="Recent activity">
          <Feed rows={d.activity} label="recent updates" />
        </Card>
      </div>
    </>
  )
}

export default function Dashboard() {
  const { id, section = 'overview' } = useParams()
  return <Workspace key={id} id={id} section={section} />
}
function Workspace({ id, section }) {
  const { profile, logout, call } = useSession()
  const { state } = useLocation()
  const url = 'weddings/' + id
  const { data: d, error, refresh } = useData(url + '/dashboard', 15000)
  const weddings = useData('weddings?limit=100', 30000)
  const navigate = useNavigate(),
    request = useRequest()
  const [menu, open] = useState(false)
  const [notice, show] = useState(state?.notice)
  const bannerOffset = useBottomBannerOffset()
  useEffect(() => {
    if (!d?.expiresAt) return
    const remaining = Date.parse(d.expiresAt) - Date.now()
    if (remaining > 2147483647) return
    const timeout = setTimeout(refresh, Math.max(0, remaining))
    return () => clearTimeout(timeout)
  }, [d?.expiresAt])
  if (!d)
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center space-y-4 bg-surface p-10">
        <p role={error ? 'alert' : 'status'} className="text-sm text-on-surface-variant">
          {error || 'Opening your wedding…'}
        </p>
        <Link className="text-sm font-semibold text-primary underline" to="/weddings">
          My Weddings
        </Link>
      </main>
    )
  const allowed = (k) =>
    k === 'overview' ||
    (k === 'team' && d.teamAdmin) ||
    (k === 'settings' && d.owner) ||
    d.enabledModules.includes(k)
  const path = (k) => '/' + url + (k === 'overview' ? '' : '/' + k)
  function item(k, mobile = false) {
    const Icon = icons[k]
    return (
      <Link
        key={k}
        to={path(k)}
        onClick={() => open(false)}
        aria-current={section === k ? 'page' : undefined}
        className={
          'flex min-h-11 items-center rounded-lg transition-colors duration-150 ' +
          (mobile
            ? 'flex-col justify-center gap-1 px-2 text-xs font-medium '
            : 'gap-3 px-3 text-sm font-medium ') +
          (section === k
            ? mobile
              ? 'text-primary font-semibold'
              : 'bg-primary text-on-primary'
            : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface')
        }
      >
        <Icon size={18} aria-hidden="true" />
        {mobile && k === 'overview' ? 'Home' : names[k]}
      </Link>
    )
  }
  async function accept() {
    try {
      await request(url + '/transfers/' + d.transferId + '/accept', 'POST', {})
      await call('GET')
      refresh()
      show('Ownership accepted.')
    } catch (e) {
      show(e.message)
    }
  }
  return (
    <div className="min-h-dvh bg-surface text-on-surface">
      {menu && (
        <button
          onClick={() => open(false)}
          aria-label="Close menu"
          className="fixed inset-0 z-20 bg-on-surface/25 lg:hidden"
        />
      )}
      <aside
        className={
          'fixed inset-y-0 left-0 z-30 flex w-64 flex-col justify-between overflow-auto border-r border-outline-variant bg-surface-container-low p-5 lg:flex ' +
          (menu ? 'flex' : 'hidden')
        }
      >
        <div className="flex flex-col gap-5">
          <div className="flex items-center justify-between px-1">
            <Link to="/weddings">
              <BrandMark size={26} />
            </Link>
            <button
              aria-label="Close"
              onClick={() => open(false)}
              className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container lg:hidden"
            >
              <X size={18} />
            </button>
          </div>
          <label className="block rounded-lg border border-outline-variant bg-surface-container-lowest p-3 text-xs">
            <span className="flex items-center justify-between font-semibold text-on-surface-variant">
              {roleNames[d.role]}
              <ChevronsUpDown size={14} aria-hidden="true" />
            </span>
            <select
              aria-label="Switch wedding"
              className="mt-1.5 w-full truncate bg-transparent text-sm font-semibold text-on-surface focus:outline-none"
              value={id}
              onChange={(e) =>
                navigate(e.target.value === 'all' ? '/weddings' : '/weddings/' + e.target.value)
              }
            >
              {!weddings.data?.some((w) => w.id === id) && (
                <option value={id}>{d.displayName}</option>
              )}
              {weddings.data?.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.displayName}
                </option>
              ))}
              <option value="all">My Weddings</option>
            </select>
          </label>
          <div className="flex flex-col gap-1">
            {groups.map(([group, ...keys]) => {
              const visible = keys.filter(allowed)
              if (!visible.length) return null
              if (!group) return <nav key="primary">{visible.map((k) => item(k))}</nav>
              return (
                <details key={group} open className="mt-2">
                  <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                    <span>{group}</span>
                    <ChevronDown size={14} className="faq-chevron transition-transform" />
                  </summary>
                  <nav className="mt-1 flex flex-col gap-0.5">{visible.map((k) => item(k))}</nav>
                </details>
              )
            })}
          </div>
        </div>
        <button
          className="mt-6 flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg border-t border-outline-variant px-3 pt-4 text-sm font-medium text-on-surface-variant transition-colors hover:text-on-surface"
          onClick={logout}
        >
          <LogOut size={17} aria-hidden="true" />
          Sign Out
        </button>
      </aside>
      <div className="lg:ml-64">
        <header className="sticky top-0 z-20 flex min-h-16 items-center gap-3 border-b border-outline-variant bg-surface px-5 md:px-8">
          <button
            className="rounded-lg p-2 text-on-surface hover:bg-surface-container-low lg:hidden"
            aria-label="Menu"
            onClick={() => open(true)}
          >
            <Menu size={20} />
          </button>
          <span className="mr-auto truncate text-xs text-on-surface-variant">
            {d.displayName} <span className="mx-1">/</span>{' '}
            <span className="font-semibold text-on-surface">{names[section] || 'Overview'}</span>
          </span>
          <Link
            to={path('overview') + '#notifications'}
            aria-label="Notifications"
            className="relative inline-flex size-10 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface transition-colors hover:bg-surface-container-low"
          >
            <Bell size={18} aria-hidden="true" />
            {d.notifications.length > 0 && (
              <span
                className="absolute top-2 right-2 size-2 rounded-full bg-terracotta"
                aria-hidden="true"
              />
            )}
          </Link>
          {d.teamAdmin && (
            <Link
              className="hidden min-h-10 items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold whitespace-nowrap text-on-primary transition-colors hover:bg-primary-hover md:flex"
              to={path('team')}
            >
              <Plus size={16} aria-hidden="true" />
              Invite Organizer
            </Link>
          )}
          <Link
            to="/profile"
            aria-label="Profile"
            className="flex items-center gap-2 border-l border-outline-variant pl-3 text-xs font-semibold text-on-surface"
          >
            <span className="grid size-9 place-items-center rounded-full bg-primary-container font-semibold text-on-primary-container">
              {profile.displayName[0]}
            </span>
            <span className="hidden sm:block">{profile.displayName}</span>
          </Link>
        </header>
        <main
          className="mx-auto max-w-7xl space-y-6 px-5 pt-8 md:px-8 lg:pb-12"
          style={{ paddingBottom: bannerOffset ? 112 + bannerOffset : 112 }}
        >
          {notice && (
            <p
              role="status"
              className="rounded-xl border border-outline-variant bg-primary-container px-4 py-3 text-sm text-on-primary-container"
            >
              {notice}
            </p>
          )}
          {d.transferId && (
            <Card title="Ownership transfer">
              <Button onClick={accept}>Accept Ownership</Button>
            </Card>
          )}
          {!allowed(section) ? (
            <p
              role="alert"
              className="rounded-xl border border-outline-variant bg-error-container p-4 text-sm text-on-error-container"
            >
              This section is unavailable.
            </p>
          ) : section === 'overview' ? (
            <>
              <div>
                <h1 className="font-headline text-3xl leading-tight font-semibold text-on-surface md:text-4xl">
                  Welcome, {profile.displayName}
                </h1>
                <p className="mt-1 text-sm text-on-surface-variant">
                  {date(Date.now(), d.zone)} · {roleNames[d.role]}
                </p>
              </div>
              <section className="flex flex-col items-start justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-6 md:flex-row md:items-center">
                <div className="flex items-center gap-4">
                  <span className="grid size-14 shrink-0 place-items-center rounded-full border border-accent/50 bg-surface-container-low font-headline text-xl font-semibold text-primary">
                    {d.displayName
                      .split('&')
                      .map((p) => p.trim()[0])
                      .filter(Boolean)
                      .slice(0, 2)
                      .join('&')}
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="font-headline text-[28px] leading-tight font-semibold text-on-surface">
                        {d.displayName}
                      </h2>
                      {d.date && (
                        <span className="inline-flex items-center gap-1.5 rounded bg-primary-container px-2.5 py-0.5 text-xs font-semibold text-on-primary-container tabular-nums">
                          <Clock size={13} aria-hidden="true" />
                          {days(d)}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-on-surface-variant">
                      {[d.date && date(d.date + 'T00:00:00Z', 'UTC'), d.venue, d.hashtag]
                        .filter(Boolean)
                        .join(' · ') || 'Date and venue to be decided'}
                    </p>
                  </div>
                </div>
              </section>
              <Summary d={d} />
            </>
          ) : [
              'team',
              'settings',
              'events',
              'calendar',
              'tasks',
              'vendors',
              'guests',
              'invitations',
              'finance',
              'gifts',
              'vault',
            ].includes(section) ? (
            <Suspense
              fallback={
                <p role="status" className="text-sm text-on-surface-variant">
                  Loading section…
                </p>
              }
            >
              {section === 'team' ? (
                <Team d={d} refresh={refresh} />
              ) : section === 'settings' ? (
                <SettingsPanel d={d} refresh={refresh} />
              ) : section === 'events' ? (
                <EventsPanel d={d} refresh={refresh} />
              ) : section === 'calendar' ? (
                <CalendarPanel d={d} />
              ) : section === 'tasks' ? (
                <TasksPanel d={d} refresh={refresh} />
              ) : section === 'vendors' ? (
                <VendorsPanel d={d} />
              ) : section === 'guests' ? (
                <GuestsPanel d={d} refresh={refresh} />
              ) : section === 'invitations' ? (
                <InvitationsPanel d={d} refresh={refresh} />
              ) : section === 'finance' ? (
                <BudgetPanel d={d} refresh={refresh} />
              ) : section === 'gifts' ? (
                <GiftsPanel d={d} />
              ) : (
                <VaultPanel d={d} refresh={refresh} />
              )}
            </Suspense>
          ) : (
            <Card title={names[section]}>
              <Empty>This module is not available yet.</Empty>
            </Card>
          )}
        </main>
      </div>
      <nav
        className="fixed inset-x-0 z-10 flex items-center justify-around border-t border-outline-variant bg-surface py-2 lg:hidden"
        style={{ bottom: bannerOffset }}
      >
        {['overview', 'events', 'guests', 'invitations'].filter(allowed).map((k) => item(k, true))}
        <button
          className="flex min-h-11 flex-col items-center justify-center gap-1 px-2 text-xs font-medium text-on-surface-variant"
          onClick={() => open(true)}
        >
          <Menu size={18} aria-hidden="true" />
          More
        </button>
      </nav>
    </div>
  )
}
