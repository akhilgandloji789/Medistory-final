import { useEffect } from 'react'
import { useClinicalFocus } from '../context/ClinicalFocusContext'

/** Keep the studio voice control scoped to the chart currently on screen. */
export function useOpenPatientScope(patientId) {
  const { setOpenPatientId } = useClinicalFocus()

  useEffect(() => {
    const nextId = patientId || null
    setOpenPatientId(nextId)
    return () => {
      setOpenPatientId((current) => (current === nextId ? null : current))
    }
  }, [patientId, setOpenPatientId])
}
