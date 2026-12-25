export const BRIEF_DURATION_SECONDS = 20

export const BRIEF_CHAPTERS = [
  { id: 'overview', label: 'Overview', start: 0, end: 5 },
  { id: 'meds', label: 'Diagnoses & Meds', start: 5, end: 10 },
  { id: 'conflicts', label: 'Allergies & Conflicts', start: 10, end: 15 },
  { id: 'labs', label: 'Labs & Gaps', start: 15, end: 20 },
]

export function clampBriefTime(seconds) {
  const num = Number(seconds)
  if (!Number.isFinite(num) || num <= 0) return 0
  if (num >= BRIEF_DURATION_SECONDS) return BRIEF_DURATION_SECONDS
  return num
}

export function getBriefChapterIndex(elapsedSeconds) {
  const t = clampBriefTime(elapsedSeconds)
  if (t >= BRIEF_DURATION_SECONDS) return BRIEF_CHAPTERS.length - 1
  const idx = BRIEF_CHAPTERS.findIndex((c) => t >= c.start && t < c.end)
  return idx >= 0 ? idx : 0
}

export function formatBriefTime(seconds) {
  const t = clampBriefTime(seconds)
  return `${t.toFixed(1)}s`
}

export function getBriefProgressPercent(elapsedSeconds) {
  const t = clampBriefTime(elapsedSeconds)
  return Math.round((t / BRIEF_DURATION_SECONDS) * 1000) / 10
}
