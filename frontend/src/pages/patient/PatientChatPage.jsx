import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AppShell } from '../../components/layout/AppShell'
import { PATIENT_NAV } from '../../lib/nav'
import { ChatTab } from '../../components/doctor/ChatTab'
import { DocumentViewerModal } from '../../components/doctor/DocumentViewerModal'

export function PatientChatPage() {
  const [viewer, setViewer] = useState(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const initialQuestion = searchParams.get('q') || ''

  const clearInitialParam = () => {
    if (searchParams.has('q')) {
      const next = new URLSearchParams(searchParams)
      next.delete('q')
      setSearchParams(next, { replace: true })
    }
  }

  return (
    <AppShell
      title="Ask Medistory AI"
      subtitle="Gemini-powered clinical Q&A grounded strictly in your uploaded medical PDFs"
      navItems={PATIENT_NAV}
    >
      <ChatTab
        apiPrefix="/me"
        mode="patient"
        initialQuestion={initialQuestion}
        onInitialQuestionSent={clearInitialParam}
        onOpenDocument={(documentId, page, bbox, quoteText) =>
          setViewer({ documentId, page, bbox, quoteText })
        }
      />

      {viewer && (
        <DocumentViewerModal
          documentId={viewer.documentId}
          initialPage={viewer.page}
          bbox={viewer.bbox}
          quoteText={viewer.quoteText}
          onClose={() => setViewer(null)}
        />
      )}
    </AppShell>
  )
}
