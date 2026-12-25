import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Mail, CheckCircle2 } from 'lucide-react'
import { sendPasswordResetEmail } from 'firebase/auth'
import { firebaseAuth, isFirebaseConfigured } from '../lib/firebase'
import { useToast } from '../context/ToastContext'
import { MedistoryLogo } from '../components/ui/MedistoryLogo'

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const toast = useToast()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSubmitting(true)
    try {
      if (isFirebaseConfigured) {
        await sendPasswordResetEmail(firebaseAuth, email.trim())
      }
      setSent(true)
      toast.success('If the account exists, a reset link has been sent.')
    } catch (err) {
      toast.error(err?.message || 'Unable to send reset email.')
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
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 rounded-full bg-pale-lavender px-3.5 py-1.5 text-xs font-semibold text-secondary-navy hover:bg-soft-lavender mb-5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to sign in
          </Link>

          <h1 className="font-display text-2xl font-bold text-primary-navy">Reset password</h1>
          <p className="mt-1 text-sm text-muted-slate">
            Enter your account email to receive a password reset link.
          </p>

          {sent ? (
            <div className="mt-6 rounded-ios border border-success-green/40 bg-sage/15 p-4 flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-success-green shrink-0 mt-0.5" />
              <p className="text-sm text-ink">
                Check your inbox for the reset link. It will direct you back to set a new password.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="reset-email" className="block text-sm font-medium text-ink mb-1.5">
                  Email address
                </label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-muted-slate absolute left-3.5 top-3.5" />
                  <input
                    id="reset-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="input-ios pl-10"
                  />
                </div>
              </div>
              <button type="submit" disabled={submitting} className="btn-ios-primary w-full">
                {submitting ? 'Sending link...' : 'Send reset link'}
              </button>
            </form>
          )}
      </div>
    </div>
  )
}
