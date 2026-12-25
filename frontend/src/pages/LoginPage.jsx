import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { MedistoryLogo } from '../components/ui/MedistoryLogo'
import { RoleAuthPanel } from '../components/auth/RoleAuthPanel'

export function LoginPage() {
  const [searchParams] = useSearchParams()
  const redirectParam = searchParams.get('redirect')
  const safeRedirect = redirectParam && redirectParam.startsWith('/') ? redirectParam : null
  const roleParam = searchParams.get('role')
  const initialRole = ['patient', 'doctor', 'admin'].includes(roleParam) ? roleParam : 'doctor'

  return (
    <div className="relative z-10 min-h-screen flex items-start sm:items-center justify-center px-4 pt-12 pb-10 sm:py-10">
      <div className="w-full max-w-md rounded-[24px] border border-[#DCD5B9] bg-[#FFFDF5] p-7 sm:p-8 shadow-[0_18px_46px_-18px_rgba(17,22,58,0.22)] space-y-6">
        <div className="flex items-center justify-between gap-3">
          <Link to="/" data-cursor="Home" className="inline-flex items-center">
            <MedistoryLogo size="md" />
          </Link>
          <Link
            to="/"
            data-cursor="Back"
            className="btn-ios-soft px-3 py-1.5 min-h-[32px] text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Home
          </Link>
        </div>

        <RoleAuthPanel
          initialRole={initialRole}
          safeRedirect={safeRedirect}
          autoRedirectIfAuthenticated
          compact
        />
      </div>
    </div>
  )
}
