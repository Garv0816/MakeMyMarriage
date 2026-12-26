import { ApiError } from '../../http/responses.js'
import { users } from './model.js'

const conflict = () =>
  new ApiError(
    409,
    'ACCOUNT_CONFLICT',
    'Sign in with the original provider and link the other method from your profile.',
  )
const denied = () => new ApiError(403, 'ACCOUNT_INACTIVE', 'Account is unavailable.')
const stale = () => new ApiError(412, 'STALE_PROFILE', 'Profile changed. Reload before saving.')
function current(user) {
  if (!user) throw new ApiError(404, 'PROFILE_MISSING', 'Create your profile first.')
  if (user.status !== 'active') throw denied()
  return user
}

export async function sync(db, identity, displayName) {
  const User = await users(db)
  const { uid, phone, email, emailVerified } = identity
  const claims = {
    phone: phone || null,
    email: email?.trim().toLowerCase() || null,
    phoneVerified: Boolean(phone),
    emailVerified: Boolean(email && emailVerified),
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const user = await User.findOne({ firebaseUid: uid })
    try {
      if (!user) {
        const name = displayName || identity.name?.trim().slice(0, 100) || 'Organizer'
        return { created: true, user: await User.create({ firebaseUid: uid, name, ...claims }) }
      }
      current(user)
      if (Object.entries(claims).every(([k, v]) => user[k] === v)) return { user }
      const updated = await User.findOneAndUpdate(
        { _id: user.id, status: 'active', revision: user.revision },
        { $set: claims, $inc: { revision: 1 } },
        { returnDocument: 'after' },
      )
      if (updated) return { user: updated }
    } catch (e) {
      if (e.code !== 11000) throw e
      if (!e.keyPattern?.firebaseUid) throw conflict()
    }
  }
  throw conflict()
}

export async function readUser(db, uid) {
  return current(await (await users(db)).findOne({ firebaseUid: uid }))
}

export function verifiedOrganizer(user, identity) {
  if (user.status !== 'active') return false
  const phoneOk = Boolean(identity.phone && user.phoneVerified && identity.phone === user.phone)
  const emailOk = Boolean(
    identity.email &&
    identity.emailVerified &&
    user.emailVerified &&
    identity.email.trim().toLowerCase() === user.email,
  )
  return phoneOk || emailOk
}

export async function profile(db, user, identity) {
  const phoneVerified = Boolean(
    user.status === 'active' &&
    identity.phone &&
    user.phoneVerified &&
    identity.phone === user.phone,
  )
  const organizerVerified = verifiedOrganizer(user, identity)
  let weddingIds = []
  if (organizerVerified) {
    const memberships = await db.collection('memberships').distinct('weddingId', {
      userId: user._id,
      status: 'active',
      $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
    })
    if (memberships.length)
      weddingIds = (
        await db
          .collection('weddings')
          .distinct('_id', { _id: { $in: memberships }, active: true, deletedAt: null })
      ).map(String)
  }
  return {
    id: user.id,
    displayName: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    phone: user.phone,
    phoneVerified,
    organizerVerified,
    profileImageKey: user.profileImageKey,
    preferences: user.preferences,
    revision: user.revision,
    weddingIds,
  }
}

export async function edit(db, uid, revision, fields) {
  const User = await users(db)
  const result = await User.findOneAndUpdate(
    { firebaseUid: uid, status: 'active', revision },
    { $set: fields, $inc: { revision: 1 } },
    { returnDocument: 'after', runValidators: true },
  )
  if (!result) throw stale()
  return result
}

// Retain the historical ObjectId. Block all profile access while Firebase deletion is pending.
export async function remove(db, identity, revision, auth) {
  const age = Date.now() / 1000 - identity.authTime
  if (!Number.isFinite(age) || age > 300 || age < -60)
    throw new ApiError(401, 'RECENT_LOGIN_REQUIRED', 'Sign in again before deleting your account.')
  const User = await users(db)
  const user = await User.findOne({ firebaseUid: identity.uid })
  if (!user || user.status !== 'active') throw denied()
  if (user.revision !== revision) throw stale()
  await db.transaction(async (session) => {
    const owned = await db
      .collection('weddings')
      .findOne({ ownerId: user._id, deletedAt: null }, { session, projection: { _id: 1 } })
    if (owned)
      throw new ApiError(
        409,
        'OWNERSHIP_PENDING',
        'Transfer or explicitly delete all owned weddings first.',
      )
    const changed = await User.updateOne(
      { _id: user._id, status: user.status, revision },
      { $set: { status: 'deleting', deletionProject: auth.app.options.projectId } },
      { session },
    )
    if (!changed.matchedCount) throw stale()
  })
  await finishRemoval(db, auth, user)
}

async function finishRemoval(db, auth, user) {
  const User = await users(db)
  try {
    await auth.deleteUser(user.firebaseUid)
  } catch (e) {
    if (e.code !== 'auth/user-not-found') {
      throw new ApiError(
        503,
        'DELETE_PENDING',
        'Account removal is pending. Contact the administrator if it persists.',
      )
    }
  }
  await db.transaction(async (session) => {
    await db
      .collection('memberships')
      .updateMany({ userId: user._id }, { $set: { status: 'removed' } }, { session })
    await db.collection('weddingDrafts').deleteMany({ creatorId: user._id }, { session })
    await User.updateOne(
      { _id: user._id, status: 'deleting' },
      {
        $set: {
          status: 'deleted',
          name: 'Deleted user',
          phoneVerified: false,
          emailVerified: false,
        },
        $unset: { phone: 1, email: 1, preferences: 1, profileImageKey: 1, deletionProject: 1 },
        $inc: { revision: 1 },
      },
      { session },
    )
  })
}

// A process interruption can occur between the two services. Resume only
// deletions already approved by the ownership and recent-login transaction.
export async function resumeRemovals(db, auth) {
  const User = await users(db)
  for await (const user of User.find({
    status: 'deleting',
    deletionProject: auth.app.options.projectId,
  }).cursor()) {
    if (
      await db
        .collection('weddings')
        .findOne({ ownerId: user._id, deletedAt: null }, { projection: { _id: 1 } })
    )
      continue
    await finishRemoval(db, auth, user)
  }
}
