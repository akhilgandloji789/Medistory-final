import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import jsQR from 'jsqr'
import { AlertCircle, Camera, ImagePlus, QrCode, RotateCcw, Search, SwitchCamera, Upload, X } from 'lucide-react'
import { useToast } from '../../context/ToastContext'
import { SlidingToggle } from '../ui/SlidingToggle'

function parseMedistoryToken(rawValue) {
  const trimmed = (rawValue || '').trim()
  if (!trimmed) return ''
  try {
    if (trimmed.includes('/medistory-id/')) {
      const part = trimmed.split('/medistory-id/')[1].split(/[?#]/)[0].replace(/\/+$/, '')
      return decodeURIComponent(part)
    }
  } catch {
    // fallback to raw string
  }
  return trimmed
}

export function QRScannerModal({ onClose }) {
  const navigate = useNavigate()
  const toast = useToast()
  const handledRef = useRef(false)
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const streamRef = useRef(null)
  const rafRef = useRef(null)
  const fileInputRef = useRef(null)

  const [mode, setMode] = useState('upload') // 'upload' | 'camera'
  const [facingMode, setFacingMode] = useState('environment')
  const [camStatus, setCamStatus] = useState('idle') // idle | starting | live | error
  const [camError, setCamError] = useState('')
  const [manualValue, setManualValue] = useState('')
  const [dragging, setDragging] = useState(false)
  const [decoding, setDecoding] = useState(false)
  const [uploadError, setUploadError] = useState('')

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  const handleDecoded = useCallback(
    (rawText) => {
      if (handledRef.current) return true
      const token = parseMedistoryToken(rawText)
      if (!token || !token.includes('.')) {
        setUploadError('Unrecognized MedistoryID QR code. Try a clearer card image or paste its link.')
        toast.error('Unrecognized MedistoryID QR code.')
        return false
      }
      handledRef.current = true
      stopCamera()
      onClose()
      navigate(`/medistory-id/${encodeURIComponent(token)}`)
      return true
    },
    [navigate, onClose, stopCamera, toast]
  )

  const scanFrameLoop = useCallback(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas || handledRef.current) return
    if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
      const w = Math.min(640, video.videoWidth)
      const h = Math.round((video.videoHeight / video.videoWidth) * w)
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.drawImage(video, 0, 0, w, h)
        const imgData = ctx.getImageData(0, 0, w, h)
        const code = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' })
        if (code?.data) {
          if (handleDecoded(code.data)) return
        }
      }
    }
    rafRef.current = requestAnimationFrame(scanFrameLoop)
  }, [handleDecoded])

  const startCamera = useCallback(
    async (targetFacing = facingMode) => {
      stopCamera()
      setCamError('')
      setUploadError('')
      setCamStatus('starting')
      handledRef.current = false

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCamStatus('error')
        setCamError('Camera preview is unavailable on this device. Use Upload Image or paste the link below.')
        return
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: targetFacing }, width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        })
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play().catch(() => {})
        }
        setCamStatus('live')
        rafRef.current = requestAnimationFrame(scanFrameLoop)
      } catch (err) {
        stopCamera()
        setCamStatus('error')
        const name = err?.name || ''
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCamError('Camera permission denied. Allow camera access or switch to Upload Image.')
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCamError('No camera detected on this device. Use Upload Image or paste the link below.')
        } else {
          setCamError('Could not open camera preview. Switch to Upload Image to decode a saved QR file.')
        }
      }
    },
    [facingMode, scanFrameLoop, stopCamera]
  )

  useEffect(() => {
    if (mode === 'camera') {
      startCamera(facingMode)
    } else {
      stopCamera()
      setCamStatus('idle')
    }
    return () => stopCamera()
  }, [mode]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleFlipCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment'
    setFacingMode(next)
    startCamera(next)
  }

  const handleSnapAndDecode = () => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas || video.videoWidth === 0) return
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const code = jsQR(imgData.data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' })
    if (code?.data) {
      handleDecoded(code.data)
    } else {
      setCamError('No QR code found in this frame. Hold steady closer to the card or use Upload Image.')
    }
  }

  const decodeFile = (file) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setUploadError('Please select a PNG, JPG, or screenshot image file containing the QR code.')
      return
    }
    setUploadError('')
    setDecoding(true)
    handledRef.current = false

    const reader = new FileReader()
    reader.onerror = () => {
      setDecoding(false)
      setUploadError('Could not read the selected image file.')
    }
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => {
        setDecoding(false)
        setUploadError('Selected file could not be loaded as an image.')
      }
      img.onload = () => {
        try {
          const maxDim = 960
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
          const w = Math.max(120, Math.round(img.width * scale))
          const h = Math.max(120, Math.round(img.height * scale))
          const canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          const ctx = canvas.getContext('2d')
          ctx.drawImage(img, 0, 0, w, h)
          const imgData = ctx.getImageData(0, 0, w, h)
          const code = jsQR(imgData.data, w, h, { inversionAttempts: 'attemptBoth' })
          if (code?.data) {
            handleDecoded(code.data)
          } else {
            setUploadError('No QR code detected in that image. Try a clearer screenshot of the MedistoryID card.')
            toast.error('No MedistoryID QR code found in image.')
          }
        } catch {
          setUploadError('Unable to decode image file. Try pasting the MedistoryID link below.')
        } finally {
          setDecoding(false)
        }
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  }

  const handleImageUpload = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    decodeFile(file)
  }

  const handleDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer?.files?.[0]
    decodeFile(file)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#11163A]/55 backdrop-blur-sm p-4 overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-upload-modal-title"
      onClick={() => {
        stopCamera()
        onClose()
      }}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto overscroll-contain rounded-2xl border border-[#DCD5B9] bg-[#FFFDF5] p-6 shadow-[0_24px_60px_rgba(17,22,58,0.28)] space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E8E3CC] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4CCB0] bg-[#EFEAD5] text-[#1525A8]">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h2 id="qr-upload-modal-title" className="font-display text-lg font-bold text-[#1525A8]">
                Scan or Upload MedistoryID QR
              </h2>
              <p className="text-xs text-[#535775]">
                Capture live via camera, upload a QR image, or paste the link.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera()
              onClose()
            }}
            aria-label="Close QR dialog"
            data-cursor="Close"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DCD5B9] bg-[#F6F2DF] text-[#535775] hover:border-[#1525A8] hover:text-[#1525A8]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Silky-smooth Sliding Mode Toggle */}
        <SlidingToggle
          fullWidth
          variant="cream"
          size="sm"
          ariaLabel="QR input mode"
          value={mode}
          onChange={setMode}
          options={[
            { id: 'upload', label: 'Upload Image', icon: ImagePlus, cursorLabel: 'Upload' },
            { id: 'camera', label: 'Camera Capture', icon: Camera, cursorLabel: 'Camera' },
          ]}
        />

        {mode === 'upload' ? (
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`rounded-2xl border-2 border-dashed p-6 text-center space-y-3 transition-colors ${
              dragging ? 'border-[#1525A8] bg-[#EFEAD5]' : 'border-[#CFC7AB] bg-[#F6F2DF]/80'
            }`}
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#D4CCB0] bg-[#FFFDF5] text-[#1525A8]">
              <Upload className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#11163A]">
                Drop a MedistoryID QR image here
              </p>
              <p className="text-xs text-[#535775]">
                Accepts PNG, JPG, or saved screenshots. Decoded locally in your browser.
              </p>
            </div>

            {uploadError && (
              <p role="alert" className="text-xs font-medium text-[#A82020]">
                {uploadError}
              </p>
            )}

            <div className="pt-1 flex flex-wrap justify-center gap-2.5">
              <label
                data-cursor="Upload"
                className="btn-ios-primary px-5 min-h-[42px] text-xs sm:text-sm cursor-pointer"
              >
                <ImagePlus className="h-4 w-4 shrink-0" />
                <span>{decoding ? 'Decoding image...' : 'Upload QR Image'}</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="sr-only"
                />
              </label>
              <button
                type="button"
                onClick={() => setMode('camera')}
                data-cursor="Camera"
                className="btn-ios-soft px-4 min-h-[42px] text-xs sm:text-sm"
              >
                <Camera className="h-4 w-4 shrink-0" />
                Use Camera
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-[#DCD5B9] bg-[#11163A]">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={`h-full w-full object-cover ${camStatus === 'live' ? 'opacity-100' : 'opacity-0'}`}
              />
              {camStatus === 'live' && (
                <div aria-hidden="true" className="pointer-events-none absolute inset-10">
                  <span className="absolute top-0 left-0 h-8 w-8 border-t-2 border-l-2 border-[#F6F2DF] rounded-tl-md" />
                  <span className="absolute top-0 right-0 h-8 w-8 border-t-2 border-r-2 border-[#F6F2DF] rounded-tr-md" />
                  <span className="absolute bottom-0 left-0 h-8 w-8 border-b-2 border-l-2 border-[#F6F2DF] rounded-bl-md" />
                  <span className="absolute bottom-0 right-0 h-8 w-8 border-b-2 border-r-2 border-[#F6F2DF] rounded-br-md" />
                </div>
              )}
              {camStatus === 'starting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-[#F6F2DF] text-xs">
                  <span className="h-7 w-7 rounded-full border-2 border-[#F6F2DF]/25 border-t-[#F6F2DF] animate-spin motion-reduce:animate-none" />
                  <span>Opening camera preview…</span>
                </div>
              )}
              {camStatus === 'error' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#F6F2DF] px-6 text-center">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#A82020]/10 text-[#A82020]">
                    <AlertCircle className="h-5 w-5" />
                  </div>
                  <p className="text-xs leading-relaxed text-[#11163A]/80 max-w-xs">{camError}</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => startCamera(facingMode)}
                      className="btn-ios-secondary px-3.5 min-h-[38px] text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Retry Camera
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('upload')}
                      className="btn-ios-primary px-3.5 min-h-[38px] text-xs"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Upload Image Instead
                    </button>
                  </div>
                </div>
              )}
            </div>
            <canvas ref={canvasRef} className="hidden" />

            {camStatus === 'live' && (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                {camError && <p className="w-full text-xs text-[#A82020]">{camError}</p>}
                <button
                  type="button"
                  onClick={handleFlipCamera}
                  className="btn-ios-secondary px-3.5 min-h-[40px] text-xs"
                >
                  <SwitchCamera className="h-4 w-4" />
                  Flip Camera
                </button>
                <button
                  type="button"
                  onClick={handleSnapAndDecode}
                  data-cursor="Capture"
                  className="btn-ios-primary px-5 min-h-[40px] text-xs"
                >
                  <Camera className="h-4 w-4" />
                  Capture &amp; Decode
                </button>
              </div>
            )}
          </div>
        )}

        {/* Manual MedistoryID URL / Token fallback */}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            handleDecoded(manualValue)
          }}
          className="space-y-2 border-t border-[#E8E3CC] pt-4"
        >
          <label htmlFor="medistory-scan-input" className="block text-xs font-semibold text-[#1525A8]">
            Or paste MedistoryID link / token
          </label>
          <div className="flex items-center gap-2">
            <input
              id="medistory-scan-input"
              type="text"
              value={manualValue}
              onChange={(e) => {
                setManualValue(e.target.value)
                if (uploadError) setUploadError('')
              }}
              placeholder="https://.../medistory-id/SYN-... or token"
              className="input-ios flex-1 py-2 min-h-[42px] text-xs"
            />
            <button
              type="submit"
              disabled={!manualValue.trim()}
              data-cursor="Open"
              className="btn-ios-primary px-4 min-h-[42px] text-xs shrink-0"
            >
              <Search className="h-3.5 w-3.5" />
              Open
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
