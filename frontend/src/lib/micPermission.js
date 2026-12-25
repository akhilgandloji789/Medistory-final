/**
 * Ask for microphone access before SpeechRecognition starts.
 * Chrome often reports "not-allowed" when recognition begins without a prior
 * getUserMedia grant, and Hold to Talk can cancel the permission prompt.
 */

export const MIC_PERMISSION_DENIED_MESSAGE = 'Mic permission denied. Allow access or type.'

export async function ensureMicrophoneAccess() {
  if (typeof navigator === 'undefined') {
    return { ok: false, reason: 'unavailable' }
  }

  try {
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({ name: 'microphone' })
      if (status.state === 'denied') {
        return { ok: false, reason: 'denied' }
      }
    }
  } catch {
    // Some browsers reject microphone permission queries; fall through to getUserMedia.
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    return { ok: true }
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    stream.getTracks().forEach((track) => track.stop())
    return { ok: true }
  } catch (err) {
    const name = err?.name || ''
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
      return { ok: false, reason: 'denied' }
    }
    return { ok: false, reason: 'unavailable' }
  }
}
