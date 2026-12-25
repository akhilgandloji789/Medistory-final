import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  updateProfile,
} from 'firebase/auth'
import {
  ArrowLeft,
  ArrowRight,
  Lock,
  Mail,
  ShieldCheck,
  Stethoscope,
  User,
  UserRound,
} from 'lucide-react'
import { firebaseAuth, googleProvider } from '../lib/firebase'
import { apiRequest } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { roleHomePath } from '../components/auth/ProtectedRoute'
import { GoogleGLogo, MedistoryLogo } from '../components/ui/MedistoryLogo'

const ROLE_OPTIONS = [
  {
    id: 'patient',
    title: 'Patient',
    description: 'Timeline, PDFs, Ask AI & MedistoryID',
    icon: UserRound,
  },
  {
    id: 'doctor',
    title: 'Doctor',
    description: 'Patient charts, alerts & 5-min brief',
    icon: Stethoscope,
  },
  {
    id: 'admin',
    title: 'Admin',
    description: 'Clinicians, consent & audit logs',
    icon: ShieldCheck,
  },
]

const OAUTH_INTENT_KEY = 'medistory_firebase_oauth_intent'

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

export function LoginPage() {
  const [selectedRole, setSelectedRole] = useState(null)
  const [authMode, setAuthMode] = useState('login') // 'login' | 'signup'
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
  const [searchParams] = useSearchParams()
  const redirectParam = searchParams.get('redirect')
  const safeRedirect = redirectParam && redirectParam.startsWith('/') ? redirectParam : null
  const roleParam = searchParams.get('role')

  useEffect(() => {
    if (roleParam && ['patient', 'doctor', 'admin'].includes(roleParam)) {
      setSelectedRole(roleParam)
    }
  }, [roleParam])

  // Complete Google Sign-In redirect flow if popup fell back to redirect
  useEffect(() => {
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
          } catch (_e) {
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
  }, [navigate, refreshProfile, signOut, toast])

  // Redirect authenticated users cleanly once profile loads (and we aren't mid-validation)
  useEffect(() => {
    if (!submitting && !googleLoading && profile?.role && !errorMsg) {
      navigate(safeRedirect || roleHomePath(profile.role), { replace: true })
    }
  }, [profile, submitting, googleLoading, errorMsg, navigate, safeRedirect])

  const handleSelectRole = (roleId) => {
    setSelectedRole(roleId)
    setAuthMode('login')
    setErrorMsg('')
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setErrorMsg('')

    if (!selectedRole) {
      setErrorMsg('Please choose your role first.')
      return
    }
    if (authMode === 'signup' && selectedRole === 'admin') {
      setErrorMsg('Administrator accounts are invitation-only. Switch to Log in or contact an Admin.')
      return
    }

    setSubmitting(true)
    try {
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

      // Log in via Firebase Email/Password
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
    if (!selectedRole) {
      setErrorMsg('Please select your role first.')
      return
    }
    if (selectedRole === 'admin') {
      setErrorMsg('Administrator accounts require invitation credentials. Use Log in with Email & Password.')
      return
    }

    setGoogleLoading(true)
    try {
      try {
        sessionStorage.setItem(
          OAUTH_INTENT_KEY,
          JSON.stringify({
            role: selectedRole,
            specialty: selectedRole === 'doctor' ? specialty.trim() : null,
            redirect: safeRedirect,
          })
        )
      } catch (_e) {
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

  const activeRoleMeta = ROLE_OPTIONS.find((r) => r.id === selectedRole)

  return (
    <div className="relative min-h-dvh bg-parchment">
      <div className="cobalt-scanlines px-4 py-5">
        <div className="mx-auto flex max-w-md items-center justify-between">
          <Link to="/" className="inline-flex items-center">
            <MedistoryLogo size="md" variant="dark" />
          </Link>
          <Link to="/" className="text-xs font-semibold text-parchment hover:underline">
            Back to landing
          </Link>
        </div>
      </div>
      <div className="flex items-start sm:items-center justify-center px-4 pt-8 pb-10 sm:py-10">
      <div className="relative w-full max-w-md rounded-[6px] bg-parchment-elevated p-7 sm:p-8 hairline">
        <Link to="/" className="inline-flex items-center mb-6 lg:hidden">
          <MedistoryLogo size="md" />
        </Link>

        {!selectedRole ? (
          <div>
            <h1 className="font-display text-3xl text-ink">
              Select your role
            </h1>
            <p className="mt-1 text-sm text-muted-slate">
              Choose how to continue.
            </p>

            <div className="mt-6 space-y-2.5">
              {ROLE_OPTIONS.map((role) => {
                const Icon = role.icon
                return (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => handleSelectRole(role.id)}
                    className="w-full text-left rounded-[5px] bg-parchment-recessed hover:bg-parchment p-4 hairline flex items-center justify-between gap-3 group"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[4px] bg-parchment-elevated text-ink hairline group-hover:bg-cobalt group-hover:text-parchment transition-colors">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-display text-sm font-semibold text-primary-navy">
                          {role.title}
                        </p>
                        <p className="text-xs text-muted-slate truncate mt-0.5">
                          {role.description}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-secondary-navy shrink-0 group-hover:translate-x-0.5 transition-transform" />
                  </button>
                )
              })}
            </div>
          </div>
        ) : (
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRole(null)
                    setErrorMsg('')
                  }}
                  className="btn-ios-soft px-3 py-1.5 min-h-[32px] text-xs"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Change role
                </button>
                {activeRoleMeta && (
                  <span className="inline-flex items-center gap-1.5 rounded-[4px] bg-parchment-recessed px-3 py-1 text-xs font-semibold text-ink hairline">
                    <activeRoleMeta.icon className="h-3.5 w-3.5" />
                    {activeRoleMeta.title}
                  </span>
                )}
              </div>

              <h1 className="font-display text-3xl text-ink">
                {authMode === 'signup'
                  ? `Sign up as ${activeRoleMeta?.title}`
                  : `Log in as ${activeRoleMeta?.title}`}
              </h1>
              <p className="mt-1 text-xs text-muted-slate">
                Are you signing up or logging in as a {activeRoleMeta?.title.toLowerCase()}?
              </p>

              {/* Segmented Log in / Sign up pill toggle */}
              <div className="mt-4 grid grid-cols-2 gap-1 rounded-[4px] bg-parchment-recessed p-1 hairline">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login')
                    setErrorMsg('')
                  }}
                  className={`rounded-[3px] py-2 text-xs font-semibold ${
                    authMode === 'login'
                      ? 'bg-cobalt text-parchment'
                      : 'text-ink hover:text-cobalt'
                  }`}
                >
                  Log in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signup')
                    setErrorMsg('')
                  }}
                  className={`rounded-[3px] py-2 text-xs font-semibold ${
                    authMode === 'signup'
                      ? 'bg-cobalt text-parchment'
                      : 'text-ink hover:text-cobalt'
                  }`}
                >
                  Sign up
                </button>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="mt-4 rounded-ios border border-alert-red/40 bg-alert-red/10 px-4 py-3 text-xs text-alert-red"
                >
                  {errorMsg}
                </div>
              )}

              {authMode === 'signup' && selectedRole === 'admin' ? (
                <div className="mt-5 rounded-[5px] bg-parchment-recessed p-4 text-xs text-ink leading-relaxed hairline">
                  Administrator accounts are invitation-only for security. Select <strong>Log in</strong> to sign in with admin credentials, or switch role to Patient or Doctor.
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
                  {authMode === 'signup' && (
                    <>
                      <div>
                        <label htmlFor="signup-name" className="block text-xs font-semibold text-ink mb-1">
                          Full name
                        </label>
                        <div className="relative">
                          <User className="h-4 w-4 text-muted-slate absolute left-3.5 top-3.5" />
                          <input
                            id="signup-name"
                            type="text"
                            required
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            placeholder={selectedRole === 'doctor' ? 'Dr. Ananya Sharma' : 'Raghavendra Rao'}
                            className="input-ios pl-10"
                          />
                        </div>
                      </div>
                      {selectedRole === 'doctor' && (
                        <div>
                          <label htmlFor="signup-specialty" className="block text-xs font-semibold text-ink mb-1">
                            Medical specialty
                          </label>
                          <div className="relative">
                            <Stethoscope className="h-4 w-4 text-muted-slate absolute left-3.5 top-3.5" />
                            <input
                              id="signup-specialty"
                              type="text"
                              value={specialty}
                              onChange={(e) => setSpecialty(e.target.value)}
                              placeholder="Internal Medicine / Cardiology"
                              className="input-ios pl-10"
                            />
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  <div>
                    <label htmlFor="login-email" className="block text-xs font-semibold text-ink mb-1">
                      Email address
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-muted-slate absolute left-3.5 top-3.5" />
                      <input
                        id="login-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={
                          selectedRole === 'admin'
                            ? 'sonureddy29@gmail.com'
                            : selectedRole === 'doctor'
                              ? 'dr.meera@medistory-demo.org'
                              : 'raghavendra@medistory-demo.org'
                        }
                        className="input-ios pl-10"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="login-password" className="block text-xs font-semibold text-ink">
                        Password
                      </label>
                      {authMode === 'login' && (
                        <Link
                          to="/forgot-password"
                          className="text-xs font-semibold text-secondary-navy hover:underline"
                        >
                          Forgot password?
                        </Link>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="h-4 w-4 text-muted-slate absolute left-3.5 top-3.5" />
                      <input
                        id="login-password"
                        type="password"
                        required
                        minLength={8}
                        autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimum 8 characters"
                        className="input-ios pl-10"
                      />
                    </div>
                  </div>

                  <button type="submit" disabled={submitting} className="btn-ios-primary w-full mt-1">
                    {submitting
                      ? authMode === 'signup'
                        ? 'Creating account…'
                        : 'Signing in…'
                      : authMode === 'signup'
                        ? `Sign up as ${activeRoleMeta?.title}`
                        : `Log in as ${activeRoleMeta?.title}`}
                  </button>
                </form>
              )}

              {/* Continue with Google at bottom */}
              {selectedRole !== 'admin' && (
                <div className="mt-5">
                  <div className="relative flex items-center justify-center my-4">
                    <div className="w-full border-t border-dashed border-[rgba(13,22,94,0.28)]" />
                    <span className="px-3 text-[11px] font-medium text-muted-slate">
                      or
                    </span>
                    <div className="w-full border-t border-dashed border-[rgba(13,22,94,0.28)]" />
                  </div>

                  <button
                    type="button"
                    onClick={handleGoogleContinue}
                    disabled={googleLoading || submitting}
                    className="w-full inline-flex items-center justify-center gap-2.5 rounded-[4px] bg-parchment-elevated hover:bg-parchment-recessed px-5 py-2.5 min-h-[42px] text-sm font-semibold text-ink hairline disabled:opacity-55"
                  >
                    <GoogleGLogo className="h-4 w-4 shrink-0" />
                    <span>{googleLoading ? 'Connecting to Google...' : 'Continue with Google'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Small Google logo badge at the bottom */}
          <div className="mt-6 pt-4 flex items-center justify-center gap-2 text-[11px] text-muted-slate">
            <GoogleGLogo className="h-3.5 w-3.5 shrink-0" />
            <span>Google & Firebase Auth · Data in Supabase</span>
          </div>
        </div>
      </div>
    </div>
  )
}
