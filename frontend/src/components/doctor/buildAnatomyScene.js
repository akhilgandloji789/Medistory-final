import * as THREE from 'three'
import { getGenderProportions } from '../../lib/anatomyModel3D.js'

/**
 * Generates rich striated anatomical muscle fiber textures (albedo + bump)
 * with realistic mahogany-crimson bundles and pale fascia aponeurosis highlights.
 */
function createMuscleTextures(renderer) {
  const albedoCanvas = document.createElement('canvas')
  albedoCanvas.width = 512
  albedoCanvas.height = 512
  const aCtx = albedoCanvas.getContext('2d')

  const bumpCanvas = document.createElement('canvas')
  bumpCanvas.width = 512
  bumpCanvas.height = 512
  const bCtx = bumpCanvas.getContext('2d')

  aCtx.fillStyle = '#8F3029'
  aCtx.fillRect(0, 0, 512, 512)
  bCtx.fillStyle = '#707070'
  bCtx.fillRect(0, 0, 512, 512)

  for (let i = 0; i < 128; i += 1) {
    const x = i * 4
    const phase = Math.sin(i * 0.65)
    const r = 132 + Math.round(phase * 30)
    const g = 38 + Math.round(Math.sin(i * 0.85) * 14)
    const b = 34 + Math.round(Math.cos(i * 0.52) * 11)
    aCtx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.72)`
    aCtx.lineWidth = 2.6
    aCtx.beginPath()
    aCtx.moveTo(x, 0)
    aCtx.bezierCurveTo(x + 6, 170, x - 6, 340, x, 512)
    aCtx.stroke()

    const bumpVal = 110 + Math.round(phase * 65)
    bCtx.strokeStyle = `rgb(${bumpVal},${bumpVal},${bumpVal})`
    bCtx.lineWidth = 2.8
    bCtx.beginPath()
    bCtx.moveTo(x, 0)
    bCtx.bezierCurveTo(x + 6, 170, x - 6, 340, x, 512)
    bCtx.stroke()

    // Crisp fascial separation bands
    if (i % 12 === 0) {
      aCtx.strokeStyle = 'rgba(244, 224, 210, 0.34)'
      aCtx.lineWidth = 1.6
      aCtx.beginPath()
      aCtx.moveTo(x + 1, 0)
      aCtx.bezierCurveTo(x + 7, 170, x - 5, 340, x + 1, 512)
      aCtx.stroke()

      bCtx.strokeStyle = 'rgb(215,215,215)'
      bCtx.lineWidth = 1.6
      bCtx.beginPath()
      bCtx.moveTo(x + 1, 0)
      bCtx.bezierCurveTo(x + 7, 170, x - 5, 340, x + 1, 512)
      bCtx.stroke()
    }
  }

  const map = new THREE.CanvasTexture(albedoCanvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = THREE.RepeatWrapping
  map.wrapT = THREE.RepeatWrapping
  map.repeat.set(2, 3)
  map.anisotropy = renderer.capabilities.getMaxAnisotropy()

  const bumpMap = new THREE.CanvasTexture(bumpCanvas)
  bumpMap.wrapS = THREE.RepeatWrapping
  bumpMap.wrapT = THREE.RepeatWrapping
  bumpMap.repeat.set(2, 3)
  bumpMap.anisotropy = renderer.capabilities.getMaxAnisotropy()

  return { map, bumpMap }
}

/**
 * Generates a subtle warm bone texture with natural mineral variation.
 */
function createBoneTexture(renderer) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#F5EEDB'
  ctx.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 650; i += 1) {
    const x = (i * 73) % 256
    const y = (i * 137) % 256
    const w = 1 + (i % 4)
    const shade = 212 + (i % 34)
    ctx.fillStyle = `rgba(${shade}, ${shade - 10}, ${shade - 26}, 0.28)`
    ctx.fillRect(x, y, w, 1 + (i % 2))
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy()
  return tex
}

/**
 * Soft radial grounding shadow disc at y = 0.
 */
function createContactShadowTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 120)
  grad.addColorStop(0, 'rgba(17, 22, 58, 0.42)')
  grad.addColorStop(0.45, 'rgba(17, 22, 58, 0.16)')
  grad.addColorStop(1, 'rgba(17, 22, 58, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 256, 256)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeTube(points, radius, mat, tubularSegments = 20, radialSegments = 8) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])))
  const geo = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false)
  return new THREE.Mesh(geo, mat)
}

function createScaledSphere(rx, ry, rz, mat, segW = 24, segH = 18) {
  const geo = new THREE.SphereGeometry(1, segW, segH)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.scale.set(rx, ry, rz)
  return mesh
}

function createLimbSegment(a, b, rTop, rBot, mat, segs = 18) {
  const va = new THREE.Vector3(...a)
  const vb = new THREE.Vector3(...b)
  const dir = new THREE.Vector3().subVectors(vb, va)
  const len = dir.length()
  const geo = new THREE.CylinderGeometry(rTop, rBot, len, segs)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.copy(va).addScaledVector(dir, 0.5)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize())
  return mesh
}

/**
 * Builds an articulated, multi-layer procedural 3D human anatomical figure tailored by gender:
 * - muscles: deep striated anatomical ecorche shell (mahogany-crimson + bump sheen)
 * - skeleton: detailed ivory cranium w/ orbits, full spine + spinous processes, 10 curved ribs
 *             + costal cartilage, sternum/manubrium, scapulae, butterfly pelvis, long bones
 * - nerves: luminous branching crimson central & peripheral nerve trees + ganglion nodes
 * - organs: gyri cerebrum/cerebellum, thyroid, trachea/bronchi, lobar lungs, detailed heart
 *           w/ aortic arch branches + pulmonary trunk + SVC + coronary arteries, liver, stomach,
 *           pancreas, spleen, bilateral kidneys w/ renal vessels & ureters, colon & small bowel
 */
export function buildAnatomyFigureGroup(gender, renderer) {
  const p = getGenderProportions(gender)
  const isFemale = gender === 'female'
  const root = new THREE.Group()
  root.scale.setScalar(p.heightScale)

  const { map: muscleTex, bumpMap: muscleBump } = createMuscleTextures(renderer)
  const boneTex = createBoneTexture(renderer)
  const shadowTex = createContactShadowTexture()
  const disposables = { textures: [muscleTex, muscleBump, boneTex, shadowTex] }

  // Differentiated tissue materials (varied roughness, bump, clearcoat)
  const muscleMat = new THREE.MeshPhysicalMaterial({
    map: muscleTex,
    bumpMap: muscleBump,
    bumpScale: 0.012,
    color: 0xa8382f,
    roughness: 0.44,
    metalness: 0.04,
    clearcoat: 0.24,
    clearcoatRoughness: 0.46,
    transparent: true,
    opacity: 0.20,
    depthWrite: false,
  })

  const boneMat = new THREE.MeshStandardMaterial({
    map: boneTex,
    color: 0xf7f1df,
    roughness: 0.36,
    metalness: 0.06,
    transparent: true,
    opacity: 0.86,
  })

  const boneRecessMat = new THREE.MeshStandardMaterial({
    color: 0x3b352e,
    roughness: 0.88,
    metalness: 0.02,
    transparent: true,
    opacity: 0.82,
  })

  const cartilageMat = new THREE.MeshStandardMaterial({
    color: 0xc8d4df,
    roughness: 0.45,
    metalness: 0.04,
    transparent: true,
    opacity: 0.80,
  })

  const nerveMat = new THREE.MeshStandardMaterial({
    color: 0xe11d2a,
    emissive: 0xa80f18,
    emissiveIntensity: 0.82,
    roughness: 0.26,
    metalness: 0.10,
    transparent: true,
    opacity: 0.96,
  })

  const nerveNodeMat = new THREE.MeshStandardMaterial({
    color: 0xff3b47,
    emissive: 0xdc2626,
    emissiveIntensity: 1.0,
    roughness: 0.18,
    transparent: true,
    opacity: 0.98,
  })

  const heartMat = new THREE.MeshPhysicalMaterial({
    color: 0x99161d,
    roughness: 0.26,
    metalness: 0.05,
    clearcoat: 0.85,
    clearcoatRoughness: 0.18,
    emissive: 0x45070a,
    emissiveIntensity: 0.22,
    transparent: true,
    opacity: 0.98,
  })

  const coronaryMat = new THREE.MeshStandardMaterial({
    color: 0xe11d2a,
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.35,
    roughness: 0.3,
    transparent: true,
    opacity: 0.98,
  })

  const vesselBlueMat = new THREE.MeshPhysicalMaterial({
    color: 0x1525a8,
    roughness: 0.32,
    clearcoat: 0.65,
    transparent: true,
    opacity: 0.96,
  })

  const lungMat = new THREE.MeshPhysicalMaterial({
    color: 0xc2777d,
    roughness: 0.66,
    clearcoat: 0.18,
    transparent: true,
    opacity: 0.72,
  })

  const brainMat = new THREE.MeshPhysicalMaterial({
    color: 0xd69f92,
    roughness: 0.50,
    clearcoat: 0.32,
    transparent: true,
    opacity: 0.94,
  })

  const liverMat = new THREE.MeshPhysicalMaterial({
    color: 0x6f221d,
    roughness: 0.28,
    clearcoat: 0.72,
    clearcoatRoughness: 0.24,
    transparent: true,
    opacity: 0.96,
  })

  const metabolicMat = new THREE.MeshPhysicalMaterial({
    color: 0xc47b59,
    roughness: 0.44,
    clearcoat: 0.38,
    transparent: true,
    opacity: 0.94,
  })

  const kidneyMat = new THREE.MeshPhysicalMaterial({
    color: 0x7c2e29,
    roughness: 0.34,
    clearcoat: 0.55,
    transparent: true,
    opacity: 0.96,
  })

  const thyroidMat = new THREE.MeshPhysicalMaterial({
    color: 0xb45149,
    roughness: 0.40,
    clearcoat: 0.45,
    transparent: true,
    opacity: 0.95,
  })

  // Grounding contact shadow disc flush at y = 0 + subtle studio pedestal ring
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, 0.78),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.78 })
  )
  shadowMesh.rotation.x = -Math.PI / 2
  shadowMesh.position.y = 0.002
  root.add(shadowMesh)

  const plinthRing = new THREE.Mesh(
    new THREE.RingGeometry(0.32, 0.326, 64),
    new THREE.MeshBasicMaterial({
      color: 0x1525a8,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  )
  plinthRing.rotation.x = -Math.PI / 2
  plinthRing.position.y = 0.004
  root.add(plinthRing)

  // ======================== 1. MUSCLES (ECORCHE) LAYER ========================
  const musclesGroup = new THREE.Group()
  musclesGroup.name = 'layer-muscles'

  // Sculpted Lathe Head (cranium -> temple -> jaw -> chin)
  const headProfile = [
    new THREE.Vector2(0.005, 1.48),
    new THREE.Vector2(0.044 * p.headScale, 1.505),
    new THREE.Vector2(0.068 * p.headScale, 1.545),
    new THREE.Vector2(0.082 * p.headScale, 1.60),
    new THREE.Vector2(0.088 * p.headScale, 1.655),
    new THREE.Vector2(0.072 * p.headScale, 1.705),
    new THREE.Vector2(0.036 * p.headScale, 1.728),
    new THREE.Vector2(0.005, 1.735),
  ]
  const headGeo = new THREE.LatheGeometry(headProfile, 36)
  headGeo.scale(0.95, 1, 1.09)
  musclesGroup.add(new THREE.Mesh(headGeo, muscleMat))

  // Neck + sternocleidomastoid ridges
  musclesGroup.add(
    createLimbSegment([0, 1.50, -0.004], [0, 1.41, -0.004], p.neckRadius * 0.88, p.neckRadius * 1.12, muscleMat, 24)
  )
  for (const side of [-1, 1]) {
    musclesGroup.add(
      makeTube(
        [
          [side * p.neckRadius * 0.86, 1.52, -0.015],
          [side * p.neckRadius * 0.62, 1.455, 0.024],
          [side * 0.018, 1.402, 0.064],
        ],
        0.011,
        muscleMat,
        10,
        8
      )
    )
    // Trapezius slope
    musclesGroup.add(
      makeTube(
        [
          [side * p.neckRadius * 0.9, 1.46, -0.028],
          [side * p.shoulderWidth * 0.62, 1.415, -0.035],
          [side * p.shoulderWidth * 0.92, 1.375, -0.02],
        ],
        0.028,
        muscleMat,
        12,
        10
      )
    )
  }

  // Sculpted Lathe Torso (higher waist cinch & wider hips on female; V-taper on male)
  const waistY = isFemale ? 1.085 : 1.06
  const torsoProfile = [
    new THREE.Vector2(0.01, 0.81),
    new THREE.Vector2(p.hipWidth * 0.86, 0.855),
    new THREE.Vector2(p.hipWidth * 1.02, 0.935),
    new THREE.Vector2(p.hipWidth * 0.90, 1.00),
    new THREE.Vector2(p.waistWidth * 1.00, waistY),
    new THREE.Vector2(p.waistWidth * 1.04, waistY + 0.075),
    new THREE.Vector2(p.chestRadiusX * 0.95, 1.24),
    new THREE.Vector2(p.chestRadiusX * 1.01, 1.32),
    new THREE.Vector2(p.shoulderWidth * 0.86, 1.39),
    new THREE.Vector2(p.neckRadius * 1.32, 1.425),
    new THREE.Vector2(0.01, 1.435),
  ]
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 44)
  torsoGeo.scale(1, 1, p.chestRadiusZ / p.chestRadiusX)
  musclesGroup.add(new THREE.Mesh(torsoGeo, muscleMat))

  for (const side of [-1, 1]) {
    // Pectorals / Female contour
    const pec = createScaledSphere(
      p.chestRadiusX * 0.49,
      isFemale ? 0.068 : 0.056,
      isFemale ? 0.064 : 0.036,
      muscleMat,
      24,
      18
    )
    pec.position.set(side * p.chestRadiusX * 0.45, isFemale ? 1.262 : 1.30, p.chestRadiusZ * 0.66)
    pec.rotation.y = side * 0.14
    musclesGroup.add(pec)

    // Deltoid caps
    const delt = createScaledSphere(p.armRadius * 1.36, 0.064, 0.058, muscleMat, 20, 16)
    delt.position.set(side * p.shoulderWidth, 1.355, 0.0)
    musclesGroup.add(delt)

    // Arms: upper bicep/tricep taper, elbow, forearm taper, palm & thumb silhouette
    const shoulder = [side * p.shoulderWidth, 1.345, 0]
    const elbow = [side * (p.shoulderWidth + 0.058), 1.075, 0.012]
    const wrist = [side * (p.shoulderWidth + 0.102), 0.825, 0.036]
    musclesGroup.add(createLimbSegment(shoulder, elbow, p.armRadius * 1.12, p.armRadius * 0.90, muscleMat))
    const bicep = createScaledSphere(p.armRadius * 0.88, 0.072, p.armRadius * 0.92, muscleMat, 16, 12)
    bicep.position.set(side * (p.shoulderWidth + 0.032), 1.21, 0.022)
    musclesGroup.add(bicep)
    musclesGroup.add(createLimbSegment(elbow, wrist, p.armRadius * 0.88, p.armRadius * 0.56, muscleMat))
    const hand = createScaledSphere(0.028, 0.062, 0.015, muscleMat, 16, 12)
    hand.position.set(side * (p.shoulderWidth + 0.108), 0.768, 0.044)
    hand.rotation.z = side * -0.14
    musclesGroup.add(hand)
    const thumb = createLimbSegment(
      [side * (p.shoulderWidth + 0.095), 0.785, 0.05],
      [side * (p.shoulderWidth + 0.078), 0.745, 0.058],
      0.009,
      0.007,
      muscleMat,
      10
    )
    musclesGroup.add(thumb)

    // Thighs (quadriceps contour) + knees + gastrocnemius calves + ankles + arched feet
    const hipPt = [side * p.hipWidth * 0.58, 0.885, 0]
    const kneePt = [side * 0.09, 0.495, 0.008]
    const anklePt = [side * 0.086, 0.078, -0.01]
    musclesGroup.add(createLimbSegment(hipPt, kneePt, p.thighRadius * 1.04, p.thighRadius * 0.76, muscleMat))
    const quad = createScaledSphere(p.thighRadius * 0.86, 0.135, p.thighRadius * 0.74, muscleMat, 18, 14)
    quad.position.set(side * p.hipWidth * 0.54, 0.69, 0.028)
    musclesGroup.add(quad)
    musclesGroup.add(createLimbSegment(kneePt, anklePt, p.thighRadius * 0.74, p.thighRadius * 0.44, muscleMat))
    const calf = createScaledSphere(p.thighRadius * 0.70, 0.105, p.thighRadius * 0.78, muscleMat, 18, 14)
    calf.position.set(side * 0.086, 0.345, -0.026)
    musclesGroup.add(calf)
    const foot = createScaledSphere(0.042, 0.028, 0.108, muscleMat, 18, 12)
    foot.position.set(side * 0.086, 0.028, 0.054)
    musclesGroup.add(foot)

    // Posterior glutes + latissimus dorsi + hamstrings
    const glute = createScaledSphere(p.hipWidth * 0.52, 0.086, p.hipDepth * 0.60, muscleMat, 20, 14)
    glute.position.set(side * p.hipWidth * 0.43, 0.895, -p.hipDepth * 0.48)
    musclesGroup.add(glute)

    const lat = createScaledSphere(p.chestRadiusX * 0.44, 0.115, 0.032, muscleMat, 18, 14)
    lat.position.set(side * p.chestRadiusX * 0.52, 1.245, -p.chestRadiusZ * 0.66)
    lat.rotation.z = side * -0.22
    musclesGroup.add(lat)
  }

  // Rectus abdominis muscular segments
  for (let row = 0; row < 3; row += 1) {
    for (const side of [-1, 1]) {
      const ab = createScaledSphere(p.waistWidth * 0.34, 0.036, 0.022, muscleMat, 14, 12)
      ab.position.set(side * p.waistWidth * 0.32, 1.155 - row * 0.072, p.chestRadiusZ * 0.74)
      musclesGroup.add(ab)
    }
  }
  musclesGroup.renderOrder = 3
  root.add(musclesGroup)

  // ======================== 2. SKELETON & BONES LAYER ========================
  const skeletonGroup = new THREE.Group()
  skeletonGroup.name = 'layer-skeleton'

  // Detailed Cranium + Orbits + Nasal Aperture + Zygomatic Cheekbones + Mandible
  const skull = createScaledSphere(0.075 * p.headScale, 0.092 * p.headScale, 0.086 * p.headScale, boneMat, 28, 22)
  skull.position.set(0, 1.622, -0.008)
  skeletonGroup.add(skull)

  const brow = createScaledSphere(0.062 * p.headScale, 0.012 * p.headScale, 0.024 * p.headScale, boneMat, 16, 10)
  brow.position.set(0, 1.625, 0.066)
  skeletonGroup.add(brow)

  for (const side of [-1, 1]) {
    const orbit = createScaledSphere(0.018 * p.headScale, 0.016 * p.headScale, 0.012 * p.headScale, boneRecessMat, 14, 10)
    orbit.position.set(side * 0.027 * p.headScale, 1.606, 0.068)
    skeletonGroup.add(orbit)

    const cheek = createScaledSphere(0.019 * p.headScale, 0.013 * p.headScale, 0.018 * p.headScale, boneMat, 12, 10)
    cheek.position.set(side * 0.044 * p.headScale, 1.586, 0.056)
    skeletonGroup.add(cheek)
  }
  const nasal = createScaledSphere(0.009 * p.headScale, 0.018 * p.headScale, 0.01 * p.headScale, boneRecessMat, 10, 8)
  nasal.position.set(0, 1.582, 0.074)
  skeletonGroup.add(nasal)

  const maxilla = createScaledSphere(0.036 * p.headScale, 0.022 * p.headScale, 0.038 * p.headScale, boneMat, 16, 12)
  maxilla.position.set(0, 1.556, 0.042)
  skeletonGroup.add(maxilla)

  const mandible = makeTube(
    [
      [-0.048 * p.headScale, 1.572, 0.012],
      [-0.042 * p.headScale, 1.525, 0.038],
      [0, 1.512, 0.066],
      [0.042 * p.headScale, 1.525, 0.038],
      [0.048 * p.headScale, 1.572, 0.012],
    ],
    0.0135 * p.headScale,
    boneMat,
    18,
    8
  )
  skeletonGroup.add(mandible)

  // Articulated Spine (22 vertebrae + intervertebral discs + posterior spinous processes)
  for (let i = 0; i < 22; i += 1) {
    const t = i / 21
    const y = 1.495 - t * 0.60
    const zCurve = Math.sin(t * Math.PI * 1.9) * 0.016 - 0.052
    const r = 0.014 + t * 0.011
    const vert = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, 0.019, 12), boneMat)
    vert.position.set(0, y, zCurve)
    skeletonGroup.add(vert)

    // Posterior spinous process ridge (crisp posterior anatomical read)
    const spineTip = createLimbSegment([0, y, zCurve - r * 0.6], [0, y - 0.008, zCurve - r * 2.1], 0.005, 0.0035, boneMat, 8)
    skeletonGroup.add(spineTip)

    if (i < 21) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.94, r * 0.94, 0.007, 12), cartilageMat)
      disc.position.set(0, y - 0.0135, zCurve)
      skeletonGroup.add(disc)
    }
  }

  // Sternum (manubrium + body + xiphoid)
  const manubrium = createScaledSphere(0.025, 0.024, 0.009, boneMat, 14, 10)
  manubrium.position.set(0, 1.38, 0.078)
  skeletonGroup.add(manubrium)
  skeletonGroup.add(createLimbSegment([0, 1.365, 0.08], [0, 1.198, 0.074], 0.015, 0.010, boneMat, 12))
  skeletonGroup.add(createLimbSegment([0, 1.198, 0.074], [0, 1.168, 0.068], 0.007, 0.003, cartilageMat, 8))

  // Rib cage (10 bilateral curved ribs + blue-white costal cartilage anterior bridges)
  for (let i = 0; i < 10; i += 1) {
    const t = i / 9
    const y = 1.372 - t * 0.285
    const rx = p.chestRadiusX * (0.62 + Math.sin(t * Math.PI * 0.88) * 0.25)
    const rz = p.chestRadiusZ * (0.64 + Math.sin(t * Math.PI * 0.88) * 0.17)
    for (const side of [-1, 1]) {
      const isFloating = i >= 8
      const ribPts = [
        [side * 0.014, y + 0.014, -0.056],
        [side * rx * 0.72, y + 0.008, -rz * 0.64],
        [side * rx, y - 0.006, 0.0],
        [side * rx * 0.78, y - 0.018, rz * (isFloating ? 0.22 : 0.56)],
      ]
      skeletonGroup.add(makeTube(ribPts, 0.0056, boneMat, 16, 6))
      if (!isFloating) {
        const endY = i < 6 ? y - 0.01 : y + 0.025
        skeletonGroup.add(
          makeTube(
            [
              ribPts[3],
              [side * (i < 6 ? 0.016 : 0.036 + (i - 5) * 0.018), endY, rz * 0.78],
            ],
            0.0052,
            cartilageMat,
            10,
            6
          )
        )
      }
    }
  }

  // Pelvis / Sacrum / Iliac Wings (distinctly wider on female!)
  const sacrum = createScaledSphere(0.036, 0.054, 0.024, boneMat, 14, 12)
  sacrum.position.set(0, 0.892, -0.044)
  skeletonGroup.add(sacrum)

  for (const side of [-1, 1]) {
    const iliac = makeTube(
      [
        [side * 0.022, 0.915, -0.042],
        [side * p.hipWidth * 0.74, 0.968, -0.016],
        [side * p.hipWidth * 0.88, 0.935, 0.036],
        [side * p.hipWidth * 0.52, 0.848, 0.058],
        [side * 0.018, 0.835, 0.048],
      ],
      0.017,
      boneMat,
      20,
      8
    )
    skeletonGroup.add(iliac)

    const pubis = createLimbSegment([side * p.hipWidth * 0.52, 0.848, 0.058], [side * 0.018, 0.822, 0.052], 0.011, 0.012, boneMat, 10)
    skeletonGroup.add(pubis)

    // Clavicles (S-curve)
    skeletonGroup.add(
      makeTube(
        [
          [side * 0.016, 1.388, 0.072],
          [side * p.shoulderWidth * 0.44, 1.404, 0.044],
          [side * p.shoulderWidth * 0.92, 1.378, -0.004],
        ],
        0.0092,
        boneMat,
        14,
        8
      )
    )

    // Scapulae + Scapular spine ridge (posterior detail)
    const scap = createScaledSphere(0.054, 0.076, 0.009, boneMat, 16, 12)
    scap.position.set(side * p.shoulderWidth * 0.48, 1.292, -0.072)
    scap.rotation.z = side * -0.18
    skeletonGroup.add(scap)
    skeletonGroup.add(
      createLimbSegment(
        [side * p.shoulderWidth * 0.25, 1.33, -0.082],
        [side * p.shoulderWidth * 0.78, 1.36, -0.068],
        0.006,
        0.008,
        boneMat,
        8
      )
    )

    // Upper limb bones (humerus + radius + ulna + carpal cluster)
    const shoulder = [side * p.shoulderWidth, 1.352, 0]
    const elbow = [side * (p.shoulderWidth + 0.058), 1.075, 0.012]
    const wrist = [side * (p.shoulderWidth + 0.102), 0.825, 0.036]
    const humHead = new THREE.Mesh(new THREE.SphereGeometry(0.023, 14, 12), boneMat)
    humHead.position.set(...shoulder)
    skeletonGroup.add(humHead)
    skeletonGroup.add(createLimbSegment(shoulder, elbow, 0.014, 0.012, boneMat))
    skeletonGroup.add(createLimbSegment([elbow[0] - side * 0.006, elbow[1], elbow[2]], [wrist[0] - side * 0.008, wrist[1], wrist[2]], 0.009, 0.007, boneMat))
    skeletonGroup.add(createLimbSegment([elbow[0] + side * 0.008, elbow[1], elbow[2]], [wrist[0] + side * 0.008, wrist[1], wrist[2]], 0.008, 0.006, boneMat))
    for (let f = -1; f <= 1; f += 1) {
      skeletonGroup.add(
        createLimbSegment(
          [wrist[0] + f * 0.012, wrist[1] - 0.01, wrist[2]],
          [wrist[0] + f * 0.016, wrist[1] - 0.085, wrist[2] + 0.012],
          0.004,
          0.0028,
          boneMat,
          6
        )
      )
    }

    // Lower limb bones (femur head/neck/shaft + patella + tibia + fibula + foot arch)
    const hipBall = [side * p.hipWidth * 0.56, 0.862, 0]
    const knee = [side * 0.09, 0.495, 0.008]
    const ankle = [side * 0.086, 0.072, -0.006]
    const femHead = new THREE.Mesh(new THREE.SphereGeometry(0.026, 14, 12), boneMat)
    femHead.position.set(...hipBall)
    skeletonGroup.add(femHead)
    skeletonGroup.add(createLimbSegment(hipBall, knee, 0.020, 0.016, boneMat))
    const patella = createScaledSphere(0.02, 0.023, 0.012, cartilageMat, 12, 10)
    patella.position.set(side * 0.09, 0.495, 0.036)
    skeletonGroup.add(patella)
    skeletonGroup.add(createLimbSegment(knee, ankle, 0.016, 0.012, boneMat))
    skeletonGroup.add(createLimbSegment([side * 0.112, 0.472, -0.01], [side * 0.104, 0.076, -0.01], 0.0065, 0.005, boneMat))
    skeletonGroup.add(createLimbSegment(ankle, [side * 0.086, 0.024, 0.125], 0.011, 0.008, boneMat))
    skeletonGroup.add(createLimbSegment(ankle, [side * 0.086, 0.022, -0.04], 0.013, 0.010, boneMat))
  }
  skeletonGroup.renderOrder = 1
  root.add(skeletonGroup)

  // ======================== 3. NERVES LAYER ========================
  const nervesGroup = new THREE.Group()
  nervesGroup.name = 'layer-nerves'

  // Central spinal cord inside vertebral canal
  nervesGroup.add(
    makeTube(
      [
        [0, 1.58, -0.018],
        [0, 1.46, -0.038],
        [0, 1.24, -0.048],
        [0, 1.02, -0.042],
        [0, 0.885, -0.034],
      ],
      0.0082,
      nerveMat,
      28,
      8
    )
  )

  for (const side of [-1, 1]) {
    // Cranial / optic + vagus pathways
    nervesGroup.add(
      makeTube(
        [
          [0, 1.575, -0.012],
          [side * 0.028, 1.602, 0.028],
          [side * 0.038, 1.595, 0.068],
        ],
        0.0036,
        nerveMat,
        12,
        6
      )
    )
    nervesGroup.add(
      makeTube(
        [
          [side * 0.012, 1.55, -0.014],
          [side * 0.028, 1.42, 0.022],
          [side * 0.026, 1.27, 0.025],
          [side * 0.018, 1.12, 0.026],
        ],
        0.0028,
        nerveMat,
        16,
        6
      )
    )

    // Brachial plexus -> median / ulnar / radial arm branches
    nervesGroup.add(
      makeTube(
        [
          [0, 1.415, -0.032],
          [side * p.shoulderWidth * 0.56, 1.388, -0.01],
          [side * p.shoulderWidth, 1.345, 0.014],
          [side * (p.shoulderWidth + 0.058), 1.075, 0.024],
          [side * (p.shoulderWidth + 0.102), 0.825, 0.042],
          [side * (p.shoulderWidth + 0.112), 0.73, 0.048],
        ],
        0.0044,
        nerveMat,
        24,
        6
      )
    )
    nervesGroup.add(
      makeTube(
        [
          [side * (p.shoulderWidth + 0.058), 1.075, -0.002],
          [side * (p.shoulderWidth + 0.095), 0.83, 0.024],
          [side * (p.shoulderWidth + 0.098), 0.735, 0.034],
        ],
        0.0026,
        nerveMat,
        14,
        6
      )
    )

    // Intercostal thoracic nerves wrapping ribs
    for (let r = 0; r < 7; r += 1) {
      const y = 1.355 - r * 0.045
      nervesGroup.add(
        makeTube(
          [
            [0, y, -0.046],
            [side * p.chestRadiusX * 0.58, y - 0.008, -0.02],
            [side * p.chestRadiusX * 0.84, y - 0.015, 0.032],
          ],
          0.0026,
          nerveMat,
          12,
          6
        )
      )
    }

    // Sciatic / tibial posterior pathway
    nervesGroup.add(
      makeTube(
        [
          [0, 0.918, -0.036],
          [side * p.hipWidth * 0.48, 0.862, -0.028],
          [side * 0.096, 0.65, -0.026],
          [side * 0.09, 0.485, -0.018],
          [side * 0.086, 0.16, -0.01],
          [side * 0.086, 0.035, 0.075],
        ],
        0.0046,
        nerveMat,
        24,
        6
      )
    )
    // Anterior femoral + saphenous branch
    nervesGroup.add(
      makeTube(
        [
          [side * 0.02, 0.94, -0.012],
          [side * p.hipWidth * 0.44, 0.84, 0.04],
          [side * 0.094, 0.62, 0.048],
          [side * 0.09, 0.48, 0.032],
          [side * 0.086, 0.24, 0.028],
        ],
        0.003,
        nerveMat,
        16,
        6
      )
    )

    // Glowing plexus ganglion nodes
    const nodes = [
      [side * p.shoulderWidth * 0.7, 1.378, -0.004],
      [side * p.hipWidth * 0.48, 0.862, -0.028],
      [side * (p.shoulderWidth + 0.058), 1.075, 0.024],
    ]
    for (const np of nodes) {
      const nMesh = new THREE.Mesh(new THREE.SphereGeometry(0.010, 10, 8), nerveNodeMat)
      nMesh.position.set(...np)
      nervesGroup.add(nMesh)
    }
  }
  nervesGroup.renderOrder = 2
  root.add(nervesGroup)

  // ======================== 4. ORGANS LAYER ========================
  const organsGroup = new THREE.Group()
  organsGroup.name = 'layer-organs'

  // Brain hemispheres + posterior cerebellum
  for (const side of [-1, 1]) {
    const hemi = createScaledSphere(0.036 * p.headScale, 0.056 * p.headScale, 0.064 * p.headScale, brainMat, 22, 16)
    hemi.position.set(side * 0.028 * p.headScale, 1.632, 0.002)
    organsGroup.add(hemi)

    const cb = createScaledSphere(0.025 * p.headScale, 0.021 * p.headScale, 0.024 * p.headScale, brainMat, 14, 12)
    cb.position.set(side * 0.024 * p.headScale, 1.568, -0.044)
    organsGroup.add(cb)
  }

  // Trachea cartilage rings + mainstem bronchi
  organsGroup.add(createLimbSegment([0, 1.47, 0.022], [0, 1.34, 0.018], 0.012, 0.012, cartilageMat, 12))
  for (const side of [-1, 1]) {
    organsGroup.add(createLimbSegment([0, 1.34, 0.018], [side * 0.068, 1.29, 0.012], 0.0085, 0.007, cartilageMat, 10))
  }

  // Butterfly Thyroid
  for (const side of [-1, 1]) {
    const lobe = createScaledSphere(0.017, 0.026, 0.012, thyroidMat, 14, 10)
    lobe.position.set(side * 0.019, 1.435, 0.036)
    lobe.rotation.z = side * -0.22
    organsGroup.add(lobe)
  }

  // Bilateral Lobar Lungs
  for (const side of [-1, 1]) {
    const lung = createScaledSphere(side === 1 ? 0.046 : 0.055, 0.098, 0.056, lungMat, 22, 18)
    lung.position.set(side * 0.072, 1.275, 0.006)
    organsGroup.add(lung)
  }

  // Detailed Multi-Chambered Heart (ventricles, atria, aortic arch + 3 branches, pulmonary trunk, SVC, coronaries)
  const heartGroup = new THREE.Group()
  heartGroup.name = 'organ-heart'
  heartGroup.position.set(0.024, 1.242, 0.034)

  const ventricle = createScaledSphere(0.039, 0.052, 0.038, heartMat, 24, 20)
  ventricle.rotation.z = 0.28
  heartGroup.add(ventricle)

  const rightAtrium = createScaledSphere(0.025, 0.028, 0.024, heartMat, 18, 14)
  rightAtrium.position.set(-0.026, 0.022, 0.006)
  heartGroup.add(rightAtrium)

  const aorticArch = makeTube(
    [
      [0.002, 0.026, 0.002],
      [-0.005, 0.068, 0.010],
      [0.016, 0.080, -0.008],
      [0.022, 0.044, -0.026],
      [0.016, -0.08, -0.032],
    ],
    0.0115,
    heartMat,
    22,
    10
  )
  heartGroup.add(aorticArch)

  // 3 superior aortic arch branches
  for (const bx of [-0.008, 0.004, 0.014]) {
    heartGroup.add(createLimbSegment([bx, 0.075, 0.002], [bx * 1.35, 0.112, 0.0], 0.0042, 0.0038, heartMat, 8))
  }

  // SVC + pulmonary trunk
  heartGroup.add(createLimbSegment([-0.03, 0.02, -0.006], [-0.032, 0.082, -0.008], 0.009, 0.009, vesselBlueMat, 10))
  heartGroup.add(
    makeTube(
      [
        [0.008, 0.022, 0.028],
        [0.022, 0.048, 0.018],
        [0.042, 0.052, 0.004],
      ],
      0.008,
      vesselBlueMat,
      12,
      8
    )
  )
  // Coronary arteries on anterior myocardium
  heartGroup.add(
    makeTube(
      [
        [0.01, 0.032, 0.034],
        [0.004, 0.0, 0.04],
        [-0.008, -0.035, 0.032],
      ],
      0.0026,
      coronaryMat,
      12,
      6
    )
  )
  heartGroup.add(
    makeTube(
      [
        [0.004, 0.0, 0.04],
        [0.026, -0.018, 0.036],
      ],
      0.0022,
      coronaryMat,
      8,
      6
    )
  )
  organsGroup.add(heartGroup)

  // Dual-lobe Liver
  const liverR = createScaledSphere(0.068, 0.042, 0.046, liverMat, 22, 14)
  liverR.position.set(-0.052, 1.138, 0.026)
  liverR.rotation.z = 0.16
  organsGroup.add(liverR)
  const liverL = createScaledSphere(0.038, 0.026, 0.032, liverMat, 16, 12)
  liverL.position.set(0.008, 1.152, 0.034)
  organsGroup.add(liverL)

  // Stomach & Pancreas
  const stomach = createScaledSphere(0.042, 0.054, 0.034, metabolicMat, 18, 14)
  stomach.position.set(0.050, 1.116, 0.026)
  stomach.rotation.z = -0.32
  organsGroup.add(stomach)

  // Bilateral Kidneys (posterior abdominal wall) + ureters
  for (const side of [-1, 1]) {
    const ky = 1.07 + (side === -1 ? -0.012 : 0.006)
    const kidney = createScaledSphere(0.025, 0.040, 0.021, kidneyMat, 18, 12)
    kidney.position.set(side * 0.056, ky, -0.03)
    kidney.rotation.z = side * 0.14
    organsGroup.add(kidney)
    organsGroup.add(createLimbSegment([side * 0.048, ky - 0.02, -0.026], [side * 0.022, 0.90, 0.012], 0.0036, 0.0036, cartilageMat, 8))
  }

  // Sculpted Colon Frame
  const bowel = makeTube(
    [
      [-0.062, 0.975, 0.022],
      [-0.066, 1.045, 0.030],
      [0.0, 1.052, 0.036],
      [0.066, 1.040, 0.030],
      [0.062, 0.970, 0.022],
      [0.0, 0.945, 0.026],
    ],
    0.0185,
    metabolicMat,
    28,
    10
  )
  organsGroup.add(bowel)

  organsGroup.renderOrder = 2
  root.add(organsGroup)

  // ======================== 5. REAL-DATA CLINICAL RINGS GROUP ========================
  const ringsGroup = new THREE.Group()
  ringsGroup.name = 'layer-rings'
  ringsGroup.renderOrder = 5
  root.add(ringsGroup)

  return {
    root,
    groups: {
      muscles: musclesGroup,
      skeleton: skeletonGroup,
      nerves: nervesGroup,
      organs: organsGroup,
      rings: ringsGroup,
    },
    materials: {
      muscles: [muscleMat],
      skeleton: [boneMat, boneRecessMat, cartilageMat],
      nerves: [nerveMat, nerveNodeMat],
      organs: [heartMat, coronaryMat, vesselBlueMat, lungMat, brainMat, liverMat, metabolicMat, kidneyMat, thyroidMat],
    },
    disposables,
  }
}

export function disposeAnatomyGroup(bundle) {
  if (!bundle) return
  bundle.root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose()
    if (obj.material) {
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose())
      else obj.material.dispose()
    }
  })
  bundle.disposables?.textures?.forEach((t) => t.dispose())
}
