import { useEffect, useMemo, useState } from 'react'
import { Camera } from 'lucide-react'
import { AnatomyExplorer } from '../components/doctor/AnatomyExplorer'
import { ReportCaptureBar } from '../components/upload/ReportCaptureBar'
import { VoiceCommandBar } from '../components/voice/VoiceCommandBar'
import { TwentySecondBrief } from '../components/doctor/TwentySecondBrief'
import { CameraCaptureModal } from '../components/ui/CameraCaptureModal'
import { useClinicalFocus } from '../context/ClinicalFocusContext'
import { useOpenPatientScope } from '../hooks/useOpenPatientScope'
import { buildOrganHotspots, hasProcessedReport } from '../lib/organHotspots'

const FACTS = [
  {
    id: 'demo-dm',
    fact_id: 'demo-dm',
    category: 'diagnosis',
    name: 'Type 2 Diabetes Mellitus',
    event_date: '2016-01-01',
  },
  {
    id: 'demo-htn',
    fact_id: 'demo-htn',
    category: 'diagnosis',
    name: 'Essential Hypertension',
    event_date: '2018-04-02',
  },
  {
    id: 'demo-met',
    fact_id: 'demo-met',
    category: 'medication',
    name: 'Metformin',
    dosage: '500 mg',
    normalized_name: 'metformin',
    event_date: '2023-05-10',
  },
  {
    id: 'demo-glu',
    fact_id: 'demo-glu',
    category: 'medication',
    name: 'Glucophage',
    dosage: '1000 mg',
    normalized_name: 'metformin',
    event_date: '2023-05-18',
  },
  {
    id: 'demo-telma',
    fact_id: 'demo-telma',
    category: 'medication',
    name: 'Telma',
    dosage: '40 mg',
    normalized_name: 'telmisartan',
    event_date: '2023-05-10',
  },
  {
    id: 'demo-thyronorm',
    fact_id: 'demo-thyronorm',
    category: 'medication',
    name: 'Thyronorm',
    dosage: '50 mcg',
    normalized_name: 'levothyroxine',
    event_date: '2024-03-12',
  },
]

function fixtureSearch(query) {
  const q = String(query || '').toLowerCase()
  const documented = []
  const indicated = []
  const tablets = []
  let organ = null
  if (q.includes('diabetes') || q.includes('sugar') || q.includes('metformin')) {
    documented.push({ fact_id: 'demo-dm', name: 'Type 2 Diabetes Mellitus', label: 'Documented Condition' })
    tablets.push({ ...FACTS[2], fact_id: FACTS[2].id }, { ...FACTS[3], fact_id: FACTS[3].id })
    organ = 'pancreas'
  } else if (q.includes('thyroid')) {
    indicated.push({
      fact_id: 'demo-thyronorm',
      name: 'Thyronorm',
      dosage: '50 mcg',
      note: 'no written diagnosis on file',
    })
    tablets.push({ ...FACTS[5], fact_id: FACTS[5].id })
    organ = 'thyroid'
  } else if (q.includes('blood pressure') || q.includes('hypertension') || q.includes('bp')) {
    documented.push({ fact_id: 'demo-htn', name: 'Essential Hypertension', label: 'Documented Condition' })
    tablets.push({ ...FACTS[4], fact_id: FACTS[4].id })
    organ = 'heart'
  }
  const duplicates =
    organ === 'pancreas'
      ? [{ statement: "Same-salt medication 'metformin' is documented more than once in overlapping records." }]
      : []
  const parts = []
  if (documented.length) parts.push(`Documented Condition: ${documented.map((d) => d.name).join(', ')}.`)
  if (indicated.length) {
    parts.push(
      `Medication-Indicated Context (no written diagnosis on file): ${indicated
        .map((item) => `${item.name} ${item.dosage || ''}`.trim())
        .join(', ')}.`
    )
  }
  if (!parts.length) parts.push('No matching tablets or records were found in this patient history.')
  return {
    query,
    documented_condition: documented,
    medication_indicated_context: indicated,
    matching_tablets: tablets,
    matching_records: [...documented, ...tablets],
    same_salt_duplicates: duplicates,
    matched_condition: organ ? { organ } : null,
    all_organ_hotspots: buildOrganHotspots(FACTS),
    answer_text: `${parts.join(' ')} This is a stored-record lookup, not a diagnosis.`,
    llm_used: false,
  }
}

