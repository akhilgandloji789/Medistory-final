import { useEffect, useId, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  updateProfile,
} from 'firebase/auth'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ArrowRight,
  Lock,
  Mail,
  ShieldCheck,
  Stethoscope,
  User,
  UserRound,
} from 'lucide-react'
import { firebaseAuth, googleProvider, isFirebaseConfigured } from '../../lib/firebase'
import { DEMO_TOKEN_KEY, apiRequest } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { roleHomePath } from './ProtectedRoute'
import { GoogleGLogo } from '../ui/MedistoryLogo'

export const ROLE_OPTIONS = [
  {
    id: 'patient',
    title: 'Patient',
    description: 'Timeline, Anatomy Explorer & MedistoryID',
    demoEmail: 'raghavendra@medistory-demo.org',
    badgeLabel: 'Personal Health Vault',
    badgeMetric: '72 BPM · Synced',
    icon: UserRound,
  },
  {
    id: 'doctor',
    title: 'Doctor',
    description: 'Patient charts, conflicts & 20s Brief',
    demoEmail: 'dr.meera@medistory-demo.org',
    badgeLabel: 'Clinical Review Desk',
    badgeMetric: 'Cited · Live ECG',
    icon: Stethoscope,
  },
  {
    id: 'admin',
    title: 'Admin',
    description: 'Clinicians, consent & audit logs',
    demoEmail: 'admin@medistory-demo.org',
    badgeLabel: 'Governance Console',
    badgeMetric: 'Audit Active',
    icon: ShieldCheck,
  },
]

const OAUTH_INTENT_KEY = 'medistory_firebase_oauth_intent'

const SPRING_PILL = { type: 'spring', stiffness: 420, damping: 34, mass: 0.72 }
const EASE_OUT = [0.23, 1, 0.32, 1]

function friendlyFirebaseError(err) {
  const code = err?.code || ''
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Invalid email or password.'
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Switch to Log in.'
  }
  if (code === 'auth/weak-password') {
    return 'Password should be at least 6–8 characters.'
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Google sign-in popup was closed before completing.'
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not authorized yet in Firebase Console → Authentication → Settings → Authorized domains.'
  }
  return err?.message || 'Authentication failed. Please try again.'
}

/**
 * Compact live SVG ECG hairline pulse displayed inside the active role status indicator.
 */
function EcgHairlineBadge({ roleMeta, reducedMotion }) {
  return (
    <div className="inline-flex items-center gap-2.5 rounded-full border border-[#1525A8]/16 bg-[#F6F2DF]/90 px-3 py-1.5 text-[11px]">
      <svg
        viewBox="0 0 46 16"
        className="h-3.5 w-11 shrink-0 overflow-visible"
        aria-hidden="true"
      >
        <path
          d="M1 9 L9 9 L12 6 L15 9 L19 9 L21 12 L24 2 L27 14 L30 9 L36 9 L39 7 L45 9"
          fill="none"
          stroke="#1525A8"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.28"
        />
        <motion.path
          d="M1 9 L9 9 L12 6 L15 9 L19 9 L21 12 L24 2 L27 14 L30 9 L36 9 L39 7 L45 9"
          fill="none"
          stroke="#1525A8"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={reducedMotion ? false : { pathLength: 0, opacity: 0.4 }}
          animate={
            reducedMotion
              ? { pathLength: 1, opacity: 1 }
              : { pathLength: [0, 1, 1], opacity: [0.4, 1, 0.35] }
          }
          transition={
            reducedMotion
              ? { duration: 0 }
              : {
                  duration: 2.2,
                  repeat: Infinity,
                  ease: EASE_OUT,
                  repeatDelay: 0.35,
                }
          }
        />
      </svg>
      <span className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#1525A8] whitespace-nowrap">
        {roleMeta.badgeLabel}
      </span>
      <span className="hidden sm:inline h-2.5 w-px bg-[#1525A8]/20" aria-hidden="true" />
      <span className="hidden sm:inline font-mono text-[10px] text-[#535775] whitespace-nowrap">
        {roleMeta.badgeMetric}
      </span>
    </div>
  )
}

