import {
  LayoutDashboard,
  Stethoscope,
  Users,
  KeyRound,
  ClipboardList,
  FolderKanban,
  ShieldCheck,
  Clock,
  FileText,
  FileUp,
  MessageSquare,
  QrCode,
  UserCheck,
  AlertTriangle,
} from 'lucide-react'

export const ADMIN_NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/doctors', label: 'Doctors', icon: Stethoscope },
  { to: '/admin/patients', label: 'Patients', icon: Users },
  { to: '/admin/access', label: 'Access Control', icon: KeyRound },
  { to: '/admin/audit', label: 'Audit Logs', icon: ClipboardList },
]

export const DOCTOR_NAV = [
  { to: '/doctor', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/doctor/patients', label: 'Patient Directory', icon: FolderKanban },
  { to: '/doctor/history', label: 'Patient History', icon: Clock },
  { to: '/doctor/chat', label: 'Ask AI', icon: MessageSquare },
  { to: '/doctor/alerts', label: 'Alerts & Radar', icon: AlertTriangle },
  { to: '/doctor/upload', label: 'Upload Files', icon: FileUp },
]

export const PATIENT_NAV = [
  { to: '/patient', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/patient/history', label: 'My History', icon: Clock },
  { to: '/patient/chat', label: 'Ask AI', icon: MessageSquare },
  { to: '/patient/documents', label: 'My Documents', icon: FileText },
  { to: '/patient/medistory-id', label: 'MedistoryID', icon: QrCode },
  { to: '/patient/access', label: 'Doctor Access', icon: ShieldCheck },
  { to: '/patient/profile', label: 'Profile', icon: UserCheck },
]
