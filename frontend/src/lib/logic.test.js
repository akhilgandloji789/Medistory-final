import test from 'node:test'
import assert from 'node:assert/strict'
import { detectAnatomyGender } from './anatomyGender.js'
import {
  classifyRegionContext,
  evaluateAnatomyReadiness,
} from './anatomyGating.js'
import {
  STORY_STEPS,
  clampProgress,
  getStorySegmentProgress,
  getStoryStepIndex,
} from './storyScroll.js'
import {
  computeOrbitalCardPose,
  getOrbitalApexIndex,
} from './orbitalArc.js'
import {
  ANATOMY_LAYERS,
  computeLayerVisibility,
  getGenderProportions,
  matchFactsToRegionStrict,
  resolveCameraPreset,
} from './anatomyModel3D.js'
import {
  BRIEF_DURATION_SECONDS,
  clampBriefTime,
  formatBriefTime,
  getBriefChapterIndex,
  getBriefProgressPercent,
} from './briefPlayer.js'
import {
  CARDIAC_CYCLE_SECONDS,
  computeHeartScale,
  evaluateLubDubWave,
} from './heartPulse.js'
import {
  STANDALONE_PREVIEW_ORIGIN,
  VOICE_DEMO_CHIPS,
  VOICE_LANGUAGES,
  buildSearchSummary,
  formatCitedPipelineReply,
  getStandaloneMicUrl,
  parseVoiceIntent,
  pickPreferredFemaleVoice,
  resolveMicBlockedMessage,
  resolveVoicePatientId,
} from './voiceCommands.js'
import {
  THEME_STORAGE_KEY,
  clampSplitPercent,
  computeInkWipeRadius,
  normalizeTheme,
  stepSplitPercent,
} from './themeWipe.js'
import {
  getDigitTranslatePercent,
  splitOdometerChars,
} from './numberOdometer.js'

test('detectAnatomyGender prioritizes explicit sex from record', () => {
  assert.deepEqual(detectAnatomyGender({ sex: 'Female', full_name: 'Alex' }), {
    gender: 'female',
    source: 'record',
  })
  assert.deepEqual(detectAnatomyGender({ sex: 'm', full_name: 'Lakshmi Devi' }), {
    gender: 'male',
    source: 'record',
  })
})

test('detectAnatomyGender infers from patient names when sex is absent', () => {
  assert.deepEqual(detectAnatomyGender({ full_name: 'Lakshmi Devi' }), {
    gender: 'female',
    source: 'inferred',
  })
  assert.deepEqual(detectAnatomyGender({ full_name: 'Raghavendra Rao' }), {
    gender: 'male',
    source: 'inferred',
  })
  assert.deepEqual(detectAnatomyGender({ full_name: 'Dr. Meera Nair' }), {
    gender: 'female',
    source: 'inferred',
  })
  assert.deepEqual(detectAnatomyGender({ full_name: 'Mrs. Kavya Sharma' }), {
    gender: 'female',
    source: 'inferred',
  })
})

test('detectAnatomyGender returns neutral fallback when unknown', () => {
  assert.deepEqual(detectAnatomyGender({ full_name: 'Jordan Taylor' }), {
    gender: 'neutral',
    source: 'fallback',
  })
  assert.deepEqual(detectAnatomyGender({}), {
    gender: 'neutral',
    source: 'fallback',
  })
})

test('evaluateAnatomyReadiness gates strictly on processed reports', () => {
  assert.deepEqual(evaluateAnatomyReadiness({ documents: [], facts: [{ name: 'HbA1c' }] }), {
    ready: false,
    processedCount: 0,
    pendingCount: 0,
    failedCount: 0,
    hasFacts: true,
  })
  assert.deepEqual(
    evaluateAnatomyReadiness({
      documents: [
        { id: '1', processing_status: 'uploaded' },
        { id: '2', processing_status: 'failed' },
      ],
    }),
    {
      ready: false,
      processedCount: 0,
      pendingCount: 1,
      failedCount: 1,
      hasFacts: false,
    }
  )
  assert.deepEqual(
    evaluateAnatomyReadiness({
      documents: [
        { id: '1', processing_status: 'done' },
        { id: '2', processing_status: 'processing' },
      ],
    }),
    {
      ready: true,
      processedCount: 1,
      pendingCount: 1,
      failedCount: 0,
      hasFacts: false,
    }
  )
  assert.equal(evaluateAnatomyReadiness({ processedCount: 2 }).ready, false)
  assert.equal(evaluateAnatomyReadiness({ processedCount: 0 }).ready, false)
})

