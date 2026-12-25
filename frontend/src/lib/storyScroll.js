/**
 * Pure scroll-story math and metadata for the landing page's
 * 4-step clinical transformation showcase.
 */

export const STORY_EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'

export const STORY_STEPS = [
  {
    id: 'intake',
    index: '01',
    label: 'Paper Intake',
    title: 'Messy clinic slips & scattered PDFs',
    caption:
      'Handwritten Indian clinic prescriptions, lab printouts, and discharge summaries arrive tilted, faded, and out of order.',
    start: 0,
    end: 0.25,
  },
  {
    id: 'ocr',
    index: '02',
    label: 'Formulary Snap',
    title: 'OCR locks onto clinical lines',
    caption:
      'Bounding boxes snap onto medications and labs matched against a 253k-entry formulary. Ambiguous or missing doses stay null until a doctor taps to confirm.',
    start: 0.25,
    end: 0.5,
  },
  {
    id: 'conflicts',
    index: '03',
    label: 'Conflict & Gaps',
    title: 'Cross-document contradictions align',
    caption:
      'Allergy conflicts across clinics and overdue lab intervals surface side by side with exact dates and originating document pages.',
    start: 0.5,
    end: 0.75,
  },
  {
    id: 'brief',
    index: '04',
    label: 'Cited Brief',
    title: 'A 5-minute clinical brief with citations',
    caption:
      'Scattered records resolve into a readable Butter-Cream summary with clickable source chips ready for clinician sign-off.',
    start: 0.75,
    end: 1,
  },
]

export const STORY_CITATIONS = {
  rx: {
    id: 'rx',
    chip: 'Rx p.1',
    document: 'Sri Venkateswara Clinic Rx (18 Jan 2025)',
    page: 1,
    excerpt: 'Tab. Amaryl 1-0-0 (Glimepiride 1 mg) · Tab. Glycomet 500 — [dose frequency unspecified] · Tab. Telma 40 OD',
    note: 'Matched to 253k formulary. Missing Glycomet frequency is explicitly preserved as null for clinician confirmation.',
  },
  lab: {
    id: 'lab',
    chip: 'Lab p.2',
    document: 'Apollo Diagnostics Panel (12 Nov 2023)',
    page: 2,
    excerpt: 'HbA1c: 9.1% (Ref < 5.7%) · eGFR: 68 mL/min/1.73m² · Fasting Glucose: 184 mg/dL',
    note: 'No follow-up HbA1c test found across uploaded records for 14 months.',
  },
  allergy: {
    id: 'allergy',
    chip: 'Discharge p.4',
    document: 'Apollo Care Discharge Summary (04 Mar 2024)',
    page: 4,
    excerpt: 'Documented Drug Allergy: Penicillin (moderate rash). Avoid beta-lactam aminopenicillins.',
    note: 'Conflicts with Amoxicillin 500 mg prescription captured from City Heart & Diabetes Clinic (18 Jan 2025).',
  },
}

export function clampProgress(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

export function getStoryStepIndex(progress) {
  const p = clampProgress(progress)
  if (p < 0.25) return 0
  if (p < 0.5) return 1
  if (p < 0.75) return 2
  return 3
}

export function getStorySegmentProgress(progress, start, end) {
  if (end <= start) return 0
  const p = clampProgress(progress)
  return clampProgress((p - start) / (end - start))
}
