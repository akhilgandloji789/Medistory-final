import { useRef } from 'react'
import { Upload } from 'lucide-react'

export function ReportCaptureBar({
  disabled = false,
  uploading = false,
  onFiles,
  uploadLabel = 'Upload PDF or photo',
}) {
  const fileRef = useRef(null)

  const emitFiles = (fileList) => {
    const files = Array.from(fileList || [])
    if (files.length) onFiles?.(files)
  }

  return (
    <div className="space-y-3" data-testid="report-capture-bar">
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,image/*"
        multiple
        className="sr-only"
        disabled={disabled || uploading}
        onChange={(e) => {
          emitFiles(e.target.files)
          e.target.value = ''
        }}
      />
      <button
        type="button"
        disabled={disabled || uploading}
        onClick={() => fileRef.current?.click()}
        className="btn-ios-primary min-h-[44px]"
      >
        <Upload className="h-4 w-4" />
        {uploading ? 'Extracting…' : uploadLabel}
      </button>
      <p className="text-xs text-muted-slate">
        Upload a PDF or photo of a prescription or report. The report date is detected and placed on the timeline.
      </p>
    </div>
  )
}
