import { useEffect } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { warmBackend } from './lib/api'
import { ToastProvider } from './context/ToastContext'
import { AuthProvider } from './context/AuthContext'
import { ClinicalFocusProvider } from './context/ClinicalFocusContext'
import { DemoWorkspacePage } from './pages/DemoWorkspacePage'
import { ProtectedRoute } from './components/auth/ProtectedRoute'
import { LandingPage } from './pages/LandingPage'
import { LoginPage } from './pages/LoginPage'
import { ForgotPasswordPage } from './pages/ForgotPasswordPage'
import { SetPasswordPage } from './pages/SetPasswordPage'
import { EmergencyPassportView } from './pages/EmergencyPassportView'
import { MedistoryIDScanView } from './pages/MedistoryIDScanView'
import { AdminDashboard } from './pages/admin/AdminDashboard'
import { AdminDoctorsPage } from './pages/admin/AdminDoctorsPage'
import { AdminPatientsPage } from './pages/admin/AdminPatientsPage'
import { AdminAccessPage } from './pages/admin/AdminAccessPage'
import { AdminAuditPage } from './pages/admin/AdminAuditPage'
import { DoctorDashboard } from './pages/doctor/DoctorDashboard'
import { PatientDirectoryPage } from './pages/doctor/PatientDirectoryPage'
import { PatientDetailPage } from './pages/doctor/PatientDetailPage'
import { DoctorUploadPage } from './pages/doctor/DoctorUploadPage'
import { PatientDashboard } from './pages/patient/PatientDashboard'
import { DoctorAccessPage } from './pages/patient/DoctorAccessPage'
import { MyHistoryPage } from './pages/patient/MyHistoryPage'
import { PatientChatPage } from './pages/patient/PatientChatPage'
import { MyDocumentsPage } from './pages/patient/MyDocumentsPage'
import { PassportQRPage } from './pages/patient/PassportQRPage'
import { ProfilePage } from './pages/patient/ProfilePage'

function PublicLayout() {
  return (
    <div className="relative min-h-dvh overflow-x-clip bg-parchment">
      <Outlet />
    </div>
  )
}

export default function App() {
  useEffect(() => {
    warmBackend()
  }, [])

  return (
    <ToastProvider>
      <AuthProvider>
        <ClinicalFocusProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<PublicLayout />}>
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<SetPasswordPage mode="reset" />} />
              <Route path="/accept-invitation" element={<SetPasswordPage mode="invite" />} />
            </Route>
            <Route path="/demo/workspace" element={<DemoWorkspacePage />} />
            <Route path="/share/:token" element={<EmergencyPassportView />} />
            <Route path="/medistory-id/:token" element={<MedistoryIDScanView />} />

            {/* Admin */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/doctors"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminDoctorsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/patients"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminPatientsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/access"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminAccessPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/audit"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminAuditPage />
                </ProtectedRoute>
              }
            />

            {/* Doctor */}
            <Route
              path="/doctor"
              element={
                <ProtectedRoute allowedRoles={['doctor']}>
                  <DoctorDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/doctor/patients"
              element={
                <ProtectedRoute allowedRoles={['doctor']}>
                  <PatientDirectoryPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/doctor/patients/:patientId"
              element={
                <ProtectedRoute allowedRoles={['doctor']}>
                  <PatientDetailPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/doctor/upload"
              element={
                <ProtectedRoute allowedRoles={['doctor']}>
                  <DoctorUploadPage initialTab="timeline" pageKey="upload" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/doctor/history"
              element={
                <ProtectedRoute allowedRoles={['doctor']}>
                  <DoctorUploadPage initialTab="timeline" pageKey="timeline" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/doctor/chat"
              element={
                <ProtectedRoute allowedRoles={['doctor']}>
                  <DoctorUploadPage initialTab="chat" pageKey="chat" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/doctor/alerts"
              element={
                <ProtectedRoute allowedRoles={['doctor']}>
                  <DoctorUploadPage initialTab="radar" pageKey="radar" />
                </ProtectedRoute>
              }
            />

            {/* Patient */}
            <Route
              path="/patient"
              element={
                <ProtectedRoute allowedRoles={['patient']}>
                  <PatientDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/patient/history"
              element={
                <ProtectedRoute allowedRoles={['patient']}>
                  <MyHistoryPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/patient/chat"
              element={
                <ProtectedRoute allowedRoles={['patient']}>
                  <PatientChatPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/patient/documents"
              element={
                <ProtectedRoute allowedRoles={['patient']}>
                  <MyDocumentsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/patient/medistory-id"
              element={
                <ProtectedRoute allowedRoles={['patient']}>
                  <PassportQRPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/patient/passport"
              element={
                <ProtectedRoute allowedRoles={['patient']}>
                  <PassportQRPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/patient/access"
              element={
                <ProtectedRoute allowedRoles={['patient']}>
                  <DoctorAccessPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/patient/profile"
              element={
                <ProtectedRoute allowedRoles={['patient']}>
                  <ProfilePage />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        </ClinicalFocusProvider>
      </AuthProvider>
    </ToastProvider>
  )
}
