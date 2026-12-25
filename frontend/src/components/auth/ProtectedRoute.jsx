import { Navigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { LoadingSkeleton } from '../ui/States'

export function roleHomePath(role) {
  if (role === 'admin') return '/admin'
  if (role === 'doctor') return '/doctor'
  if (role === 'patient') return '/patient'
  return '/login'
}

export function ProtectedRoute({ allowedRoles, children }) {
  const { session, profile, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen bg-warm-canvas p-8 max-w-4xl mx-auto">
        <LoadingSkeleton rows={4} />
      </div>
    )
  }

  if (!session || !profile) {
    return <Navigate to="/login" replace />
  }

  if (allowedRoles && !allowedRoles.includes(profile.role)) {
    return <Navigate to={roleHomePath(profile.role)} replace />
  }

  return children
}