test('classifyRegionContext prioritizes documented conditions over medications and labs', () => {
  assert.deepEqual(classifyRegionContext([]), {
    status: 'none',
    conditionCount: 0,
    medicationCount: 0,
    labCount: 0,
    total: 0,
  })
  assert.deepEqual(classifyRegionContext([{ category: 'lab', name: 'HbA1c' }]), {
    status: 'lab',
    conditionCount: 0,
    medicationCount: 0,
    labCount: 1,
    total: 1,
  })
  assert.deepEqual(
    classifyRegionContext([
      { category: 'lab', name: 'HbA1c' },
      { category: 'medication', name: 'Metformin' },
    ]),
    {
      status: 'medication',
      conditionCount: 0,
      medicationCount: 1,
      labCount: 1,
      total: 2,
    }
  )
  assert.deepEqual(
    classifyRegionContext([
      { category: 'medication', name: 'Atorvastatin' },
      { category: 'diagnosis', name: 'Coronary Artery Disease' },
      { category: 'allergy', name: 'Penicillin' },
    ]),
    {
      status: 'documented',
      conditionCount: 2,
      medicationCount: 1,
      labCount: 0,
      total: 3,
    }
  )
})

test('storyScroll clamps progress and maps all 4 linear chapters', () => {
  assert.equal(STORY_STEPS.length, 4)
  assert.equal(clampProgress(-0.5), 0)
  assert.equal(clampProgress(0.42), 0.42)
  assert.equal(clampProgress(1.8), 1)
  assert.equal(clampProgress(Number.NaN), 0)
  assert.equal(getStoryStepIndex(0), 0)
  assert.equal(getStoryStepIndex(0.249), 0)
  assert.equal(getStoryStepIndex(0.25), 1)
  assert.equal(getStoryStepIndex(0.5), 2)
  assert.equal(getStoryStepIndex(0.75), 3)
  assert.equal(getStoryStepIndex(1), 3)
  assert.equal(getStorySegmentProgress(0.375, 0.25, 0.5), 0.5)
  assert.equal(getStorySegmentProgress(0.1, 0.25, 0.5), 0)
  assert.equal(getStorySegmentProgress(0.9, 0.25, 0.5), 1)
})

test('computeOrbitalCardPose orbits cards smoothly from left through apex to right', () => {
  const enterLeft = computeOrbitalCardPose({ index: 2, total: 4, progress: 0 })
  const atApex = computeOrbitalCardPose({ index: 2, total: 4, progress: 2 / 3 })
  const exitRight = computeOrbitalCardPose({ index: 2, total: 4, progress: 1 })

  assert.ok(enterLeft.x < 0, 'card entering should start on the left')
  assert.ok(enterLeft.y > 0, 'card entering should curve downward along arc')
  assert.equal(atApex.x, 0)
  assert.equal(atApex.y, 0)
  assert.equal(atApex.scale, 1)
  assert.equal(atApex.opacity, 1)
  assert.equal(atApex.rotateZ, 0)
  assert.equal(atApex.isApex, true)
  assert.ok(exitRight.x > 0, 'card exiting should sweep off to the right')
  assert.ok(exitRight.y > 0, 'card exiting should curve downward along arc')

  assert.equal(getOrbitalApexIndex(0, 4), 0)
  assert.equal(getOrbitalApexIndex(1 / 3, 4), 1)
  assert.equal(getOrbitalApexIndex(2 / 3, 4), 2)
  assert.equal(getOrbitalApexIndex(1, 4), 3)
})

test('briefPlayer keeps fixed 20s bounds, formatting, and chapter mapping', () => {
  assert.equal(BRIEF_DURATION_SECONDS, 20)
  assert.equal(clampBriefTime(-4), 0)
  assert.equal(clampBriefTime(12.4), 12.4)
  assert.equal(clampBriefTime(29), 20)
  assert.equal(formatBriefTime(0), '0.0s')
  assert.equal(formatBriefTime(19.96), '20.0s')
  assert.equal(formatBriefTime(20), '20.0s')
  assert.equal(getBriefChapterIndex(0), 0)
  assert.equal(getBriefChapterIndex(5), 1)
  assert.equal(getBriefChapterIndex(12.5), 2)
  assert.equal(getBriefChapterIndex(18), 3)
  assert.equal(getBriefChapterIndex(20), 3)
  assert.equal(getBriefProgressPercent(10), 50)
})

