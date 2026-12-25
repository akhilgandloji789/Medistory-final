/**
 * Pure 3D Human Anatomy data definitions, gender proportion math, layer visibility
 * curves, camera presets, and strict real-patient fact matching helpers.
 */

export const ANATOMY_LAYERS = [
  { id: 'all', label: 'All', short: 'All', description: 'Balanced layered atlas across muscles, bones, nerves, and organs.' },
  { id: 'muscles', label: 'Muscles', short: 'Muscles', description: 'Superficial and deep striated skeletal musculature.' },
  { id: 'nerves', label: 'Nerves', short: 'Nerves', description: 'Central spinal cord and crimson peripheral nerve pathways.' },
  { id: 'skeleton', label: 'Skeleton & Bones', short: 'Skeleton & Bones', description: 'Axial and appendicular skeletal frame, rib cage, and joints.' },
  { id: 'organs', label: 'Organs', short: 'Organs', description: 'Internal viscera with real report-mapped clinical indicators.' },
]

export const CAMERA_PRESETS = {
  anterior: { id: 'anterior', label: 'Anterior', yaw: 0, pitch: 0.04, distance: 3.72 },
  posterior: { id: 'posterior', label: 'Posterior', yaw: Math.PI, pitch: 0.04, distance: 3.72 },
  lateral: { id: 'lateral', label: 'Lateral', yaw: Math.PI / 2, pitch: 0.04, distance: 3.72 },
  reset: { id: 'reset', label: 'Reset', yaw: 0, pitch: 0.04, distance: 3.72 },
}

export function resolveCameraPreset(presetId) {
  return CAMERA_PRESETS[presetId] || CAMERA_PRESETS.anterior
}

export function getGenderProportions(gender) {
  if (gender === 'female') {
    return {
      shoulderWidth: 0.185,
      chestRadiusX: 0.132,
      chestRadiusZ: 0.102,
      waistWidth: 0.108,
      hipWidth: 0.158,
      hipDepth: 0.112,
      thighRadius: 0.068,
      armRadius: 0.036,
      neckRadius: 0.046,
      headScale: 0.96,
      heightScale: 0.97,
      bustContour: 1,
    }
  }
  if (gender === 'male') {
    return {
      shoulderWidth: 0.228,
      chestRadiusX: 0.162,
      chestRadiusZ: 0.112,
      waistWidth: 0.132,
      hipWidth: 0.142,
      hipDepth: 0.104,
      thighRadius: 0.072,
      armRadius: 0.044,
      neckRadius: 0.054,
      headScale: 1.0,
      heightScale: 1.02,
      bustContour: 0,
    }
  }
  return {
    shoulderWidth: 0.205,
    chestRadiusX: 0.146,
    chestRadiusZ: 0.106,
    waistWidth: 0.12,
    hipWidth: 0.148,
    hipDepth: 0.108,
    thighRadius: 0.069,
    armRadius: 0.04,
    neckRadius: 0.05,
    headScale: 0.98,
    heightScale: 1.0,
    bustContour: 0.3,
  }
}

/**
 * Compute target visibility opacities for every anatomical layer based on active filter.
 */
export function computeLayerVisibility(activeLayer = 'all') {
  switch (activeLayer) {
    case 'muscles':
      return { muscles: 0.97, skeleton: 0.08, nerves: 0.04, organs: 0.04, rings: 0.28 }
    case 'nerves':
      return { muscles: 0.09, skeleton: 0.14, nerves: 1.0, organs: 0.07, rings: 0.42 }
    case 'skeleton':
      return { muscles: 0.07, skeleton: 1.0, nerves: 0.05, organs: 0.05, rings: 0.28 }
    case 'organs':
      return { muscles: 0.08, skeleton: 0.12, nerves: 0.08, organs: 1.0, rings: 0.95 }
    case 'all':
    default:
      return { muscles: 0.20, skeleton: 0.86, nerves: 0.96, organs: 0.98, rings: 0.95 }
  }
}

/**
 * Fine-grained interactive anatomical substructures calibrated to standing figure
 * space (y=0 feet, y~1.72 crown, facing +Z anterior).
 */
