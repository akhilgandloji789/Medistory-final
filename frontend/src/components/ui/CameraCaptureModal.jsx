import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, Camera, Check, RotateCcw, SwitchCamera, Upload, X } from 'lucide-react'

/**
 * Reusable live Camera Capture modal for prescriptions and medical documents.
 * Uses navigator.mediaDevices.getUserMedia with rear/front camera toggle,
 * still-photo capture, retake / use photo confirmation, and graceful fallback
 * to file/PDF upload when camera hardware is missing or permission is denied.
 */
export function CameraCaptureModal({
  open,
  onClose,
  onCapture,
  onFallbackUpload,
  title = 'Camera Capture',
  subtitle = 'Frame the prescription or medical document clearly within the guides.',
}) {
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const streamRef = useRef(null)

  const [facingMode, setFacingMode] = useState('environment')
  const [status, setStatus] = useState('starting') // starting | live | captured | error
  const [errorMsg, setErrorMsg] = useState('')
  const [previewUrl, setPreviewUrl] = useState('')
  const [capturedFile, setCapturedFile] = useState(null)

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  const clearPreview = useCallback(() => {
    setPreviewUrl((old) => {
      if (old) URL.revokeObjectURL(old)
      return ''
    })
    setCapturedFile(null)
  }, [])

  const startCamera = useCallback(
    async (targetFacing = facingMode) => {
      stopStream()
      clearPreview()
      setErrorMsg('')
      setStatus('starting')

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStatus('error')
        setErrorMsg(
          'Live camera preview is unavailable in this browser or device. Upload a PDF or photo file instead.'
        )
        return
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        })
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play().catch(() => {})
        }
        setStatus('live')
      } catch (err) {
        stopStream()
        setStatus('error')
        const name = err?.name || ''
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMsg(
            'Camera permission was denied. Allow camera access in your browser settings, or upload a PDF or image file instead.'
          )
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMsg(
            'No camera was detected on this device. Use the file upload option below to attach a prescription PDF or photo.'
          )
        } else {
          setErrorMsg(
            'Could not start the camera preview right now. Please upload a PDF or photo file instead.'
          )
        }
      }
    },
    [facingMode, stopStream, clearPreview]
  )

  useEffect(() => {
    if (!open) {
      stopStream()
      clearPreview()
      setStatus('starting')
      setErrorMsg('')
      return undefined
    }
    startCamera(facingMode)
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      stopStream()
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleFlipCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment'
    setFacingMode(next)
    startCamera(next)
  }

  const handleCapture = () => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas || video.videoWidth === 0 || video.videoHeight === 0) return

    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)

    canvas.toBlob(
      (blob) => {
        if (!blob) return
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
        const file = new File([blob], `prescription-capture-${timestamp}.jpg`, {
          type: 'image/jpeg',
        })
        const url = URL.createObjectURL(blob)
        stopStream()
        setPreviewUrl(url)
        setCapturedFile(file)
        setStatus('captured')
      },
      'image/jpeg',
      0.92
    )
  }

  const handleRetake = () => {
    startCamera(facingMode)
  }

  const handleUsePhoto = () => {
    if (!capturedFile) return
    onCapture?.(capturedFile)
    onClose?.()
  }

  const handleFallback = () => {
    stopStream()
    onClose?.()
    onFallbackUpload?.()
  }

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#11163A]/65 p-4 backdrop-blur-sm overscroll-contain"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.()
      }}
    >
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto overscroll-contain rounded-2xl border border-[#DCD5B9] bg-[#FFFDF5] shadow-[0_28px_70px_rgba(17,22,58,0.34)]">
        {/* Header */}
        <header className="flex items-start justify-between gap-4 border-b border-[#DCD5B9] bg-[#F6F2DF] px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-[#1525A8] flex items-center gap-2">
              <Camera className="h-4.5 w-4.5 shrink-0" />
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-[#11163A]/75 leading-relaxed">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close camera capture"
            data-cursor="Close"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DCD5B9] bg-[#FFFDF5] text-[#11163A] hover:border-[#1525A8] hover:text-[#1525A8]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Viewport */}
        <div className="p-5 space-y-4">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-[#DCD5B9] bg-[#11163A]">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className={`h-full w-full object-cover transition-opacity duration-200 ${
                status === 'live' ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {status === 'live' && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-6">
                <span className="absolute top-0 left-0 h-7 w-7 border-t-2 border-l-2 border-[#F6F2DF]/90 rounded-tl-md" />
                <span className="absolute top-0 right-0 h-7 w-7 border-t-2 border-r-2 border-[#F6F2DF]/90 rounded-tr-md" />
                <span className="absolute bottom-0 left-0 h-7 w-7 border-b-2 border-l-2 border-[#F6F2DF]/90 rounded-bl-md" />
                <span className="absolute bottom-0 right-0 h-7 w-7 border-b-2 border-r-2 border-[#F6F2DF]/90 rounded-br-md" />
              </div>
            )}

            {status === 'starting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#11163A] text-[#F6F2DF] px-6 text-center">
                <span className="h-8 w-8 rounded-full border-2 border-[#F6F2DF]/25 border-t-[#F6F2DF] animate-spin motion-reduce:animate-none" />
                <p className="text-sm font-medium">Requesting camera preview…</p>
              </div>
            )}

            {status === 'captured' && previewUrl && (
              <img
                src={previewUrl}
                alt="Captured prescription preview"
                className="absolute inset-0 h-full w-full object-contain bg-[#11163A]"
              />
            )}

            {status === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#F6F2DF] px-6 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#A82020]/10 text-[#A82020]">
                  <AlertCircle className="h-6 w-6" />
                </div>
                <div className="space-y-1 max-w-sm">
                  <p className="font-display text-sm font-bold text-[#11163A]">
                    Camera unavailable
                  </p>
                  <p className="text-xs leading-relaxed text-[#11163A]/75">{errorMsg}</p>
                </div>
                <button
                  type="button"
                  onClick={() => startCamera(facingMode)}
                  className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-xl border border-[#1525A8]/30 bg-[#FFFDF5] px-4 text-xs font-semibold text-[#1525A8] hover:border-[#1525A8]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Try Camera Again
                </button>
              </div>
            )}
          </div>

          <canvas ref={canvasRef} className="hidden" />

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {onFallbackUpload ? (
              <button
                type="button"
                onClick={handleFallback}
                data-cursor="Upload"
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-[#DCD5B9] bg-[#F6F2DF] px-4 text-xs font-semibold text-[#11163A] hover:border-[#1525A8] hover:text-[#1525A8]"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload File / PDF Instead
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2.5 ml-auto">
              {status === 'live' && (
                <>
                  <button
                    type="button"
                    onClick={handleFlipCamera}
                    aria-label="Switch front or rear camera"
                    data-cursor="Flip"
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#DCD5B9] bg-[#FFFDF5] px-3.5 text-xs font-semibold text-[#11163A] hover:border-[#1525A8] hover:text-[#1525A8]"
                  >
                    <SwitchCamera className="h-4 w-4" />
                    Flip
                  </button>
                  <button
                    type="button"
                    onClick={handleCapture}
                    data-cursor="Capture"
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#1525A8] px-5 text-xs font-semibold text-[#F6F2DF] shadow-[0_8px_20px_rgba(21,37,168,0.28)] hover:bg-[#0E1978]"
                  >
                    <Camera className="h-4 w-4" />
                    Capture Photo
                  </button>
                </>
              )}

              {status === 'captured' && (
                <>
                  <button
                    type="button"
                    onClick={handleRetake}
                    data-cursor="Retake"
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#DCD5B9] bg-[#FFFDF5] px-4 text-xs font-semibold text-[#11163A] hover:border-[#1525A8] hover:text-[#1525A8]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retake
                  </button>
                  <button
                    type="button"
                    onClick={handleUsePhoto}
                    data-cursor="Use photo"
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#1525A8] px-5 text-xs font-semibold text-[#F6F2DF] shadow-[0_8px_20px_rgba(21,37,168,0.28)] hover:bg-[#0E1978]"
                  >
                    <Check className="h-4 w-4" />
                    Use Photo
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
