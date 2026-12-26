import { initializeApp } from 'firebase/app'
import {
  getAuth,
  connectAuthEmulator,
  GoogleAuthProvider,
  linkWithPopup,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
} from 'firebase/auth'

const env = import.meta.env
const options = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  appId: env.VITE_FIREBASE_APP_ID,
}
export const auth = Object.values(options).every(Boolean) ? getAuth(initializeApp(options)) : null
export const localDemo =
  __LOCAL_AUTH__ &&
  env.DEV &&
  options.projectId === 'demo-mmm-dev' &&
  env.VITE_AUTH_EMULATOR === 'true'

if (
  auth &&
  __LOCAL_AUTH__ &&
  env.DEV &&
  ['demo-mmm', 'demo-mmm-dev'].includes(options.projectId) &&
  env.VITE_AUTH_EMULATOR === 'true'
) {
  connectAuthEmulator(
    auth,
    options.projectId === 'demo-mmm' ? 'http://127.0.0.1:9099' : 'http://127.0.0.1:9098',
  )
}

export function google() {
  const provider = new GoogleAuthProvider()
  return auth.currentUser
    ? linkWithPopup(auth.currentUser, provider)
    : signInWithPopup(auth, provider)
}

export async function signInWithEmail(email, password) {
  return signInWithEmailAndPassword(auth, email.trim(), password)
}

export async function registerWithEmail(email, password, displayName) {
  const result = await createUserWithEmailAndPassword(auth, email.trim(), password)
  const cleanName = displayName?.trim()
  if (cleanName) await updateProfile(result.user, { displayName: cleanName.slice(0, 100) })
  if (localDemo) {
    await devVerifyEmail(result.user)
  } else {
    await sendEmailVerification(result.user)
  }
  return result
}

export async function resetPassword(email) {
  await sendPasswordResetEmail(auth, email.trim())
}

export async function devVerifyEmail(targetUser = auth?.currentUser) {
  if (!localDemo || !targetUser) throw new Error('Development preview only.')
  const token = await targetUser.getIdToken()
  const response = await fetch('/api/v1/__dev/verify-email', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token },
  })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(data.error?.message || 'Unable to verify email right now.')
  }
  await targetUser.getIdToken(true)
}

export async function sendVerificationEmail() {
  if (!auth?.currentUser) throw new Error('Please sign in first.')
  if (localDemo) return devVerifyEmail(auth.currentUser)
  await sendEmailVerification(auth.currentUser)
}

export function message(error) {
  const code = error.code || ''
  if (code === 'auth/email-already-in-use')
    return 'An account already exists with this email. Try signing in instead.'
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  )
    return 'Incorrect email or password. Please check your details and try again.'
  if (code === 'auth/invalid-email') return 'Enter a valid email address.'
  if (code === 'auth/weak-password') return 'Password must be at least 6 characters long.'
  if (/credential-already-in-use|account-exists|provider-already-linked/.test(code))
    return 'This sign-in method is already linked. Sign out and use the original account.'
  if (code === 'auth/too-many-requests')
    return 'Too many attempts. Please wait before trying again.'
  if (code === 'auth/popup-closed-by-user') return 'Google sign-in was cancelled.'
  if (error.data?.error?.message) return error.data.error.message
  if (error.message?.startsWith('Please ') || error.message?.startsWith('Unable '))
    return error.message
  return 'Unable to continue. Check your connection and Firebase setup.'
}