export const ANATOMY_SUBSTRUCTURES = [
  // Organs
  {
    id: 'heart-ventricles',
    regionId: 'heart',
    layer: 'organs',
    label: 'Heart & Aortic Arch',
    detail: 'Four-chambered myocardium, ascending aorta, pulmonary trunk & coronary vessels.',
    pos: [0.025, 1.245, 0.032],
    radius: 0.065,
  },
  {
    id: 'lungs-bilateral',
    regionId: 'heart',
    layer: 'organs',
    label: 'Lungs (Left & Right Lobes)',
    detail: 'Bilateral pulmonary parenchyma flanking the mediastinum and pericardium.',
    pos: [-0.075, 1.275, 0.015],
    radius: 0.07,
  },
  {
    id: 'cerebrum',
    regionId: 'neuro',
    layer: 'organs',
    label: 'Cerebrum & Brainstem',
    detail: 'Bilateral cerebral hemispheres integrating sensory, motor, and autonomic control.',
    pos: [0, 1.605, 0.008],
    radius: 0.068,
  },
  {
    id: 'thyroid',
    regionId: 'endocrine',
    layer: 'organs',
    label: 'Thyroid Gland',
    detail: 'Butterfly-shaped anterior cervical endocrine gland regulating metabolic rate (TSH/T4).',
    pos: [0, 1.435, 0.035],
    radius: 0.04,
  },
  {
    id: 'liver-stomach',
    regionId: 'metabolic',
    layer: 'organs',
    label: 'Liver & Pancreas',
    detail: 'Hepatic metabolic lobes, gallbladder, stomach, and pancreatic glycemic axis.',
    pos: [0.04, 1.115, 0.034],
    radius: 0.068,
  },
  {
    id: 'kidneys',
    regionId: 'renal',
    layer: 'organs',
    label: 'Kidneys (Bilateral)',
    detail: 'Retroperitoneal renal filtration units governing eGFR, creatinine, and electrolyte balance.',
    pos: [-0.055, 1.07, -0.03],
    radius: 0.055,
  },
  // Nerves
  {
    id: 'spinal-cord',
    regionId: 'neuro',
    layer: 'nerves',
    label: 'Spinal Cord & Plexuses',
    detail: 'Cervical, thoracic, and lumbar neural trunk conducting efferent & afferent signals.',
    pos: [0, 1.24, -0.045],
    radius: 0.055,
  },
  {
    id: 'brachial-nerve',
    regionId: 'neuro',
    layer: 'nerves',
    label: 'Brachial & Median Nerves',
    detail: 'Upper-limb peripheral nerve branches supplying shoulder, arm, and hand sensation.',
    pos: [0.245, 1.19, 0.0],
    radius: 0.05,
  },
  {
    id: 'sciatic-nerve',
    regionId: 'neuro',
    layer: 'nerves',
    label: 'Sciatic & Femoral Nerves',
    detail: 'Primary lower-extremity motor and sensory nerve pathways down to tibial branches.',
    pos: [0.095, 0.62, -0.02],
    radius: 0.055,
  },
  // Skeleton & Bones
  {
    id: 'cranium',
    regionId: 'skeletal',
    layer: 'skeleton',
    label: 'Cranium & Mandible',
    detail: 'Calvarium protecting the brain alongside facial and jaw articulation.',
    pos: [0, 1.62, -0.015],
    radius: 0.072,
  },
  {
    id: 'ribcage',
    regionId: 'skeletal',
    layer: 'skeleton',
    label: 'Rib Cage & Sternum',
    detail: 'Twelve thoracic rib pairs shielding heart, great vessels, and lung fields.',
    pos: [-0.04, 1.27, 0.058],
    radius: 0.07,
  },
  {
    id: 'pelvis',
    regionId: 'skeletal',
    layer: 'skeleton',
    label: 'Pelvis & Iliac Crest',
    detail: 'Load-bearing pelvic ring linking lumbar spine to bilateral hip sockets.',
    pos: [0, 0.905, 0.018],
    radius: 0.075,
  },
  {
    id: 'femur',
    regionId: 'skeletal',
    layer: 'skeleton',
    label: 'Femur & Knee Joint',
    detail: 'Weight-bearing long bone shaft and patellofemoral articulation (DEXA reference).',
    pos: [-0.092, 0.57, 0.012],
    radius: 0.06,
  },
  // Muscles
  {
    id: 'pectorals',
    regionId: 'skeletal',
    layer: 'muscles',
    label: 'Pectoralis Major',
    detail: 'Fan-shaped anterior chest musculature stabilizing glenohumeral adduction.',
    pos: [0.075, 1.305, 0.088],
    radius: 0.065,
  },
  {
    id: 'deltoid',
    regionId: 'skeletal',
    layer: 'muscles',
    label: 'Deltoid Cap',
    detail: 'Tri-headed shoulder musculature powering arm abduction and stabilization.',
    pos: [-0.23, 1.36, 0.01],
    radius: 0.058,
  },
  {
    id: 'rectus-abdominis',
    regionId: 'metabolic',
    layer: 'muscles',
    label: 'Rectus Abdominis & Obliques',
    detail: 'Anterior core wall stabilizing posture, respiration, and intra-abdominal pressure.',
    pos: [0, 1.075, 0.088],
    radius: 0.065,
  },
  {
    id: 'quadriceps',
    regionId: 'skeletal',
    layer: 'muscles',
    label: 'Quadriceps Femoris',
    detail: 'Primary anterior thigh extensor group supporting gait and knee stability.',
    pos: [0.095, 0.64, 0.052],
    radius: 0.062,
  },
]

/**
 * STRICT REAL-PATIENT FACT MATCHER:
 * Never synthesizes or injects mock findings. Only returns records present in `facts`.
 */
export function matchFactsToRegionStrict(facts = [], keywords = []) {
  if (!Array.isArray(facts) || facts.length === 0 || !Array.isArray(keywords) || keywords.length === 0) {
    return []
  }
  return facts.filter((fact) => {
    if (!fact || fact.verification_status === 'rejected') return false
    const hay = `${fact.name || ''} ${fact.category || ''} ${fact.source_text || ''}`.toLowerCase()
    return keywords.some((kw) => hay.includes(kw))
  })
}
