import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Lock } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { roleHomePath } from '../components/auth/ProtectedRoute'
import { MedistoryLogo } from '../components/ui/MedistoryLogo'

export function SetPasswordPage({ mode = 'reset' }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const { refreshProfile } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setErrorMsg('')
    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters.')
      return
    }
    if (password !== confirm) {
      setErrorMsg('Passwords do not match.')
      return
    }

    setSubmitting(true)
    try {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) {
        setErrorMsg(error.message)
        return
      }
      const me = await refreshProfile()
      toast.success('Password updated successfully.')
      navigate(me ? roleHomePath(me.role) : '/login', { replace: true })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="relative z-10 min-h-screen flex items-center justify-center px-4 py-12">
      <div className="relative w-full max-w-md rounded-[32px] bg-white/75 p-8 shadow-[0_20px_50px_rgba(92,88,178,0.18)] backdrop-blur-md">
          <div className="mb-4">
            <MedistoryLogo size="sm" />
          </div>
          <h1 className="font-display text-2xl font-bold text-primary-navy">
            {mode === 'invite' ? 'Accept invitation & set password' : 'Set new password'}
          </h1>
          <p className="mt-1 text-sm text-muted-slate">
            Choose a strong password of at least 8 characters to activate your account.
          </p>

          {errorMsg && (
            <div
              role="alert"
              className="mt-4 rounded-ios border border-alert-red/40 bg-alert-red/10 px-4 py-3 text-sm text-alert-red"
            >
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="new-password" className="block text-sm font-medium text-ink mb-1.5">
                New password
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-muted-slate absolute left-3.5 top-3.5" />
                <input
                  id="new-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input-ios pl-10"
                />
              </div>
            </div>
            <div>
              <label htmlFor="confirm-password" className="block text-sm font-medium text-ink mb-1.5">
                Confirm password
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-muted-slate absolute left-3.5 top-3.5" />
                <input
                  id="confirm-password"
                  type="password"
                  required
                  minLength={8}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className="input-ios pl-10"
                />
              </div>
            </div>
            <button type="submit" disabled={submitting} className="btn-ios-primary w-full">
              {submitting ? 'Saving password...' : 'Save password'}
            </button>
          </form>
      </div>
    </div>
  )
}
