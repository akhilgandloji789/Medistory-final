import { VoiceCommandBar as PipelineVoiceCommandBar } from '@voice-pipeline/VoiceCommandBar.jsx'
import { apiAudioRequest, apiRequest, apiStreamRequest } from '../../lib/api'
import { useClinicalFocus } from '../../context/ClinicalFocusContext'

export function VoiceCommandBar(props) {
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
