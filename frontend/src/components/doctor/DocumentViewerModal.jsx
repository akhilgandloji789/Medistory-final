import { useCallback, useEffect, useRef, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  ExternalLink,
  GripVertical,
  Highlighter,
  SplitSquareHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { clampSplitPercent, stepSplitPercent } from '../../lib/themeWipe'
import { CheckmarkDraw } from '../ui/CheckmarkDraw'
import { ErrorState, LoadingSkeleton } from '../ui/States'

pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'

export function DocumentViewerModal({ documentId, initialPage = 1, bbox = null, quoteText = '', onClose }) {
  const [signedUrl, setSignedUrl] = useState('')
  const [filename, setFilename] = useState('Medical Document')
  const [mimeType, setMimeType] = useState('application/pdf')
  const [numPages, setNumPages] = useState(null)
  const [pageNumber, setPageNumber] = useState(initialPage || 1)
  const [scale, setScale] = useState(1.1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [viewMode, setViewMode] = useState('split')
  const [splitPct, setSplitPct] = useState(62)
  const [dragging, setDragging] = useState(false)
  const [citationPulse, setCitationPulse] = useState(false)

  const compareStageRef = useRef(null)
  const pulseTimerRef = useRef(null)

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

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current)
    }
  }, [])

  const hasBboxForPage =
    bbox && Array.isArray(bbox.rects) && bbox.rects.length > 0 && (!bbox.page || bbox.page === pageNumber)

  const triggerCitationFocus = useCallback(() => {
    setCitationPulse(true)
    if (viewMode === 'split' && splitPct > 70) {
      setSplitPct(54)
    }
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current)
    pulseTimerRef.current = window.setTimeout(() => setCitationPulse(false), 1200)
  }, [splitPct, viewMode])

  const updateSplitFromClientX = useCallback((clientX) => {
    const stage = compareStageRef.current
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    if (!rect.width) return
    const nextPct = ((clientX - rect.left) / rect.width) * 100
    setSplitPct(clampSplitPercent(nextPct))
  }, [])

  const handleDividerPointerDown = (e) => {
    e.preventDefault()
    setDragging(true)
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Ignore pointer capture errors
    }
    updateSplitFromClientX(e.clientX)
  }

  const handleDividerPointerMove = (e) => {
    if (!dragging) return
    updateSplitFromClientX(e.clientX)
  }

  const handleDividerPointerUp = (e) => {
    if (!dragging) return
    setDragging(false)
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      // Ignore pointer capture errors
    }
  }

  const handleDividerKeyDown = (e) => {
    const handledKeys = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
    if (!handledKeys.includes(e.key)) return
    e.preventDefault()
    setSplitPct((curr) => stepSplitPercent(curr, e.key, { shift: e.shiftKey }))
  }

  const sourcePreview = loading ? (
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
            <div className="absolute inset-0 pointer-events-none">
              {bbox.rects.map(([x0, y0, x1, y1], idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={triggerCitationFocus}
                  aria-label="Inspect highlighted citation excerpt"
                  style={{
                    left: `${x0 * 100}%`,
                    top: `${y0 * 100}%`,
                    width: `${Math.max((x1 - x0) * 100, 1)}%`,
                    height: `${Math.max((y1 - y0) * 100, 1)}%`,
                  }}
                  className="pointer-events-auto absolute rounded-xs bg-[#F5D66B]/55 ring-2 ring-[#1525A8]/65 hover:bg-[#F5D66B]/75 cursor-pointer"
                />
              ))}
            </div>
          )}
        </div>
      </Document>
    </div>
  )

  const extractedEvidenceBody = (
    <div className={`space-y-4 ${citationPulse ? 'ring-2 ring-[#1525A8]/60 rounded-2xl p-2 -m-2' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-secondary-navy">
          <Highlighter className="h-4 w-4 shrink-0" />
          <span>Cited Evidence</span>
        </div>
        {quoteText && (
          <span className="inline-flex items-center gap-1 rounded-full bg-sage/25 px-2.5 py-0.5 text-[11px] font-semibold text-success-green">
            <CheckmarkDraw size={13} tone="success" />
            Source linked
          </span>
        )}
      </div>

      {quoteText ? (
        <div className="rounded-2xl border border-soft-lavender bg-pale-lavender/50 p-4 text-xs text-ink leading-relaxed space-y-2">
          <p className="font-semibold text-primary-navy">Page {pageNumber} Verbatim Excerpt</p>
          <p className="whitespace-pre-wrap">“{quoteText}”</p>
        </div>
      ) : (
        <p className="text-xs text-muted-slate leading-relaxed">
          Showing page {pageNumber}. Select any timeline fact or chat citation to inspect its exact verbatim quote.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-2.5 rounded-2xl border border-[#DCD5B9] bg-[#FBF8EC] p-3.5 text-xs">
        <div>
          <dt className="text-[11px] text-muted-slate">File</dt>
          <dd className="font-semibold text-ink truncate mt-0.5">{filename}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-slate">Page</dt>
          <dd className="font-semibold text-ink tabular-nums mt-0.5">
            {pageNumber}
            {numPages ? ` / ${numPages}` : ''}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-slate">Format</dt>
          <dd className="font-semibold text-ink mt-0.5">{isImage ? 'Image capture' : 'PDF document'}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-slate">Highlight</dt>
          <dd className="font-semibold text-ink mt-0.5">
            {hasBboxForPage ? `${bbox.rects.length} cited region${bbox.rects.length === 1 ? '' : 's'}` : 'Page jump'}
          </dd>
        </div>
      </dl>

      {!hasBboxForPage && quoteText && (
        <p className="text-[11px] text-muted-slate leading-relaxed">
          Bounding-box coordinates were unavailable for this excerpt (e.g., scanned page); jumped directly to page {pageNumber} with the source text shown above.
        </p>
      )}
    </div>
  )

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
            <div
              role="group"
              aria-label="Comparison layout"
              className="inline-flex items-center rounded-xl border border-[#DCD5B9] bg-[#EFEAD5] p-0.5"
            >
              <button
                type="button"
                onClick={() => setViewMode('split')}
                aria-pressed={viewMode === 'split'}
                className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap ${
                  viewMode === 'split'
                    ? 'bg-[#1525A8] text-[#F6F2DF]'
                    : 'text-[#535775] hover:text-[#1525A8]'
                }`}
              >
                <SplitSquareHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Split compare</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('side')}
                aria-pressed={viewMode === 'side'}
                className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap ${
                  viewMode === 'side'
                    ? 'bg-[#1525A8] text-[#F6F2DF]'
                    : 'text-[#535775] hover:text-[#1525A8]'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Side by side</span>
              </button>
            </div>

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
        {viewMode === 'split' ? (
          <div
            ref={compareStageRef}
            className="relative flex-1 overflow-hidden bg-[#F6F2DF] select-none"
          >
            {/* Left Pane: Original Source Document */}
            <div
              style={{ width: `${splitPct}%` }}
              className="absolute inset-y-0 left-0 overflow-auto overscroll-contain p-5 pt-12 flex justify-center bg-[#F6F2DF]"
            >
              {sourcePreview}
            </div>

            {/* Right Pane: Extracted Fields & Cited Evidence */}
            <div
              style={{ left: `${splitPct}%` }}
              className="absolute inset-y-0 right-0 bg-[#FFFDF5] overflow-y-auto overscroll-contain p-5 pt-12"
            >
              <div className="max-w-lg space-y-4">
                {extractedEvidenceBody}
              </div>
            </div>

            {/* Pinned Corner Orientation Labels */}
            <span className="pointer-events-none absolute left-4 top-3 z-20 rounded-md border border-[#DCD5B9] bg-[#FFFDF5]/95 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#1525A8]">
              Source document
            </span>
            <span className="pointer-events-none absolute right-4 top-3 z-20 rounded-md border border-[#DCD5B9] bg-[#FFFDF5]/95 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#1525A8]">
              Cited excerpt
            </span>

            {/* Draggable Before/After Divider (Mouse, Touch, Keyboard) */}
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="Compare source document and extracted excerpt"
              aria-valuemin={15}
              aria-valuemax={85}
              aria-valuenow={splitPct}
              data-testid="doc-compare-divider"
              onPointerDown={handleDividerPointerDown}
              onPointerMove={handleDividerPointerMove}
              onPointerUp={handleDividerPointerUp}
              onPointerCancel={handleDividerPointerUp}
              onKeyDown={handleDividerKeyDown}
              style={{ left: `${splitPct}%` }}
              className="group absolute inset-y-0 z-30 -translate-x-1/2 w-7 cursor-ew-resize touch-none flex items-center justify-center focus:outline-none focus-visible:!outline-none"
            >
              <span
                aria-hidden="true"
                className="h-full w-[2px] bg-[#1525A8]/65 group-hover:bg-[#1525A8] group-focus-visible:bg-[#1525A8]"
              />
              <span
                aria-hidden="true"
                className={`absolute top-1/2 -translate-y-1/2 inline-flex h-10 w-6 items-center justify-center rounded-full border border-[#DCD5B9] bg-[#FFFDF5] text-[#1525A8] shadow-[0_6px_16px_-6px_rgba(13,22,94,0.38)] group-focus-visible:ring-2 group-focus-visible:ring-[#1525A8] transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                  dragging ? 'scale-105' : 'group-hover:scale-105'
                }`}
              >
                <GripVertical className="h-3.5 w-3.5" />
              </span>
            </div>
          </div>
        ) : (
          <div className="flex-1 grid lg:grid-cols-12 overflow-hidden">
            <div className="lg:col-span-9 overflow-auto overscroll-contain p-6 flex justify-center bg-[#F6F2DF]">
              {sourcePreview}
            </div>

            <aside className="lg:col-span-3 border-t lg:border-t-0 lg:border-l border-warm-border bg-white p-5 overflow-y-auto overscroll-contain">
              {extractedEvidenceBody}
            </aside>
          </div>
        )}
      </div>
    </div>
  )
}