export function RoleAuthPanel({
  initialRole = 'doctor',
  safeRedirect = null,
  autoRedirectIfAuthenticated = false,
  compact = false,
}) {
  const scopeId = useId()
  const prefersReduced = useReducedMotion()
  const [selectedRole, setSelectedRole] = useState(
    ['patient', 'doctor', 'admin'].includes(initialRole) ? initialRole : 'doctor'
  )
  const [authMode, setAuthMode] = useState('login')
  const [fullName, setFullName] = useState('')
  const [specialty, setSpecialty] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const { profile, refreshProfile, signOut } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()

  useEffect(() => {
    if (['patient', 'doctor', 'admin'].includes(initialRole)) {
      setSelectedRole(initialRole)
    }
  }, [initialRole])

  // Complete Google Sign-In redirect flow if popup fell back to redirect
  useEffect(() => {
    if (!isFirebaseConfigured) return undefined
    let active = true
    getRedirectResult(firebaseAuth)
      .then(async (result) => {
        if (!active || !result?.user) return
        setGoogleLoading(true)
        try {
          let intendedRole = 'patient'
          let intendedSpecialty = null
          let intendedRedirect = null
          try {
            const saved = JSON.parse(sessionStorage.getItem(OAUTH_INTENT_KEY) || 'null')
            if (saved?.role && ['patient', 'doctor'].includes(saved.role)) {
              intendedRole = saved.role
            }
            if (saved?.specialty) intendedSpecialty = saved.specialty
            if (saved?.redirect && String(saved.redirect).startsWith('/')) {
              intendedRedirect = saved.redirect
            }
            sessionStorage.removeItem(OAUTH_INTENT_KEY)
          } catch {
            // ignore storage error
          }

          const token = await result.user.getIdToken()
          const onboarded = await apiRequest('/auth/onboard', {
            method: 'POST',
            body: {
              role: intendedRole,
              full_name: result.user.displayName || '',
              specialty: intendedSpecialty,
            },
            accessToken: token,
          })
          await refreshProfile(token)
          if (!active) return
          toast.success(`Signed in with Google as ${onboarded.role}.`)
          navigate(intendedRedirect || safeRedirect || roleHomePath(onboarded.role), { replace: true })
        } catch (err) {
          if (!active) return
          await signOut()
          setErrorMsg(err?.message || 'Google sign-in failed.')
        } finally {
          if (active) setGoogleLoading(false)
        }
      })
      .catch((err) => {
        if (active) setErrorMsg(friendlyFirebaseError(err))
      })

    return () => {
      active = false
    }
  }, [navigate, refreshProfile, safeRedirect, signOut, toast])

  useEffect(() => {
    if (autoRedirectIfAuthenticated && !submitting && !googleLoading && profile?.role && !errorMsg) {
      navigate(safeRedirect || roleHomePath(profile.role), { replace: true })
    }
  }, [autoRedirectIfAuthenticated, profile, submitting, googleLoading, errorMsg, navigate, safeRedirect])

  const activeRoleMeta = ROLE_OPTIONS.find((r) => r.id === selectedRole) || ROLE_OPTIONS[0]

  const handleSelectRole = (roleId) => {
    setSelectedRole(roleId)
    setAuthMode('login')
    setErrorMsg('')
  }

  const handleDemoQuickSignIn = async (roleId) => {
    const roleMeta = ROLE_OPTIONS.find((r) => r.id === roleId) || ROLE_OPTIONS[0]
    setErrorMsg('')
    setSubmitting(true)
    try {
      const res = await apiRequest('/auth/demo-login', {
        method: 'POST',
        skipAuth: true,
        body: { role: roleId, email: roleMeta.demoEmail },
      })
      window.localStorage.setItem(DEMO_TOKEN_KEY, res.access_token)
      const me = await refreshProfile(res.access_token)
      toast.success(`Signed in as ${me?.role || roleId}.`)
      navigate(safeRedirect || roleHomePath(me?.role || roleId), { replace: true })
    } catch (err) {
      setErrorMsg(err?.message || 'Demo sign-in failed.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setErrorMsg('')

    if (authMode === 'signup' && selectedRole === 'admin') {
      setErrorMsg('Administrator accounts are invitation-only. Switch to Log in or select Patient/Doctor.')
      return
    }

    setSubmitting(true)
    try {
      if (!isFirebaseConfigured) {
        const endpoint = authMode === 'signup' ? '/auth/demo-signup' : '/auth/demo-login'
        const res = await apiRequest(endpoint, {
          method: 'POST',
          skipAuth: true,
          body: {
            role: selectedRole,
            email: email.trim(),
            password,
            full_name: fullName.trim(),
            specialty: selectedRole === 'doctor' ? specialty.trim() : null,
          },
        })
        window.localStorage.setItem(DEMO_TOKEN_KEY, res.access_token)
        const me = await refreshProfile(res.access_token)
        toast.success(`Signed in as ${me?.role || selectedRole}.`)
        navigate(safeRedirect || roleHomePath(me?.role || selectedRole), { replace: true })
        return
      }

      if (authMode === 'signup') {
        const cleanName = fullName.trim()
        const cred = await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password)
        if (cleanName) {
          await updateProfile(cred.user, { displayName: cleanName })
        }
        const token = await cred.user.getIdToken(true)
        const onboarded = await apiRequest('/auth/onboard', {
          method: 'POST',
          body: {
            role: selectedRole,
            full_name: cleanName,
            specialty: selectedRole === 'doctor' ? specialty.trim() : null,
          },
          accessToken: token,
        })
        await refreshProfile(token)
        toast.success(`Account created as ${onboarded.role}.`)
        navigate(safeRedirect || roleHomePath(onboarded.role), { replace: true })
        return
      }

      const cred = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password)
      const token = await cred.user.getIdToken()
      const me = await refreshProfile(token)

      if (!me) {
        await signOut()
        setErrorMsg('No profile found for this email yet. Switch to Sign up to create your account.')
        return
      }

      if (me.role !== selectedRole) {
        await signOut()
        setErrorMsg(
          `This account is registered as "${me.role}", not "${selectedRole}". Switch role to "${me.role}" to log in.`
        )
        toast.error(`Role mismatch: account is ${me.role}.`)
        return
      }

      toast.success(`Signed in as ${me.role}.`)
      navigate(safeRedirect || roleHomePath(me.role), { replace: true })
    } catch (err) {
      await signOut()
      const msg = friendlyFirebaseError(err)
      setErrorMsg(msg)
      toast.error('Authentication failed.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleGoogleContinue = async () => {
    setErrorMsg('')
    if (selectedRole === 'admin') {
      setErrorMsg('Administrator accounts require invitation credentials.')
      return
    }

    setGoogleLoading(true)
    try {
      if (!isFirebaseConfigured) {
        await handleDemoQuickSignIn(selectedRole)
        return
      }

      try {
        sessionStorage.setItem(
          OAUTH_INTENT_KEY,
          JSON.stringify({
            role: selectedRole,
            specialty: selectedRole === 'doctor' ? specialty.trim() : null,
            redirect: safeRedirect,
          })
        )
      } catch {
        // ignore storage error
      }

      const cred = await signInWithPopup(firebaseAuth, googleProvider)
      const token = await cred.user.getIdToken()
      const onboarded = await apiRequest('/auth/onboard', {
        method: 'POST',
        body: {
          role: selectedRole,
          full_name: cred.user.displayName || '',
          specialty: selectedRole === 'doctor' ? specialty.trim() : null,
        },
        accessToken: token,
      })
      await refreshProfile(token)
      toast.success(`Signed in with Google as ${onboarded.role}.`)
      navigate(safeRedirect || roleHomePath(onboarded.role), { replace: true })
    } catch (err) {
      if (err?.code === 'auth/popup-blocked') {
        await signInWithRedirect(firebaseAuth, googleProvider)
        return
      }
      await signOut()
      const msg = friendlyFirebaseError(err)
      setErrorMsg(msg)
      toast.error('Google sign-in failed.')
    } finally {
      setGoogleLoading(false)
    }
  }

  const formKey = `${selectedRole}-${authMode}`

  return (
    <div className={compact ? 'space-y-5' : 'grid gap-6 lg:grid-cols-12 items-start'}>
      {/* Role Selector */}
      {compact ? (
        <div
          role="tablist"
          aria-label="Select account role"
          className="relative grid grid-cols-3 rounded-2xl border border-[#DCD5B9] bg-[#EFEAD5] p-1"
        >
          {ROLE_OPTIONS.map((role) => {
            const Icon = role.icon
            const active = selectedRole === role.id
            return (
              <button
                key={role.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-cursor="Select"
                onClick={() => handleSelectRole(role.id)}
                className={`relative z-10 flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors duration-200 ${
                  active ? 'text-[#F6F2DF]' : 'text-[#11163A] hover:text-[#1525A8]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={`role-compact-pill-${scopeId}`}
                    transition={prefersReduced ? { duration: 0 } : SPRING_PILL}
                    className="absolute inset-0 -z-10 rounded-xl bg-[#1525A8] shadow-[0_6px_16px_rgba(21,37,168,0.22)]"
                  />
                )}
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{role.title}</span>
              </button>
            )
          })}
        </div>
      ) : (
        <div className="lg:col-span-5 space-y-3">
          {ROLE_OPTIONS.map((role, idx) => {
            const Icon = role.icon
            const active = selectedRole === role.id
            return (
              <motion.button
                key={role.id}
                type="button"
                data-cursor="Select"
                data-testid={`role-option-${role.id}`}
                aria-pressed={active}
                onClick={() => handleSelectRole(role.id)}
                initial={prefersReduced ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: prefersReduced ? 0 : 0.38,
                  delay: prefersReduced ? 0 : 0.1 + idx * 0.06,
                  ease: EASE_OUT,
                }}
                whileHover={prefersReduced ? undefined : { y: -2 }}
                whileTap={prefersReduced ? undefined : { scale: 0.985 }}
                className={`group relative w-full text-left rounded-2xl border p-4 sm:p-[18px] flex items-center gap-3.5 overflow-hidden transition-colors duration-200 ${
                  active
                    ? 'border-[#1525A8] text-[#F6F2DF]'
                    : 'border-[#DCD5B9] bg-[#FFFDF5]/92 text-[#11163A] hover:border-[#1525A8]/55 hover:bg-[#FAF6E6]'
                }`}
              >
                {/* Framer Motion layoutId spring-animated sliding active pill */}
                {active && (
                  <motion.span
                    layoutId={`role-active-pill-${scopeId}`}
                    transition={prefersReduced ? { duration: 0 } : SPRING_PILL}
                    className="absolute -inset-px z-0 rounded-2xl bg-[#1525A8] shadow-[0_14px_30px_-8px_rgba(21,37,168,0.34)]"
                  />
                )}

                {/* Subtle floating ambient glass sheen on hover */}
                {!active && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                    style={{
                      background:
                        'radial-gradient(120% 100% at 15% 10%, rgba(255,255,255,0.65) 0%, rgba(21,37,168,0.04) 52%, transparent 80%)',
                    }}
                  />
                )}

                <div
                  className={`relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors duration-200 ${
                    active
                      ? 'bg-[#F6F2DF] text-[#1525A8]'
                      : 'bg-[#EFEAD5] text-[#1525A8] group-hover:bg-[#E7E0C4]'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </div>

                <div className="relative z-10 min-w-0 flex-1">
                  <p
                    className={`font-display text-[15px] font-bold tracking-[-0.01em] ${
                      active ? 'text-[#F6F2DF]' : 'text-[#1525A8]'
                    }`}
                  >
                    {role.title}
                  </p>
                  <p
                    className={`text-xs mt-0.5 leading-snug ${
                      active ? 'text-[#F6F2DF]/85' : 'text-[#535775]'
                    }`}
                  >
                    {role.description}
                  </p>
                </div>

                <ArrowRight
                  className={`relative z-10 h-4 w-4 shrink-0 transition-transform duration-200 ${
                    active
                      ? 'text-[#F3E5A8] translate-x-0.5'
                      : 'text-[#535775] group-hover:translate-x-0.5 group-hover:text-[#1525A8]'
                  }`}
                />
              </motion.button>
            )
          })}

          {!isFirebaseConfigured && (
            <motion.div
              className="pt-2"
              initial={prefersReduced ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: prefersReduced ? 0 : 0.36,
                delay: prefersReduced ? 0 : 0.30,
                ease: EASE_OUT,
              }}
            >
              <motion.button
                type="button"
                disabled={submitting}
                data-cursor="Sign in"
                data-testid="enter-demo-workspace-btn"
                onClick={() => handleDemoQuickSignIn(selectedRole)}
                whileHover={prefersReduced ? undefined : { y: -1.5 }}
                whileTap={prefersReduced ? undefined : { scale: 0.985 }}
                className="btn-ios-secondary w-full min-h-[44px] text-xs sm:text-sm"
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={`demo-cta-${selectedRole}`}
                    initial={prefersReduced ? false : { opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReduced ? undefined : { opacity: 0, y: -5 }}
                    transition={{ duration: prefersReduced ? 0 : 0.18, ease: EASE_OUT }}
                    className="inline-flex items-center gap-2"
                  >
                    Enter {activeRoleMeta.title} Demo Workspace
                    <ArrowRight className="h-3.5 w-3.5" />
                  </motion.span>
                </AnimatePresence>
              </motion.button>
            </motion.div>
          )}
        </div>
      )}

      {/* Sign-in / Sign-up Card */}
      <motion.div
        initial={prefersReduced ? false : { opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{
          duration: prefersReduced ? 0 : 0.42,
          delay: prefersReduced ? 0 : 0.16,
          ease: EASE_OUT,
        }}
        className={
          compact
            ? ''
            : 'lg:col-span-7 group/card relative rounded-[24px] border border-[#DCD5B9] bg-[#FFFDF5]/95 p-6 sm:p-8 shadow-[0_20px_48px_-22px_rgba(21,37,168,0.20),inset_0_1px_0_rgba(255,255,255,0.9)] overflow-hidden'
        }
      >
        {/* Subtle top-left glass ambient reflection */}
        {!compact && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 h-56 w-56 rounded-full opacity-55 transition-opacity duration-500 group-hover/card:opacity-85"
            style={{
              background:
                'radial-gradient(circle, rgba(21,37,168,0.09) 0%, rgba(246,242,223,0) 70%)',
            }}
          />
        )}

        <div className="relative z-10">
          {/* Role-specific clinical status badge + live ECG hairline */}
          <div className="mb-4 min-h-[28px]">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`badge-${selectedRole}`}
                initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: prefersReduced ? 0 : 0.2, ease: EASE_OUT }}
              >
                <EcgHairlineBadge roleMeta={activeRoleMeta} reducedMotion={prefersReduced} />
              </motion.div>
            </AnimatePresence>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E8E3CC] pb-4">
            <div className="min-w-0 flex-1">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`header-${formKey}`}
                  initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                  transition={{ duration: prefersReduced ? 0 : 0.2, ease: EASE_OUT }}
                >
                  <h2
                    data-testid="auth-form-heading"
                    className="font-display text-xl sm:text-2xl font-bold tracking-[-0.015em] text-[#1525A8]"
                  >
                    {authMode === 'signup'
                      ? `Create ${activeRoleMeta.title} Account`
                      : `${activeRoleMeta.title} Sign In`}
                  </h2>
                  <p className="text-xs text-[#535775] mt-0.5">
                    {isFirebaseConfigured
                      ? 'Authenticated with Firebase Auth'
                      : 'Demo auth active — use any email or quick access'}
                  </p>
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Framer Motion layoutId Log in / Sign up segmented toggle */}
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="relative inline-flex self-start sm:self-auto rounded-xl border border-[#DCD5B9] bg-[#EFEAD5] p-1 shrink-0"
            >
              {[
                { id: 'login', label: 'Log in', cursorLabel: 'Log in' },
                { id: 'signup', label: 'Sign up', cursorLabel: 'Sign up' },
              ].map((opt) => {
                const active = authMode === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-cursor={opt.cursorLabel}
                    onClick={() => {
                      setAuthMode(opt.id)
                      setErrorMsg('')
                    }}
                    className={`relative z-10 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors duration-200 whitespace-nowrap ${
                      active ? 'text-[#F6F2DF]' : 'text-[#535775] hover:text-[#11163A]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId={`auth-mode-pill-${scopeId}`}
                        transition={prefersReduced ? { duration: 0 } : SPRING_PILL}
                        className="absolute inset-0 -z-10 rounded-lg bg-[#1525A8] shadow-[0_4px_12px_rgba(21,37,168,0.22)]"
                      />
                    )}
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>

          <AnimatePresence>
            {errorMsg && (
              <motion.div
                role="alert"
                initial={prefersReduced ? false : { opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: prefersReduced ? 0 : 0.18, ease: EASE_OUT }}
                className="mt-4 rounded-[12px] border border-[#B91C1C]/35 bg-[#B91C1C]/10 px-4 py-3 text-xs font-medium text-[#B91C1C]"
              >
                {errorMsg}
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`body-${formKey}`}
              initial={prefersReduced ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
              transition={{ duration: prefersReduced ? 0 : 0.22, ease: EASE_OUT }}
            >
              {authMode === 'signup' && selectedRole === 'admin' ? (
                <div className="mt-5 rounded-[14px] border border-[#D4CCB0] bg-[#EFEAD5] p-4 text-xs text-[#11163A] leading-relaxed">
                  Administrator accounts are invitation-only. Switch to <strong>Log in</strong> to enter with admin credentials, or select Patient / Doctor.
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
                  {authMode === 'signup' && (
                    <div className={selectedRole === 'doctor' ? 'grid sm:grid-cols-2 gap-3.5' : ''}>
                      <div>
                        <label
                          htmlFor={`auth-name-${scopeId}`}
                          className="block text-xs font-semibold text-[#11163A] mb-1"
                        >
                          Full name
                        </label>
                        <div className="relative">
                          <User className="h-4 w-4 text-[#535775] absolute left-3.5 top-3.5" />
                          <input
                            id={`auth-name-${scopeId}`}
                            type="text"
                            required
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            placeholder={selectedRole === 'doctor' ? 'Dr. Meera Nair' : 'Lakshmi Devi'}
                            className="input-ios pl-10"
                          />
                        </div>
                      </div>
                      {selectedRole === 'doctor' && (
                        <div>
                          <label
                            htmlFor={`auth-spec-${scopeId}`}
                            className="block text-xs font-semibold text-[#11163A] mb-1"
                          >
                            Medical specialty
                          </label>
                          <div className="relative">
                            <Stethoscope className="h-4 w-4 text-[#535775] absolute left-3.5 top-3.5" />
                            <input
                              id={`auth-spec-${scopeId}`}
                              type="text"
                              value={specialty}
                              onChange={(e) => setSpecialty(e.target.value)}
                              placeholder="Internal Medicine"
                              className="input-ios pl-10"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor={`auth-email-${scopeId}`}
                      className="block text-xs font-semibold text-[#11163A] mb-1"
                    >
                      Email address
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-[#535775] absolute left-3.5 top-3.5" />
                      <input
                        id={`auth-email-${scopeId}`}
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={activeRoleMeta.demoEmail}
                        className="input-ios pl-10"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor={`auth-pass-${scopeId}`}
                        className="block text-xs font-semibold text-[#11163A]"
                      >
                        Password
                      </label>
                      {authMode === 'login' && (
                        <Link
                          to="/forgot-password"
                          className="text-xs font-semibold text-[#1525A8] hover:underline"
                        >
                          Forgot password?
                        </Link>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="h-4 w-4 text-[#535775] absolute left-3.5 top-3.5" />
                      <input
                        id={`auth-pass-${scopeId}`}
                        type="password"
                        required
                        minLength={6}
                        autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className="input-ios pl-10"
                      />
                    </div>
                  </div>

                  <motion.button
                    type="submit"
                    disabled={submitting}
                    data-cursor="Sign in"
                    whileHover={prefersReduced ? undefined : { y: -1 }}
                    whileTap={prefersReduced ? undefined : { scale: 0.985 }}
                    className="btn-ios-primary w-full mt-1"
                  >
                    {submitting
                      ? authMode === 'signup'
                        ? 'Creating account...'
                        : 'Signing in...'
                      : authMode === 'signup'
                        ? `Sign up as ${activeRoleMeta.title}`
                        : `Sign in as ${activeRoleMeta.title}`}
                    <ArrowRight className="h-4 w-4" />
                  </motion.button>
                </form>
              )}

              {selectedRole !== 'admin' && (
                <div className="mt-4">
                  <div className="relative flex items-center justify-center my-3">
                    <div className="w-full h-px bg-[#E8E3CC]" />
                    <span className="px-3 text-[11px] font-semibold uppercase tracking-wider text-[#535775]">
                      or
                    </span>
                    <div className="w-full h-px bg-[#E8E3CC]" />
                  </div>
                  <motion.button
                    type="button"
                    onClick={handleGoogleContinue}
                    disabled={googleLoading || submitting}
                    data-cursor="Sign in"
                    data-testid="quick-demo-signin-btn"
                    whileHover={prefersReduced ? undefined : { y: -1 }}
                    whileTap={prefersReduced ? undefined : { scale: 0.985 }}
                    className="btn-ios-secondary w-full text-xs sm:text-sm"
                  >
                    <GoogleGLogo className="h-4 w-4 shrink-0" />
                    <span>
                      {googleLoading
                        ? 'Connecting...'
                        : isFirebaseConfigured
                          ? 'Continue with Google'
                          : `Quick Demo Sign-In (${activeRoleMeta.title})`}
                    </span>
                  </motion.button>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  )
}
