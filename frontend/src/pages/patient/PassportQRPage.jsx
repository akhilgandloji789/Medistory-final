import { useEffect, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import {
  CheckCircle2,
  Copy,
  Download,
  HeartPulse,
  Printer,
  QrCode,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { PATIENT_NAV } from '../../lib/nav'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { ErrorState, LoadingSkeleton } from '../../components/ui/States'
import { MedistoryLogo } from '../../components/ui/MedistoryLogo'
import { DaylightWaveBackdrop } from '../../components/ui/DaylightAccents'

export function PassportQRPage() {
  const [card, setCard] = useState(null)
  const [linkedDoctors, setLinkedDoctors] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const qrContainerRef = useRef(null)
  const toast = useToast()

  const loadMedistoryID = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest('/me/medistory-id')
      setCard(res.medistory_id || res.passport)
      setLinkedDoctors(res.linked_doctors || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadMedistoryID()
  }, [])

  const medistoryUrl = card?.medistory_token
    ? `${window.location.origin}/medistory-id/${encodeURIComponent(card.medistory_token)}`
    : ''

  const downloadQrPng = () => {
    const svg = qrContainerRef.current?.querySelector('svg')
    if (!svg) return
    const serializer = new XMLSerializer()
    const svgStr = serializer.serializeToString(svg)
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      const size = 640
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, size, size)
      ctx.drawImage(img, 48, 48, size - 96, size - 96)
      URL.revokeObjectURL(url)
      const link = document.createElement('a')
      link.download = `MedistoryID-${card?.patient_code || 'card'}.png`
      link.href = canvas.toDataURL('image/png')
      link.click()
      toast.success('MedistoryID QR saved as PNG.')
    }
    img.src = url
  }

  return (
    <AppShell
      title="MedistoryID"
      subtitle="Your single permanent authenticated digital health ID card"
      navItems={PATIENT_NAV}
    >
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadMedistoryID} />
      ) : (
        <div className="space-y-6">
          {/* Aadhaar-Style Permanent MedistoryID Card */}
          <section className="relative overflow-hidden rounded-[30px] bg-gradient-to-br from-[#FBF8EC] via-[#EAE7FC] to-[#DCD7FA] p-6 sm:p-8 shadow-[0_18px_46px_-14px_rgba(79,62,232,0.28)]">
            <DaylightWaveBackdrop variant="lavender" />
            <div className="relative z-10 grid gap-6 lg:grid-cols-12 items-center">
              <div className="lg:col-span-7 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <MedistoryLogo size="sm" />
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1525A8] px-3.5 py-1 text-[11px] font-semibold tracking-normal text-parchment shadow-sm">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Verified · Single Permanent ID
                  </span>
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#1525A8]">
                    Medistory Digital Health Identity
                  </p>
                  <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-primary-navy">
                    {card?.full_name || 'Patient'}
                  </h2>
                </div>

                <div className="rounded-[6px] bg-parchment-elevated  px-5 py-4 flex flex-wrap items-center justify-between gap-4 shadow-[0_8px_24px_rgba(79,62,232,0.08)]">
                  <div>
                    <p className="text-[11px] font-semibold tracking-normal text-muted-slate">
                      MedistoryID Number
                    </p>
                    <p className="font-mono text-xl sm:text-2xl font-semibold tracking-widest text-[#3C2FCF] mt-0.5">
                      {card?.medistory_number || card?.patient_code}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] font-semibold tracking-normal text-muted-slate">
                      Patient Code
                    </p>
                    <p className="font-mono text-sm font-semibold text-primary-navy mt-0.5">
                      {card?.patient_code}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="rounded-[6px] bg-parchment-elevated p-3">
                    <p className="text-muted-slate">DOB</p>
                    <p className="font-semibold text-primary-navy mt-0.5">{card?.date_of_birth || 'Not set'}</p>
                  </div>
                  <div className="rounded-[6px] bg-parchment-elevated p-3">
                    <p className="text-muted-slate">Sex</p>
                    <p className="font-semibold text-primary-navy mt-0.5">{card?.sex || 'Not set'}</p>
                  </div>
                  <div className="rounded-[6px] bg-parchment-elevated p-3">
                    <p className="text-muted-slate">Blood Group</p>
                    <p className="font-semibold text-primary-navy mt-0.5">{card?.blood_group || 'Not set'}</p>
                  </div>
                  <div className="rounded-[6px] bg-parchment-elevated p-3">
                    <p className="text-muted-slate">Emergency</p>
                    <p className="font-semibold text-primary-navy mt-0.5 truncate">
                      {card?.emergency_contact?.phone || 'Not set'}
                    </p>
                  </div>
                </div>

                <p className="text-xs text-secondary-navy/90 leading-relaxed">
                  Show this permanent QR code when visiting any doctor. Scanning links your medical reports,
                  attention highlights, and AI weakness assistant directly into their consultation workspace.
                </p>
              </div>

              {/* Right Column: Single Permanent Authenticated QR */}
              <div className="lg:col-span-5 flex flex-col items-center text-center">
                <div className="rounded-[6px] bg-parchment-elevated p-5 shadow-[0_18px_40px_rgba(79,62,232,0.2)] space-y-3">
                  <div ref={qrContainerRef} className="rounded-[6px] bg-parchment-elevated p-2">
                    {medistoryUrl ? (
                      <QRCodeSVG
                        value={medistoryUrl}
                        size={204}
                        level="M"
                        fgColor="#242254"
                        bgColor="#FFFFFF"
                      />
                    ) : null}
                  </div>
                  <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-[#1525A8]">
                    <QrCode className="h-3.5 w-3.5" />
                    <span>Permanent Authenticated QR</span>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2.5 w-full max-w-xs sm:max-w-none sm:flex sm:flex-wrap sm:justify-center no-print">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(medistoryUrl)
                      toast.success('MedistoryID QR link copied.')
                    }}
                    className="btn-ios-primary col-span-2 sm:col-span-1 w-full sm:w-auto px-4 py-2 min-h-[42px] sm:min-h-[38px] text-xs"
                  >
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                    Copy ID Link
                  </button>
                  <button
                    type="button"
                    onClick={downloadQrPng}
                    className="btn-ios-secondary w-full sm:w-auto px-3 sm:px-4 py-2 min-h-[42px] sm:min-h-[38px] text-xs"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" />
                    Download QR
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="btn-ios-secondary w-full sm:w-auto px-3 sm:px-4 py-2 min-h-[42px] sm:min-h-[38px] text-xs"
                  >
                    <Printer className="h-3.5 w-3.5 shrink-0" />
                    Print Card
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Clinical Snapshot + Doctors Linked via MedistoryID */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="lg:col-span-7 daylight-card p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-primary-navy flex items-center gap-2">
                  <HeartPulse className="h-4 w-4 text-[#1525A8]" />
                  Clinical Card Summary
                </h3>
                <span className="text-xs text-muted-slate">Updated: {card?.last_updated || 'N/A'}</span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 text-xs">
                <div className="rounded-[5px] bg-alert-red/10 p-4">
                  <p className="font-semibold text-alert-red mb-1.5">Allergies</p>
                  {card?.allergies?.length ? (
                    <ul className="space-y-1">
                      {card.allergies.map((a, i) => (
                        <li key={i} className="text-alert-red font-semibold">
                          {a.name}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-muted-slate">None documented</p>
                  )}
                </div>

                <div className="rounded-[5px] bg-[#F4F3FC] p-4">
                  <p className="font-semibold text-primary-navy mb-1.5">Emergency Contact</p>
                  <p className="text-ink font-semibold">{card?.emergency_contact?.name || 'Not set'}</p>
                  <p className="text-muted-slate">{card?.emergency_contact?.phone || '—'}</p>
                </div>

                <div className="rounded-[5px] bg-[#F4F3FC] p-4">
                  <p className="font-semibold text-primary-navy mb-1.5">Documented Conditions</p>
                  <ul className="space-y-1 text-ink">
                    {(card?.documented_conditions || []).map((c, i) => (
                      <li key={i}>{c.name}</li>
                    ))}
                    {!card?.documented_conditions?.length && <li className="text-muted-slate">None</li>}
                  </ul>
                </div>

                <div className="rounded-[5px] bg-[#F4F3FC] p-4">
                  <p className="font-semibold text-primary-navy mb-1.5">Latest Medications</p>
                  <ul className="space-y-1 text-ink">
                    {(card?.latest_documented_medications || []).map((m, i) => (
                      <li key={i}>
                        {m.name} {m.dosage || ''}
                      </li>
                    ))}
                    {!card?.latest_documented_medications?.length && (
                      <li className="text-muted-slate">None</li>
                    )}
                  </ul>
                </div>
              </div>
            </section>

            <section className="lg:col-span-5 daylight-card p-6 space-y-4">
              <div className="flex items-center gap-2 text-primary-navy font-display font-semibold text-base">
                <Stethoscope className="h-4 w-4 text-[#1525A8]" />
                Doctors Linked to Your MedistoryID
              </div>
              <p className="text-xs text-muted-slate">
                Any doctor who scans your MedistoryID QR or receives direct access stays linked here until you revoke access in Doctor Access.
              </p>

              {linkedDoctors.length === 0 ? (
                <p className="rounded-[5px] bg-[#F4F3FC] p-4 text-xs text-muted-slate">
                  No doctors linked yet. Have your doctor scan your MedistoryID QR during your visit.
                </p>
              ) : (
                <ul className="space-y-2.5 text-xs">
                  {linkedDoctors.map((row) => (
                    <li
                      key={row.id}
                      className="flex items-center justify-between gap-3 rounded-[5px] bg-[#F4F3FC] px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-primary-navy truncate">
                          {row.doctor?.full_name || 'Clinician'}
                        </p>
                        <p className="text-[11px] text-muted-slate truncate">
                          {row.doctor?.specialty || row.doctor?.email || 'Verified Physician'}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-sage/25 px-2.5 py-0.5 text-[11px] font-semibold text-success-green shrink-0">
                        <CheckCircle2 className="h-3 w-3" />
                        Active
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </AppShell>
  )
}
