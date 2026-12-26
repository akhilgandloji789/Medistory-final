/**
 * Local voice navigation parsing, female voice selection, iframe mic messaging,
 * and patient-scoped reply formatting for Medistory. Navigation stays in the
 * browser. Clinical search and Ask go through the stored-record voice pipeline.
 */

const STORED_PATIENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const NO_PATIENT_OPEN_MESSAGE =
  'Open a patient record first. I can search stored clinical history only after a patient chart is open. No clinical facts, doses, or diagnoses are assumed.'

export function isStoredPatientId(value) {
  return STORED_PATIENT_ID.test(String(value || '').trim())
}

export function resolveVoicePatientId({ pathname = '/', openPatientId = null, selfPatientId = null } = {}) {
  const path = String(pathname || '/')
  const doctorChart = path.match(/^\/doctor\/patients\/([^/?#]+)/)
  if (doctorChart?.[1]) return doctorChart[1]
  if (path.startsWith('/demo/workspace')) return openPatientId || 'demo-patient'
  if (openPatientId) return openPatientId
  if (path.startsWith('/patient') && selfPatientId) return selfPatientId
  return null
}

export function formatCitedPipelineReply(answerText, citations = [], records = []) {
  const answer = String(answerText || '').trim()
  const sourceRows = (Array.isArray(citations) && citations.length ? citations : records) || []
  const cites = sourceRows
    .map((item) => {
      const id = item?.fact_id || item?.id || item?.document_id
      if (!id) return ''
      const date = item.event_date || item.document_date || item.date || 'date unknown'
      const name = item.name || item.document_filename || 'stored record'
      return `${name} (${date}; id ${id})`
    })
    .filter(Boolean)
  if (!cites.length) return answer
  const citationLine = `Sources: ${cites.join('; ')}.`
  if (answer.includes('Sources:')) return answer
  return answer ? `${answer} ${citationLine}` : citationLine
}

export function pipelineMatchesFromSearch(payload) {
  const rows = [
    ...(payload?.documented_condition || []),
    ...(payload?.matching_tablets || []),
    ...(payload?.matching_records || []),
  ]
  const seen = new Set()
  const matches = []
  for (const item of rows) {
    const id = item?.fact_id || item?.id || item?.document_id
    if (!id || seen.has(id)) continue
    seen.add(id)
    const date = item.event_date || item.document_date || ''
    matches.push({
      id: `voice-cite-${id}`,
      factId: item.fact_id || item.id || null,
      heading: item.name || item.document_filename || 'Stored record',
      snippet: [date, `id ${id}`, item.dosage].filter(Boolean).join(' · '),
    })
  }
  return matches
}

export const VOICE_LANGUAGES = [
  { id: 'en-IN', short: 'EN', label: 'English (India)' },
  { id: 'hi-IN', short: 'हिंदी', label: 'Hindi (India)' },
  { id: 'te-IN', short: 'తెలుగు', label: 'Telugu (India)' },
]

export const VOICE_DEMO_CHIPS = [
  { id: 'thyroid', label: 'thyroid' },
  { id: 'diabetes', label: 'diabetes' },
  { id: 'blood-pressure', label: 'blood pressure' },
]

export const STANDALONE_PREVIEW_ORIGIN =
  'https://ais-dev-qd3rtyb3tmkhgm2yui4srw-860404778554.asia-east1.run.app'

export function getStandaloneMicUrl(pathname = '/', search = '', hash = '') {
  const safePath = String(pathname || '/').startsWith('/') ? String(pathname || '/') : `/${pathname}`
  return `${STANDALONE_PREVIEW_ORIGIN}${safePath}${search || ''}${hash || ''}`
}

export function resolveMicBlockedMessage({ inIframe = false, lang = 'en-IN' } = {}) {
  if (inIframe) {
    if (lang === 'hi-IN') {
      return 'इस एम्बेडेड प्रीव्यू में माइक्रोफ़ोन ब्लॉक है। वॉइस उपयोग करने के लिए पूरा टैब खोलें, या नीचे टाइप करके खोजें।'
    }
    if (lang === 'te-IN') {
      return 'ఈ ఎంబెడెడ్ ప్రివ్యూలో మైక్రోఫోన్ బ్లాక్ చేయబడింది. వాయిస్ కోసం పూర్తి ట్యాబ్‌ను తెరవండి లేదా క్రింద టైప్ చేసి వెతకండి.'
    }
    return 'Microphone is blocked inside this embedded preview. Open the standalone tab to allow mic access, or keep typing to search.'
  }
  if (lang === 'hi-IN') {
    return 'माइक्रोफ़ोन की अनुमति नहीं मिली। ब्राउज़र में माइक की अनुमति दें, या टाइप करके खोजें।'
  }
  if (lang === 'te-IN') {
    return 'మైక్రోఫోన్ అనుమతి నిరాకరించబడింది. బ్రౌజర్‌లో అనుమతి ఇవ్వండి లేదా టైప్ చేసి వెతకండి.'
  }
  return 'Microphone permission was denied. Allow mic access in your browser address bar, or type to search.'
}

const FEMALE_VOICE_HINTS = [
  'heera',
  'lekha',
  'neerja',
  'priya',
  'shruti',
  'veena',
  'kalpana',
  'swara',
  'aditi',
  'raveena',
  'samantha',
  'victoria',
  'karen',
  'moira',
  'tessa',
  'fiona',
  'zira',
  'aria',
  'jenny',
  'female',
  'woman',
]

function normalizeUtterance(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[.?!,;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Selects the best available browser SpeechSynthesisVoice for the requested BCP-47 locale,
 * strongly preferring a female voice when available.
 */
export function pickPreferredFemaleVoice(voices = [], langCode = 'en-IN') {
  if (!Array.isArray(voices) || voices.length === 0) return null
  const target = String(langCode || 'en-IN').toLowerCase()
  const baseLang = target.split('-')[0]

  const isFemale = (voice) => {
    const name = `${voice?.name || ''} ${voice?.voiceURI || ''}`.toLowerCase()
    return FEMALE_VOICE_HINTS.some((hint) => name.includes(hint))
  }

  const exactMatch = voices.filter((v) => String(v?.lang || '').toLowerCase() === target)
  const exactFemale = exactMatch.find(isFemale)
  if (exactFemale) return exactFemale
  if (exactMatch[0]) return exactMatch[0]

  const baseMatch = voices.filter((v) => String(v?.lang || '').toLowerCase().startsWith(baseLang))
  const baseFemale = baseMatch.find(isFemale)
  if (baseFemale) return baseFemale
  if (baseMatch[0]) return baseMatch[0]

  const anyFemale = voices.find(isFemale)
  if (anyFemale) return anyFemale

  return voices[0] || null
}

/**
 * Parses a spoken or typed voice command locally (no LLM) and maps navigation commands
 * strictly to routes that already exist in Medistory.
 */
export function parseVoiceIntent(rawText, { role = null, pathname = '/' } = {}) {
  const normalized = normalizeUtterance(rawText)
  if (!normalized) {
    return { type: 'empty', query: '' }
  }

  const isDoctor = role === 'doctor'
  const isPatient = role === 'patient'
  const isAdmin = role === 'admin'

  // Go Back — explicit commands only (never trigger on "back pain", "lower back pain", etc.)
  if (
    /^(go back|navigate back|previous page|go to previous page|back)$/.test(normalized) ||
    normalized === 'वापस' ||
    normalized === 'पीछे जाओ' ||
    normalized === 'వెనక్కి' ||
    normalized === 'వెనక్కి వెళ్ళు'
  ) {
    return {
      type: 'back',
      label: 'Going back to the previous page.',
    }
  }

  // Scroll down — explicit commands only (never trigger on "down syndrome", etc.)
  if (
    /^(scroll down|page down|move down|go down|scroll lower|down)$/.test(normalized) ||
    normalized === 'नीचे' ||
    normalized.includes('नीचे स्क्रॉल') ||
    normalized === 'नीचे जाओ' ||
    normalized === 'క్రిందికి' ||
    normalized.includes('క్రిందికి స్क्रోల్')
  ) {
    return {
      type: 'scroll',
      direction: 'down',
      label: 'Scrolling down.',
    }
  }

  // Scroll up — explicit commands only (never trigger on "follow up", "check up", etc.)
  if (
    /^(scroll up|page up|move up|go up|scroll top|go to top|back to top|top|up)$/.test(normalized) ||
    normalized === 'ऊपर' ||
    normalized.includes('ऊपर स्क्रॉल') ||
    normalized === 'ऊपर जाओ' ||
    normalized === 'పైకి' ||
    normalized.includes('పైకి స్क्रోల్')
  ) {
    return {
      type: 'scroll',
      direction: 'up',
      label: 'Scrolling up.',
    }
  }

  // Go to Sign In — explicit commands only
  if (
    /^(sign in|signin|log in|login|go to sign in|open sign in|open login|go to login)$/.test(normalized) ||
    normalized === 'साइन इन' ||
    normalized.includes('साइन इन खोलें') ||
    normalized === 'సైన్ ఇన్' ||
    normalized.includes('సైన్ ఇన్ తెరవండి')
  ) {
    return {
      type: 'navigate',
      to: '/signin',
      label: 'Opening the Sign In page.',
    }
  }

  // Go Home — explicit commands only (never trigger on "home medication", etc.)
  if (
    /^(go home|go to home|open home|home page|landing page|back home|go to landing page|home)$/.test(normalized) ||
    normalized === 'होम' ||
    normalized === 'होम पेज' ||
    normalized === 'హోమ్' ||
    normalized === 'హోమ్ పేజీ'
  ) {
    return {
      type: 'navigate',
      to: '/',
      label: 'Going to the Medistory home page.',
    }
  }

  // Open Camera Capture — explicit commands only
  if (
    /^(open camera|go to camera|camera capture|take photo|scan prescription|camera)$/.test(normalized) ||
    normalized === 'कैमरा' ||
    normalized.includes('कैमरा खोलें') ||
    normalized === 'కెమెరా' ||
    normalized.includes('కెమెరా తెరవండి')
  ) {
    const fallbackRoute = isDoctor
      ? '/doctor/upload'
      : isPatient
        ? '/patient/documents'
        : '/signin'
    const label =
      isDoctor || isPatient
        ? 'Opening Camera Capture for your prescription or report.'
        : 'Camera Capture is available after signing in. Opening the Sign In page.'
    return {
      type: 'camera',
      fallbackRoute,
      label,
    }
  }

  // Open Upload — explicit commands only
  if (
    /^(open upload|go to upload|upload report|upload prescription|upload document|upload pdf|upload|documents|open documents)$/.test(
      normalized
    ) ||
    normalized === 'अपलोड' ||
    normalized.includes('अपलोड खोलें') ||
    normalized === 'అప్‌లోడ్' ||
    normalized.includes('అప్‌లోడ్ తెరవండి')
  ) {
    if (isDoctor) {
      return {
        type: 'navigate',
        to: '/doctor/upload',
        label: 'Opening the doctor upload workspace.',
      }
    }
    if (isPatient) {
      return {
        type: 'navigate',
        to: '/patient/documents',
        label: 'Opening your medical documents and upload page.',
      }
    }
    return {
      type: 'navigate',
      to: '/signin',
      label: 'Sign in first to upload reports or capture prescriptions. Opening Sign In.',
    }
  }

  // Open Timeline / History — explicit commands only
  if (
    /^(open timeline|go to timeline|timeline|my history|health timeline|medical history|open history|go to history|history)$/.test(normalized) ||
    normalized === 'टाइमलाइन' ||
    normalized.includes('टाइमलाइन खोलें') ||
    normalized === 'టైమ్‌లైన్' ||
    normalized.includes('టైమ్‌లైన్ తెరవండి')
  ) {
    if (isDoctor) {
      return {
        type: 'navigate',
        to: '/doctor/history',
        label: 'Opening the clinical timeline.',
      }
    }
    if (isPatient) {
      return {
        type: 'navigate',
        to: '/patient/history',
        label: 'Opening your health timeline.',
      }
    }
    return {
      type: 'navigate',
      to: '/signin',
      label: 'Sign in to view patient timelines. Opening the Sign In page.',
    }
  }

  // Open Anatomy Explorer — explicit commands only
  if (
    /^(open anatomy|go to anatomy|anatomy explorer|human anatomy|body explorer|body map|anatomy)$/.test(normalized) ||
    normalized === 'एनाटॉमी' ||
    normalized.includes('एनाटॉमी खोलें') ||
    normalized === 'అనాటమీ' ||
    normalized.includes('అనాటమీ తెరవండి')
  ) {
    if (pathname.startsWith('/doctor') || pathname.startsWith('/patient')) {
      return {
        type: 'anatomy',
        to: isDoctor ? '/doctor' : '/patient',
        label: 'Jumping to the Human Anatomy Explorer.',
      }
    }
    if (isDoctor) {
      return {
        type: 'anatomy',
        to: '/doctor',
        label: 'Opening the Doctor Dashboard Anatomy Explorer.',
      }
    }
    if (isPatient) {
      return {
        type: 'anatomy',
        to: '/patient',
        label: 'Opening your Patient Dashboard Anatomy Explorer.',
      }
    }
    if (isAdmin) {
      return {
        type: 'navigate',
        to: '/admin',
        label: 'Anatomy Explorer is inside Patient and Doctor workspaces. Staying in Admin.',
      }
    }
    return {
      type: 'navigate',
      to: '/signin',
      label: 'Sign in as a Patient or Doctor to open the personalized Anatomy Explorer.',
    }
  }

  // Default: honest local search across visible page content and existing records
  return {
    type: 'search',
    query: String(rawText || '').trim(),
  }
}

/**
 * Generates an honest, grounded spoken/display reply from search matches without ever
 * inventing clinical facts, doses, or diagnoses.
 */
export function buildSearchSummary(query, matches = [], lang = 'en-IN') {
  const cleanQuery = String(query || '').trim()
  if (!cleanQuery) {
    return lang === 'hi-IN'
      ? 'कृपया खोजने के लिए कोई शब्द बोलें या लिखें।'
      : lang === 'te-IN'
        ? 'దయచేసి వెతకడానికి ఒక పదాన్ని చెప్పండి లేదా టైప్ చేయండి.'
        : 'Please speak or type a term to search this page.'
  }

  if (!Array.isArray(matches) || matches.length === 0) {
    if (lang === 'hi-IN') {
      return `इस पृष्ठ या वर्तमान रिकॉर्ड में "${cleanQuery}" दर्ज नहीं है। मैं किसी भी नैदानिक तथ्य, खुराक या निदान का अनुमान नहीं लगाऊंगी।`
    }
    if (lang === 'te-IN') {
      return `ఈ పేజీ లేదా ప్రస్తుత రికార్డులలో "${cleanQuery}" నమోదు కాలేదు. నేను ఎలాంటి క్లినికల్ వాస్తవాలు, మోతాదులు లేదా రోగ నిర్ధారణలను ఊహించను.`
    }
    return `"${cleanQuery}" is not recorded on this page or in the currently visible records. No clinical facts, doses, or diagnoses are assumed.`
  }

  const count = matches.length
  const firstSnippet = matches[0]?.snippet || ''
  if (lang === 'hi-IN') {
    return `इस पृष्ठ पर "${cleanQuery}" से संबंधित ${count} परिणाम मिले। पहला परिणाम: ${firstSnippet}`
  }
  if (lang === 'te-IN') {
    return `ఈ పేజీలో "${cleanQuery}" కు సంబంధించిన ${count} ఫలితాలు కనిపించాయి. మొదటి ఫలితం: ${firstSnippet}`
  }
  return `Found ${count} ${count === 1 ? 'match' : 'matches'} for "${cleanQuery}" on this page. Top excerpt: ${firstSnippet}`
}

function buildSnippet(text, query) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  const idx = clean.toLowerCase().indexOf(query.toLowerCase())
  if (idx === -1) return clean.slice(0, 140)
  const start = Math.max(0, idx - 46)
  const end = Math.min(clean.length, idx + query.length + 74)
  return `${start > 0 ? '…' : ''}${clean.slice(start, end)}${end < clean.length ? '…' : ''}`
}

/**
 * Searches visible page text inside <main> (and optional in-memory document content)
 * without touching hidden voice-modal UI or SVG text noise.
 */
export function searchVisiblePage(query, maxResults = 6) {
  if (typeof document === 'undefined') return []
  const cleanQuery = String(query || '').trim().toLowerCase()
  if (!cleanQuery) return []

  const fold = (s) => String(s || '').toLowerCase().replace(/[-–—_]+/g, ' ').replace(/\s+/g, ' ').trim()
  const foldedQuery = fold(cleanQuery)
  const terms = foldedQuery.split(' ').filter((t) => t.length >= 2)
  const scope = document.querySelector('main') || document.body
  const candidates = scope.querySelectorAll('h1, h2, h3, h4, p, li, article, td, th, dt, dd')

  const seenText = new Set()
  const results = []

  for (const el of candidates) {
    if (results.length >= maxResults) break
    if (el.closest('[data-voice-panel="true"]') || el.closest('[aria-hidden="true"]')) continue

    const rect = el.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) continue

    const style = window.getComputedStyle(el)
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
      continue
    }

    const raw = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim()
    if (!raw || raw.length < 3 || raw.length > 600) continue

    const lower = raw.toLowerCase()
    const folded = fold(raw)
    const fullMatch = lower.includes(cleanQuery) || (foldedQuery.length > 0 && folded.includes(foldedQuery))
    const allTermsMatch = terms.length > 1 && terms.every((t) => folded.includes(t))
    if (!fullMatch && !allTermsMatch) continue

    const key = raw.slice(0, 100).toLowerCase()
    if (seenText.has(key)) continue
    seenText.add(key)

    // Skip broad container duplicates if a child heading/paragraph already matches
    const hasMatchingChild =
      el.tagName === 'ARTICLE' &&
      Array.from(el.querySelectorAll('h2, h3, p, li')).some((child) => {
        const cFold = fold(child.innerText || '')
        return cFold.includes(foldedQuery) || (terms.length > 1 && terms.every((t) => cFold.includes(t)))
      })
    if (hasMatchingChild) continue

    const headingEl = el.closest('section, article')?.querySelector('h1, h2, h3, h4')
    const heading = headingEl && headingEl !== el
      ? (headingEl.innerText || headingEl.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 64)
      : el.tagName.startsWith('H')
        ? raw.slice(0, 64)
        : 'Page section'

    results.push({
      id: `voice-match-${results.length}`,
      element: el,
      heading,
      snippet: buildSnippet(raw, fullMatch ? cleanQuery : terms[0]),
    })
  }

  return results
}
