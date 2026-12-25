import { initializeApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider } from 'firebase/auth'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'medistory-1.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'medistory-1',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'medistory-1.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '1035927559236',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:1035927559236:web:4ef1b50999b5b7150eb011',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-7HMB805VN8',
}

export const firebaseApp = initializeApp(firebaseConfig)
export const firebaseAuth = getAuth(firebaseApp)
export const googleProvider = new GoogleAuthProvider()
googleProvider.setCustomParameters({ prompt: 'select_account' })

export const isFirebaseConfigured = true
