import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import jsQR from 'jsqr'
import { ImagePlus, QrCode, Search, X } from 'lucide-react'
import { useToast } from '../../context/ToastContext'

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

  const [decodeError, setDecodeError] = useState('')
  const [manualValue, setManualValue] = useState('')

  const handleDecoded = (rawText) => {
    if (handledRef.current) return true
    const token = parseMedistoryToken(rawText)
    if (!token || !token.includes('.')) {
      toast.error('Unrecognized MedistoryID QR code. Upload a QR image or paste a valid MedistoryID card link.')
      return false
    }
    handledRef.current = true
    onClose()
    navigate(`/medistory-id/${encodeURIComponent(token)}`)
    return true
  }

  const handleImageUpload = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    handledRef.current = false
    setDecodeError('')
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const maxDim = 960
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
        const w = Math.round(img.width * scale)
        const h = Math.round(img.height * scale)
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
          setDecodeError('Could not detect a MedistoryID QR code in that image.')
          toast.error('Could not detect a MedistoryID QR code in that image.')
        }
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D165E]/50  p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-[6px] bg-parchment-elevated/95 backdrop-blur-xl p-6 shadow-[0_24px_64px_rgba(36,34,84,0.28)] space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-pale-lavender text-[#1525A8]">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-primary-navy">Open MedistoryID QR</h2>
              <p className="text-xs text-muted-slate">
                Upload a photo or screenshot of the patient&apos;s MedistoryID card, or paste the ID link.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR scanner"
            className="rounded-full p-2 text-muted-slate hover:bg-pale-lavender"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-[6px] bg-[#FBF8EC] p-4 text-center space-y-3">
          <p className="text-xs text-secondary-navy">
            Upload a photo or screenshot of the patient&apos;s MedistoryID card.
          </p>
          {decodeError && <p className="text-xs text-alert-red">{decodeError}</p>}
          <label className="btn-ios-primary inline-flex w-full sm:w-auto px-3 sm:px-4 py-2 min-h-[42px] sm:min-h-[38px] text-xs cursor-pointer">
            <ImagePlus className="h-4 w-4 shrink-0" />
            Upload QR Image
            <input type="file" accept="image/*" onChange={handleImageUpload} className="sr-only" />
          </label>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            handleDecoded(manualValue)
          }}
          className="space-y-2"
        >
          <label htmlFor="medistory-scan-input" className="block text-xs font-semibold text-primary-navy">
            Or paste MedistoryID QR link / token
          </label>
          <div className="flex items-center gap-2">
            <input
              id="medistory-scan-input"
              type="text"
              value={manualValue}
              onChange={(e) => setManualValue(e.target.value)}
              placeholder="https://.../medistory-id/SYN-... or token"
              className="input-ios flex-1 py-2 min-h-[40px] text-xs"
            />
            <button type="submit" disabled={!manualValue.trim()} className="btn-ios-primary px-4 py-2 min-h-[40px] text-xs">
              <Search className="h-3.5 w-3.5" />
              Open
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