export function DemoWorkspacePage() {
  const [uploadNote, setUploadNote] = useState('')
  const [documents, setDocuments] = useState([])
  const [cameraOpen, setCameraOpen] = useState(false)
  const processed = hasProcessedReport({ documents })
  const focus = useClinicalFocus()
  useOpenPatientScope('demo-patient')
  const highlighted = useMemo(() => new Set(focus.highlightFactIds || []), [focus.highlightFactIds])
  const hotspots = useMemo(() => (processed ? buildOrganHotspots(FACTS) : []), [processed])

  useEffect(() => {
    focus.pinSnapshot('demo-patient', {
      patient_id: 'demo-patient',
      data_version: processed ? 2 : 1,
      facts: FACTS,
      organ_hotspots: processed ? buildOrganHotspots(FACTS) : [],
    })
  }, [processed])

  const unlockAnatomy = (files) => {
    focus.invalidateSnapshot('demo-patient')
    setDocuments([
      {
        id: `demo-${Date.now()}`,
        filename: files[0].name,
        processing_status: 'done',
      },
    ])
    setUploadNote(
      `${files[0].name} processed. Report date detected and placed on the timeline. Personalized anatomy is now available.`
    )
    focus.setOrganHotspots(buildOrganHotspots(FACTS))
  }

  return (
    <div className="min-h-dvh bg-parchment px-4 py-6 text-ink">
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="rounded-[6px] cobalt-scanlines p-5 text-parchment">
          <p className="text-[11px] uppercase tracking-[0.16em]">Medistory demo workspace</p>
          <h1 className="font-display text-3xl">Spotlight voice, salt search, and organ mapping</h1>
          <p className="mt-1 text-sm text-parchment/85">Synthetic fixture record for local verification. Not a diagnosis.</p>
        </header>

        <VoiceCommandBar
          patientId="demo-patient"
          fixtureSearch={fixtureSearch}
          fixtureBrief={{
            spoken_handoff:
              'Twenty-second handoff. Documented conditions: Type 2 Diabetes Mellitus, Essential Hypertension. Thyronorm is medication-indicated thyroid context with no written diagnosis on file.',
          }}
        />

        <TwentySecondBrief
          brief={{
            overview: 'Documented conditions include Type 2 Diabetes Mellitus and Essential Hypertension.',
            diagnoses: [
              { name: 'Type 2 Diabetes Mellitus' },
              { name: 'Essential Hypertension' },
            ],
            latest_documented_medications: [
              { name: 'Metformin', dosage: '500 mg' },
              { name: 'Telma', dosage: '40 mg' },
            ],
            allergies_and_uncertainties: [],
            record_conflicts: [{ id: 'dup-metformin' }],
            missing_information: [],
          }}
        />

        <AnatomyExplorer
          patient={{ full_name: 'Demo Patient', sex: 'Male' }}
          documents={documents}
          facts={processed ? FACTS : []}
          onRequestUpload={() => document.getElementById('demo-unlock-upload')?.scrollIntoView({ behavior: 'smooth' })}
          onRequestCamera={() => setCameraOpen(true)}
        />

        <section className="grid gap-5 lg:grid-cols-2">
          <div className="daylight-card p-5">
            <h2 className="font-display text-2xl">Prescription cards</h2>
            {processed ? (
              <ul className="mt-3 space-y-2">
                {FACTS.filter((fact) => fact.category === 'medication').map((fact) => (
                  <li
                    key={fact.id}
                    data-testid={`rx-card-${fact.id}`}
                    className={`rounded-[4px] px-3 py-2 hairline ${
                      highlighted.has(fact.id) ? 'bg-highlight' : 'bg-parchment'
                    }`}
                  >
                    <span className="font-semibold">{fact.name}</span> {fact.dosage} · {fact.event_date}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted-slate">
                Prescription cards appear after the first processed report.
              </p>
            )}
          </div>
          <div className="daylight-card p-5">
            <h2 className="font-display text-2xl">Upload report</h2>
            <div className="mt-3 space-y-3" id="demo-unlock-upload">
              <ReportCaptureBar onFiles={unlockAnatomy} />
              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                data-cursor="Camera"
                className="btn-ios-soft min-h-[44px]"
              >
                <Camera className="h-4 w-4" />
                Camera Capture
              </button>
            </div>
            {uploadNote && <p className="mt-3 text-sm text-ink">{uploadNote}</p>}
          </div>
        </section>
      </div>

      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => unlockAnatomy([file])}
        onFallbackUpload={() => document.querySelector('#demo-unlock-upload input[type="file"]')?.click()}
        title="Capture Prescription or Report"
        subtitle="Take a clear photo to attach to this demo patient record."
      />
    </div>
  )
}
