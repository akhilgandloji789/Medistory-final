import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { onAuthStateChanged, signOut as firebaseSignOut } from 'firebase/auth'
import { firebaseAuth, isFirebaseConfigured } from '../lib/firebase'
import { supabase } from '../lib/supabase'
import { apiRequest } from '../lib/api'
import { useToast } from './ToastContext'

const AuthContext = createContext(null)
const IDLE_TIMEOUT_MS = 15 * 60 * 1000 // 15 minutes per security checklist

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const toast = useToast()
  const idleTimerRef = useRef(null)
  const inFlightRef = useRef({ token: null, promise: null })

  const loadBackendProfile = useCallback(async (accessToken = null) => {
    const key = accessToken || '__session__'
    if (inFlightRef.current.promise && inFlightRef.current.token === key) {
      return inFlightRef.current.promise
    }

    const req = (async () => {
      try {
        const me = await apiRequest('/me', { accessToken })
        setProfile(me)
        return me
      } catch (_err) {
        setProfile(null)
        return null
      } finally {
        if (inFlightRef.current.token === key) {
          inFlightRef.current = { token: null, promise: null }
        }
      }
    })()

    inFlightRef.current = { token: key, promise: req }
    return req
  }, [])

  const signOut = useCallback(
    async (reason) => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current)
      const ops = [supabase.auth.signOut()]
      if (isFirebaseConfigured) ops.push(firebaseSignOut(firebaseAuth))
      await Promise.allSettled(ops)
      setSession(null)
      setProfile(null)
      if (reason === 'idle') {
        toast.info('Signed out after 15 minutes of inactivity.')
      }
    },
    [toast]
  )

  useEffect(() => {
    let active = true

    // Primary auth listener: Firebase Authentication (Email/Password & Google Sign-In)
    const unsubscribeFirebase = isFirebaseConfigured
      ? onAuthStateChanged(firebaseAuth, async (fbUser) => {
      if (!active) return
      if (fbUser) {
        try {
          const token = await fbUser.getIdToken()
          if (!active) return
          setSession({ user: fbUser, access_token: token, provider: 'firebase' })
          await loadBackendProfile(token)
        } catch (_err) {
          if (active) {
            setSession(null)
            setProfile(null)
          }
        } finally {
          if (active) setLoading(false)
        }
        return
      }

      // Fallback check for invite/reset flows still signed in via Supabase
      try {
        const { data } = await supabase.auth.getSession()
        if (!active) return
        const sbSession = data?.session || null
        setSession(sbSession)
        if (sbSession?.access_token) {
          await loadBackendProfile(sbSession.access_token)
        } else {
          setProfile(null)
        }
      } finally {
        if (active) setLoading(false)
      }
    })
      : (() => {
          supabase.auth.getSession().then(({ data }) => {
            if (!active) return
            const sbSession = data?.session || null
            setSession(sbSession)
            if (!sbSession) setProfile(null)
            setLoading(false)
          })
          return () => {}
        })()

    // Keep Supabase subscription synchronous for invite/reset links
    const { data: sbListener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (firebaseAuth.currentUser) return
      setSession(newSession)
      if (!newSession) {
        setProfile(null)
      }
    })

    return () => {
      active = false
      unsubscribeFirebase()
      sbListener?.subscription?.unsubscribe()
    }
  }, [loadBackendProfile])

  // 15-minute idle session timeout while authenticated
  useEffect(() => {
    if (!session) return undefined

    const resetTimer = () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current)
      idleTimerRef.current = setTimeout(() => {
        signOut('idle')
      }, IDLE_TIMEOUT_MS)
    }

    const events = ['mousedown', 'keydown', 'scroll', 'touchstart']
    events.forEach((evt) => window.addEventListener(evt, resetTimer, { passive: true }))
    resetTimer()

    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current)
      events.forEach((evt) => window.removeEventListener(evt, resetTimer))
    }
  }, [session, signOut])

  const value = {
    session,
    profile,
    loading,
    refreshProfile: loadBackendProfile,
    signOut,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
