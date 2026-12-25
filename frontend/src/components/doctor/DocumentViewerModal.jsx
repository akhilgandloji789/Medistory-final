import { useEffect, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import { ChevronLeft, ChevronRight, ExternalLink, Highlighter, X, ZoomIn, ZoomOut } from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { ErrorState, LoadingSkeleton } from '../ui/States'

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString()

export function DocumentViewerModal({ documentId, initialPage = 1, bbox = null, quoteText = '', onClose }) {
  const [signedUrl, setSignedUrl] = useState('')
  const [filename, setFilename] = useState('Medical Document')
  const [mimeType, setMimeType] = useState('application/pdf')
  const [numPages, setNumPages] = useState(null)
  const [pageNumber, setPageNumber] = useState(initialPage || 1)
  const [scale, setScale] = useState(1.1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const isImage =
    mimeType.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(filename || '')

  const fetchUrl = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest(`/documents/${documentId}/signed-url`)
      setSignedUrl(res.signed_url)
      setFilename(res.filename || 'Medical Document')
      setMimeType(res.mime_type || 'application/pdf')
      setPageNumber(initialPage || 1)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (documentId) fetchUrl()
  }, [documentId, initialPage])

  const hasBboxForPage =
    bbox && Array.isArray(bbox.rects) && bbox.rects.length > 0 && (!bbox.page || bbox.page === pageNumber)

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Original Document Viewer"
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#11163A]/55 p-4 backdrop-blur-sm overscroll-contain"
    >
      <div className="flex h-[90vh] w-full max-w-6xl flex-col rounded-2xl border border-[#DCD5B9] bg-[#F6F2DF] shadow-[0_28px_70px_rgba(17,22,58,0.28)] overflow-hidden">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCD5B9] bg-[#FFFDF5] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold text-[#1525A8] truncate">
              {filename}
            </h2>
            <p className="text-xs text-[#11163A]/65 tabular-nums">
              {isImage ? 'Captured image preview' : `Private 5-minute signed URL · Page ${pageNumber}${numPages ? ` of ${numPages}` : ''}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isImage && (
              <>
                <button
                  type="button"
                  onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                  disabled={pageNumber <= 1}
                  aria-label="Previous page"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#DCD5B9] bg-[#F6F2DF] text-[#11163A] disabled:opacity-40 hover:border-[#1525A8]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPageNumber((p) => (numPages ? Math.min(numPages, p + 1) : p + 1))}
                  disabled={numPages ? pageNumber >= numPages : false}
                  aria-label="Next page"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#DCD5B9] bg-[#F6F2DF] text-[#11163A] disabled:opacity-40 hover:border-[#1525A8]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setScale((s) => Math.max(0.7, Number((s - 0.15).toFixed(2))))}
              aria-label="Zoom out"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#DCD5B9] bg-[#F6F2DF] text-[#11163A] hover:border-[#1525A8]"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setScale((s) => Math.min(2.0, Number((s + 0.15).toFixed(2))))}
              aria-label="Zoom in"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#DCD5B9] bg-[#F6F2DF] text-[#11163A] hover:border-[#1525A8]"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            {signedUrl && (
              <a
                href={isImage ? signedUrl : `${signedUrl}#page=${pageNumber}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCD5B9] bg-[#FFFDF5] px-3.5 text-xs font-semibold text-[#1525A8] hover:border-[#1525A8]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Tab
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document viewer"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#1525A8] text-[#F6F2DF] hover:bg-[#0E1978]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 grid lg:grid-cols-12 overflow-hidden">
          <div className="lg:col-span-9 overflow-auto overscroll-contain p-6 flex justify-center bg-[#F6F2DF]">
            {loading ? (
              <div className="w-full max-w-lg">
                <LoadingSkeleton rows={4} />
              </div>
            ) : error ? (
              <ErrorState message={error} onRetry={fetchUrl} />
            ) : isImage ? (
              <div className="relative inline-block shadow-[0_14px_38px_rgba(17,22,58,0.16)] bg-[#FFFDF5] rounded-xl overflow-hidden h-fit border border-[#DCD5B9]">
                <img
                  src={signedUrl}
                  alt={filename}
                  style={{ width: `${Math.round(scale * 680)}px`, maxWidth: 'none' }}
                  className="block h-auto object-contain"
                />
              </div>
            ) : (
              <div className="relative inline-block shadow-[0_14px_38px_rgba(17,22,58,0.16)] bg-[#FFFDF5] rounded-xl overflow-hidden h-fit border border-[#DCD5B9]">
                <Document
                  file={signedUrl}
                  onLoadSuccess={({ numPages: total }) => setNumPages(total)}
                  loading={<LoadingSkeleton rows={4} />}
                >
                  <div className="relative">
                    <Page
                      pageNumber={pageNumber}
                      scale={scale}
                      renderTextLayer={false}
                      renderAnnotationLayer={false}
                    />
                    {hasBboxForPage && (
                      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                        {bbox.rects.map(([x0, y0, x1, y1], idx) => (
                          <div
                            key={idx}
                            style={{
                              left: `${x0 * 100}%`,
                              top: `${y0 * 100}%`,
                              width: `${Math.max((x1 - x0) * 100, 1)}%`,
                              height: `${Math.max((y1 - y0) * 100, 1)}%`,
                            }}
                            className="absolute rounded-xs bg-[#F5D66B]/55 ring-2 ring-[#1525A8]/60"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </Document>
              </div>
            )}
          </div>

          <aside className="lg:col-span-3 border-t lg:border-t-0 lg:border-l border-warm-border bg-white p-5 overflow-y-auto overscroll-contain space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-secondary-navy">
              <Highlighter className="h-4 w-4" />
              Cited Evidence
            </div>
            {quoteText ? (
              <div className="rounded-2xl border border-soft-lavender bg-pale-lavender/50 p-4 text-xs text-ink leading-relaxed">
                <p className="font-semibold text-primary-navy mb-1">Page {pageNumber} Quote</p>
                <p>“{quoteText}”</p>
              </div>
            ) : (
              <p className="text-xs text-muted-slate">
                Showing page {pageNumber}. Select any timeline fact or chat citation to inspect its exact verbatim quote.
              </p>
            )}
            {!hasBboxForPage && quoteText && (
              <p className="text-[11px] text-muted-slate">
                Bounding-box coordinates were unavailable for this excerpt (e.g., scanned page); jumped directly to page {pageNumber} with the source text shown above.
              </p>
            )}
          </aside>
        </div>
      </div>
    </div>
  )
}