test('anatomyModel3D isolates layers, presets, proportions, and strict real facts', () => {
  assert.deepEqual(
    ANATOMY_LAYERS.map((l) => l.id),
    ['all', 'muscles', 'nerves', 'skeleton', 'organs']
  )
  assert.equal(computeLayerVisibility('muscles').muscles > 0.9, true)
  assert.equal(computeLayerVisibility('nerves').nerves, 1)
  assert.equal(computeLayerVisibility('skeleton').skeleton, 1)
  assert.equal(computeLayerVisibility('organs').organs, 1)
  assert.equal(resolveCameraPreset('posterior').yaw, Math.PI)
  assert.equal(resolveCameraPreset('lateral').yaw, Math.PI / 2)
  assert.equal(resolveCameraPreset('reset').yaw, 0)

  const female = getGenderProportions('female')
  const male = getGenderProportions('male')
  assert.ok(female.hipWidth > male.hipWidth, 'female pelvis wider than male')
  assert.ok(male.shoulderWidth > female.shoulderWidth, 'male shoulders wider than female')

  assert.deepEqual(matchFactsToRegionStrict([], ['heart']), [])
  const strict = matchFactsToRegionStrict(
    [
      { id: '1', name: 'Essential Hypertension', category: 'diagnosis', verification_status: 'verified' },
      { id: '2', name: 'Atorvastatin', category: 'medication', verification_status: 'rejected' },
      { id: '3', name: 'HbA1c', category: 'lab', verification_status: 'verified' },
    ],
    ['hypertens', 'atorva']
  )
  assert.equal(strict.length, 1)
  assert.equal(strict[0].id, '1')
})

test('heartPulse stays calm at rest and produces systolic lub-dub peaks on hover', () => {
  const restScale = computeHeartScale(evaluateLubDubWave(0.16 * CARDIAC_CYCLE_SECONDS), 0)
  assert.equal(restScale.sx, 1)
  assert.equal(restScale.sy, 1)
  assert.equal(restScale.sz, 1)

  const s1Lub = evaluateLubDubWave(0.16 * CARDIAC_CYCLE_SECONDS)
  const s2Dub = evaluateLubDubWave(0.34 * CARDIAC_CYCLE_SECONDS)
  const diastole = evaluateLubDubWave(0.75 * CARDIAC_CYCLE_SECONDS)
  assert.ok(s1Lub > 0.9, 'S1 lub peak should be strong')
  assert.ok(s2Dub > 0.45 && s2Dub < s1Lub, 'S2 dub peak should be softer than S1 lub')
  assert.ok(diastole < 0.05, 'Diastole rest interval should return near zero')

  const activeScale = computeHeartScale(s1Lub, 1)
  assert.ok(activeScale.sx > 1.04 && activeScale.sz > 1.04)
})

