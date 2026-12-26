import { Link, useSearchParams } from 'react-router-dom'
import { MotionConfig, motion, useReducedMotion } from 'framer-motion'
import { ArrowLeft } from 'lucide-react'
import { MedistoryLogo } from '../components/ui/MedistoryLogo'
import { VoiceTriggerButton } from '../components/ui/VoiceTriggerButton'
import { RoleAuthPanel } from '../components/auth/RoleAuthPanel'

const EASE_OUT = [0.23, 1, 0.32, 1]

export function SignInPage() {
  const prefersReduced = useReducedMotion()
  const [searchParams] = useSearchParams()
  const redirectParam = searchParams.get('redirect')
  const safeRedirect = redirectParam && redirectParam.startsWith('/') ? redirectParam : null
  const roleParam = searchParams.get('role')
  const initialRole = ['patient', 'doctor', 'admin'].includes(roleParam) ? roleParam : 'doctor'

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative z-10 min-h-screen flex flex-col bg-[#F6F2DF] text-[#11163A] overflow-x-clip">
        {/* Subtle clinical grid backdrop + soft atmospheric Royal Ultramarine bloom */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(21,37,168,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(21,37,168,0.045) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0"
          style={{
            background:
              'radial-gradient(58% 58% at 84% 16%, rgba(21,37,168,0.10) 0%, rgba(246,242,223,0) 68%), radial-gradient(46% 48% at 14% 88%, rgba(59,130,246,0.08) 0%, rgba(246,242,223,0) 70%)',
          }}
        />

        {/* Top Navigation Bar with clean "← Back to Medistory" link */}
        <motion.header
          initial={prefersReduced ? false : { opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: prefersReduced ? 0 : 0.34, ease: EASE_OUT }}
          className="relative z-20 border-b border-[#DCD5B9]/90 bg-[#F6F2DF]/88 backdrop-blur-md"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <Link
              to="/"
              data-cursor="Back"
              className="group inline-flex items-center gap-2 text-sm font-semibold text-[#1525A8] hover:text-[#111D84] whitespace-nowrap transition-colors duration-200"
            >
              <ArrowLeft className="h-4 w-4 transition-transform duration-200 group-hover:-translate-x-0.5" />
              <span>Back to Medistory</span>
            </Link>

            <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
              <VoiceTriggerButton />
              <Link to="/" data-cursor="Home" className="shrink-0">
                <MedistoryLogo size="sm" />
              </Link>
            </div>
          </div>
        </motion.header>

        {/* Choreographed Editorial Sign-In Stage */}
        <motion.main
          initial={prefersReduced ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: prefersReduced ? 0 : 0.38, ease: EASE_OUT }}
          className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-10 sm:py-14"
        >
          <div className="w-full max-w-5xl space-y-8 sm:space-y-9">
            <div className="max-w-2xl space-y-2.5">
              <motion.p
                initial={prefersReduced ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: prefersReduced ? 0 : 0.32, delay: prefersReduced ? 0 : 0.04, ease: EASE_OUT }}
                className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-[#1525A8]"
              >
                Role-Based Authentication
              </motion.p>
              <motion.h1
                initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: prefersReduced ? 0 : 0.36, delay: prefersReduced ? 0 : 0.08, ease: EASE_OUT }}
                className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-[-0.025em] leading-[1.08] text-[#1525A8] text-balance"
              >
                Sign in as a Patient, Doctor, or Admin
              </motion.h1>
              <motion.p
                initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: prefersReduced ? 0 : 0.36, delay: prefersReduced ? 0 : 0.12, ease: EASE_OUT }}
                className="text-sm sm:text-[15px] text-[#535775] leading-relaxed"
              >
                Select your workspace role below to sign in, upload medical reports or capture prescriptions, and open personalized patient charts.
              </motion.p>
            </div>

            <div className="rounded-[28px] border border-[#DCD5B9] bg-[#EFEAD5]/72 backdrop-blur-sm p-4 sm:p-6 lg:p-7 shadow-[0_24px_60px_-28px_rgba(21,37,168,0.18)]">
              <RoleAuthPanel
                initialRole={initialRole}
                safeRedirect={safeRedirect}
                autoRedirectIfAuthenticated
              />
            </div>
          </div>
        </motion.main>

        <footer className="relative z-10 border-t border-[#DCD5B9]/80 bg-[#EFEAD5]/55">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#535775]">
            <span>MEDISTORY AI — Evidence-first clinical history review. Not a medical diagnosis.</span>
            <Link to="/" data-cursor="Home" className="font-semibold text-[#1525A8] hover:underline whitespace-nowrap">
              Return to Overview
            </Link>
          </div>
        </footer>
      </div>
    </MotionConfig>
  )
}
