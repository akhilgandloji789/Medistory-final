import { useEffect } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { warmBackend } from './lib/api'
import { ThemeProvider } from './context/ThemeContext'
import { ToastProvider } from './context/ToastContext'
import { AuthProvider } from './context/AuthContext'
import { ClinicalFocusProvider } from './context/ClinicalFocusContext'
import { VoiceAgentProvider } from './context/VoiceAgentContext'
import { ProtectedRoute } from './components/auth/ProtectedRoute'
import { HeroVideoBackdrop } from './components/ui/HeroVideoBackdrop'
import { LandingPage } from './pages/LandingPage'
import { SignInPage } from './pages/SignInPage'
import { ForgotPasswordPage } from './pages/ForgotPasswordPage'
import { SetPasswordPage } from './pages/SetPasswordPage'
import { EmergencyPassportView } from './pages/EmergencyPassportView'
import { MedistoryIDScanView } from './pages/MedistoryIDScanView'
import { DemoWorkspacePage } from './pages/DemoWorkspacePage'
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

import { CustomCursor } from './components/ui/CustomCursor'

function PublicVideoLayout() {
  return (
    <div className="relative min-h-screen overflow-x-hidden">
      <HeroVideoBackdrop />
      <Outlet />
    </div>
  )
}

export default function App() {
  useEffect(() => {
    warmBackend()
  }, [])

  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <ClinicalFocusProvider>
            <CustomCursor />
            <BrowserRouter>
              <VoiceAgentProvider>
                <Routes>
                  <Route element={<PublicVideoLayout />}>
                    <Route path="/" element={<LandingPage />} />
                    <Route path="/signin" element={<SignInPage />} />
                    <Route path="/login" element={<SignInPage />} />
                    <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                    <Route path="/reset-password" element={<SetPasswordPage mode="reset" />} />
                    <Route path="/accept-invitation" element={<SetPasswordPage mode="invite" />} />
                  </Route>
                  <Route path="/demo/workspace" element={<DemoWorkspacePage />} />
                  <Route path="/share/:token" element={<EmergencyPassportView />} />
                  <Route path="/medistory-id/:token" element={<MedistoryIDScanView />} />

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
              </VoiceAgentProvider>
            </BrowserRouter>
          </ClinicalFocusProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  )
}