test('voiceCommands parses local navigation routes, picks female voices, and reports unrecorded facts honestly', () => {
  assert.deepEqual(
    VOICE_LANGUAGES.map((l) => l.id),
    ['en-IN', 'hi-IN', 'te-IN']
  )
  assert.deepEqual(
    VOICE_DEMO_CHIPS.map((c) => c.label),
    ['thyroid', 'diabetes', 'blood pressure']
  )

  assert.equal(parseVoiceIntent('go to sign in').to, '/signin')
  assert.equal(parseVoiceIntent('go home').to, '/')
  assert.equal(parseVoiceIntent('open upload', { role: 'doctor' }).to, '/doctor/upload')
  assert.equal(parseVoiceIntent('open upload', { role: 'patient' }).to, '/patient/documents')
  assert.equal(parseVoiceIntent('open upload', { role: null }).to, '/signin')
  assert.equal(parseVoiceIntent('open camera', { role: 'patient' }).type, 'camera')
  assert.equal(parseVoiceIntent('open timeline', { role: 'doctor' }).to, '/doctor/history')
  assert.equal(parseVoiceIntent('open timeline', { role: 'patient' }).to, '/patient/history')
  assert.equal(parseVoiceIntent('open anatomy', { role: 'doctor', pathname: '/doctor' }).type, 'anatomy')
  assert.equal(parseVoiceIntent('go back').type, 'back')
  assert.equal(parseVoiceIntent('scroll down').direction, 'down')
  assert.equal(parseVoiceIntent('scroll up').direction, 'up')
  assert.equal(parseVoiceIntent('thyroid').type, 'search')
  assert.equal(
    resolveVoicePatientId({ pathname: '/doctor/patients/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' }),
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  )
  assert.equal(resolveVoicePatientId({ pathname: '/' }), null)
  assert.match(
    formatCitedPipelineReply('Metformin is documented.', [
      { fact_id: '10000000-0000-0000-0000-000000000002', name: 'Metformin', document_date: '2023-05-10' },
    ]),
    /id 10000000-0000-0000-0000-000000000002/
  )

  // Clinical phrases containing navigation keywords must always SEARCH, never navigate/scroll
  for (const phrase of [
    'back pain',
    'lower back pain',
    'down syndrome',
    'follow up',
    'check up',
    'home medication',
    'home blood pressure',
    'cardiac history',
  ]) {
    const parsed = parseVoiceIntent(phrase, { role: 'doctor', pathname: '/doctor' })
    assert.equal(parsed.type, 'search', `Expected "${phrase}" to search, got ${parsed.type}`)
    assert.equal(parsed.query, phrase)
  }

  // Standalone iframe fallback URL & clear embedded-preview messaging
  assert.equal(
    getStandaloneMicUrl('/doctor/history', '?tab=1', '#top'),
    `${STANDALONE_PREVIEW_ORIGIN}/doctor/history?tab=1#top`
  )
  assert.match(resolveMicBlockedMessage({ inIframe: true, lang: 'en-IN' }), /standalone tab/i)
  assert.match(resolveMicBlockedMessage({ inIframe: false, lang: 'en-IN' }), /address bar/i)

  const femaleVoice = pickPreferredFemaleVoice(
    [
      { name: 'Ravi', lang: 'en-IN' },
      { name: 'Microsoft Heera Online', lang: 'en-IN' },
      { name: 'Lekha', lang: 'hi-IN' },
    ],
    'en-IN'
  )
  assert.equal(femaleVoice?.name, 'Microsoft Heera Online')

  const missingSummary = buildSearchSummary('thyroid', [], 'en-IN')
  assert.match(missingSummary, /not recorded/i)
  const hitSummary = buildSearchSummary('diabetes', [{ snippet: 'Diabetes & Heart Care' }], 'en-IN')
  assert.match(hitSummary, /1 match/i)
  assert.match(hitSummary, /Diabetes & Heart Care/i)
})

test('themeWipe normalizes theme, computes full-viewport circle radius, and clamps comparison divider', () => {
  assert.equal(THEME_STORAGE_KEY, 'medistory_theme')
  assert.equal(normalizeTheme('night'), 'night')
  assert.equal(normalizeTheme('light'), 'light')
  assert.equal(normalizeTheme('dark'), 'light')
  assert.equal(normalizeTheme(null), 'light')

  // From top-right corner of 1440x900 viewport, circle must reach bottom-left corner
  const cornerRadius = computeInkWipeRadius(1400, 32, 1440, 900)
  assert.ok(cornerRadius >= Math.hypot(1400, 868))
  // From center, circle reaches any corner
  const centerRadius = computeInkWipeRadius(500, 500, 1000, 1000)
  assert.equal(centerRadius, Math.ceil(Math.hypot(500, 500)))

  assert.equal(clampSplitPercent(-10), 15)
  assert.equal(clampSplitPercent(99), 85)
  assert.equal(clampSplitPercent(54.6), 55)
  assert.equal(clampSplitPercent(Number.NaN), 58)

  assert.equal(stepSplitPercent(50, 'ArrowLeft'), 45)
  assert.equal(stepSplitPercent(50, 'ArrowRight'), 55)
  assert.equal(stepSplitPercent(50, 'ArrowLeft', { shift: true }), 38)
  assert.equal(stepSplitPercent(50, 'Home'), 15)
  assert.equal(stepSplitPercent(50, 'End'), 85)
  assert.equal(stepSplitPercent(16, 'ArrowLeft'), 15)
  assert.equal(stepSplitPercent(84, 'ArrowRight'), 85)
})

test('numberOdometer splits numeric strings cleanly and computes clamped translate percentages', () => {
  const slots = splitOdometerChars(142)
  assert.equal(slots.length, 3)
  assert.deepEqual(
    slots.map((s) => s.digit),
    [1, 4, 2]
  )
  assert.equal(splitOdometerChars(null)[0].digit, 0)
  const neg = splitOdometerChars(-7)
  assert.equal(neg[0].isDigit, false)
  assert.equal(neg[0].char, '-')
  assert.equal(neg[1].digit, 7)

  assert.equal(getDigitTranslatePercent(0), 0)
  assert.equal(getDigitTranslatePercent(5), -50)
  assert.equal(getDigitTranslatePercent(9), -90)
  assert.equal(getDigitTranslatePercent(15), -90)
  assert.equal(getDigitTranslatePercent(-2), 0)
})
