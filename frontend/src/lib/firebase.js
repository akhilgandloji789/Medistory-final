import { initializeApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider } from 'firebase/auth'

const apiKey = (import.meta.env.VITE_FIREBASE_API_KEY || '').trim()
const authDomain = (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim()

export const isFirebaseConfigured = Boolean(
  apiKey &&
    !apiKey.toLowerCase().includes('your-') &&
    authDomain &&
    !authDomain.toLowerCase().includes('your-')
)

let firebaseApp = null
let firebaseAuth = {
  currentUser: null,
}
let googleProvider = null

if (isFirebaseConfigured) {
  const firebaseConfig = {
    apiKey,
    authDomain,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
    appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
    measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || '',
  }
  firebaseApp = initializeApp(firebaseConfig)
  firebaseAuth = getAuth(firebaseApp)
  googleProvider = new GoogleAuthProvider()
  googleProvider.setCustomParameters({ prompt: 'select_account' })
}

export { firebaseApp, firebaseAuth, googleProvider }
