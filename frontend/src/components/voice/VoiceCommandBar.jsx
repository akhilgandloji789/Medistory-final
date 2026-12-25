import { useEffect } from 'react'
import { VoiceCommandBar as PipelineVoiceCommandBar } from '@voice-pipeline/VoiceCommandBar.jsx'
import { apiAudioRequest, apiRequest, apiStreamRequest } from '../../lib/api'
import { useClinicalFocus } from '../../context/ClinicalFocusContext'

export function VoiceCommandBar(props) {
  const { setOpenPatientId } = useClinicalFocus()

  useEffect(() => {
    const patientId = props.patientId || null
    setOpenPatientId(patientId)
    return () => {
      setOpenPatientId((current) => (current === patientId ? null : current))
    }
  }, [setOpenPatientId, props.patientId])

  return (
    <PipelineVoiceCommandBar
      {...props}
      apiRequest={apiRequest}
      apiAudioRequest={apiAudioRequest}
      apiStreamRequest={apiStreamRequest}
      useFocus={useClinicalFocus}
    />
  )
}
