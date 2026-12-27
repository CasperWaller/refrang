/** Connects to Firebase. In development it uses the local emulator, never real data. */

import { initializeApp } from 'firebase/app'
import { browserLocalPersistence, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth, signInAnonymously } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'

const env = import.meta.env

const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
})
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] })
export const db = getFirestore(app)

if (env.VITE_USE_EMULATORS === 'true') {
  connectAuthEmulator(auth, `http://${location.hostname}:9099`, { disableWarnings: true })
  connectFirestoreEmulator(db, location.hostname, 8080)
}

/** Nobody makes an account. Each browser gets its own hidden id, and keeps it if the page is reloaded. */
export async function signIn(): Promise<string> {
  await auth.authStateReady()
  return (auth.currentUser ?? (await signInAnonymously(auth)).user).uid
}
