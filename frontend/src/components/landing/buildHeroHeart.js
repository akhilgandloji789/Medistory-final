import * as THREE from 'three'

/**
 * Evaluates a lush, anatomically proportioned human heart shell inspired by
 * museum borosilicate crystal-glass & HeartBloom v2 anatomical sculptures.
 * - Full, rounded upper atrial shoulders flowing into a plump conical ventricular body
 * - Smoothly ROUNDED left-ventricular apex (never a sharp pointy cone!)
 * - Softly integrated conus arteriosus, right atrium, left auricle & interventricular groove
 */
function sampleHeartBody(dir) {
  const x = dir.x
  const y = dir.y
  const z = dir.z

  const tY = THREE.MathUtils.clamp((y + 1) * 0.5, 0, 1) // 0 = apex, 1 = base

  // Tall, sculptural anatomical proportions (closer to a tilted ovoid than a wide Valentine shape)
  const shoulderEnvelope = 0.62 + 0.36 * Math.sin(Math.min(1, tY * 1.12) * Math.PI * 0.54)
  const apexRound = Math.pow(Math.sin(tY * Math.PI), 0.34)
  const widthProfile = shoulderEnvelope * (0.48 + 0.54 * apexRound)
  const depthProfile = shoulderEnvelope * (0.50 + 0.52 * apexRound)

  let nx = x * 0.72 * widthProfile
  let ny = y * 1.07
  let nz = z * 0.68 * depthProfile

  // Flatten posterior wall gently (anatomical diaphragmatic/posterior aspect)
  if (z < 0) nz *= 0.86

  // Classic oblique anatomical axis tilting the rounded apex toward viewer's right (+X) and slightly forward
  const apexSwing = Math.pow(1 - tY, 1.50)
  nx += apexSwing * 0.24
  nz += apexSwing * 0.14

  // Fullness of thick-walled Left Ventricle (+X)
  if (x > 0) {
    nx += Math.pow(x, 1.45) * 0.08 * Math.sin(tY * Math.PI)
  }

  // Smoothly rounded Right Atrium shoulder (-X, upper-middle)
  const raD = Math.hypot((x + 0.68) / 0.52, (y - 0.34) / 0.46, z / 0.66)
  const raBulge = Math.exp(-(raD * raD) * 1.55)
  nx -= raBulge * 0.14
  ny += raBulge * 0.08
  nz += raBulge * 0.05

  // Smooth Conus Arteriosus / Infundibulum rising toward the pulmonary trunk
  const conusD = Math.hypot((x + 0.05) / 0.40, (y - 0.68) / 0.36, (z - 0.40) / 0.48)
  const conusBulge = Math.exp(-(conusD * conusD) * 1.65)
  ny += conusBulge * 0.09
  nz += conusBulge * 0.10

  // Subtle Left Auricle wrapping around base
  const laD = Math.hypot((x - 0.52) / 0.34, (y - 0.54) / 0.28, (z - 0.14) / 0.42)
  const laBulge = Math.exp(-(laD * laD) * 1.8)
  nx += laBulge * 0.08
  nz += laBulge * 0.06

  // Crisp vessel-emergence saddle notch at top base between RA and pulmonary/aortic roots
  if (tY > 0.78) {
    const notchX = Math.abs(x + 0.26)
    const notch = Math.exp(-(notchX * notchX) / 0.04) * Math.min(1, (tY - 0.78) * 4.2)
    ny -= notch * 0.14
  }

  // Gentle anterior interventricular sulcus
  const antGrooveX = -0.14 + (1 - tY) * 0.34
  if (z > 0.08 && tY > 0.10 && tY < 0.86) {
    const dG = Math.abs(x - antGrooveX)
    const mask = Math.min(1, (z - 0.08) * 2.2) * Math.sin(tY * Math.PI)
    nz -= Math.exp(-(dG * dG) / 0.016) * mask * 0.045
  }

  // Gentle posterior interventricular sulcus
  const postGrooveX = -0.06 + (1 - tY) * 0.18
  if (z < -0.14 && tY > 0.10 && tY < 0.86) {
    const dB = Math.abs(x - postGrooveX)
    const mask = Math.min(1, (-z - 0.14) * 2.0) * Math.sin(tY * Math.PI)
    nz += Math.exp(-(dB * dB) / 0.018) * mask * 0.036
  }

  return new THREE.Vector3(nx, ny, nz)
}

function projectSurface(sx, sy, sz, offset = -0.024) {
  const dir = new THREE.Vector3(sx, sy, sz).normalize()
  const pt = sampleHeartBody(dir)
  return pt.addScaledVector(pt.clone().normalize(), offset)
}

/**
 * Custom GLSL borosilicate crystal Fresnel + deep jewel crimson-cobalt refraction shader.
 * Tuned specifically for LIGHT editorial backdrops (#F6F2DF Butter-Cream):
 * - Real refractive glass displays rich darker edge absorption (deep ruby / sapphire-indigo)
 *   paired with crisp translucent centers and razor-sharp pure-white studio softbox reflections.
 * - `uPulseGlow` softly illuminates internal crimson/cobalt glow during hover lub-dub pulse.
 */
function createGlassFresnelMaterial({
  tintTop = 0xc8163a,
  tintBottom = 0x123296,
  rimTop = 0x6b0b22,
  rimBottom = 0x0b1a59,
  coreAlpha = 0.14,
  rimAlpha = 0.92,
  specStrength = 1.0,
  isInnerCore = false,
} = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: isInnerCore,
    side: THREE.FrontSide,
    uniforms: {
      uTintTop: { value: new THREE.Color(tintTop) },
      uTintBottom: { value: new THREE.Color(tintBottom) },
      uRimTop: { value: new THREE.Color(rimTop) },
      uRimBottom: { value: new THREE.Color(rimBottom) },
      uCoreAlpha: { value: coreAlpha },
      uRimAlpha: { value: rimAlpha },
      uSpecStrength: { value: specStrength },
      uIsInner: { value: isInnerCore ? 1.0 : 0.0 },
      uPulseGlow: { value: 0 },
      uKeyDir: { value: new THREE.Vector3(0.55, 0.70, 0.64).normalize() },
      uFillDir: { value: new THREE.Vector3(-0.74, 0.34, 0.42).normalize() },
      uBackRimDir: { value: new THREE.Vector3(0.15, -0.58, 0.72).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying float vHeight;
      varying vec3 vLocalPos;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        vHeight = clamp((position.y + 1.0) / 2.05, 0.0, 1.0);
        vLocalPos = position;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTintTop;
      uniform vec3 uTintBottom;
      uniform vec3 uRimTop;
      uniform vec3 uRimBottom;
      uniform float uCoreAlpha;
      uniform float uRimAlpha;
      uniform float uSpecStrength;
      uniform float uIsInner;
      uniform float uPulseGlow;
      uniform vec3 uKeyDir;
      uniform vec3 uFillDir;
      uniform vec3 uBackRimDir;

      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying float vHeight;
      varying vec3 vLocalPos;

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);

        // Rich jewel gradient: deep crimson upper chambers -> royal sapphire-cobalt lower ventricles
        float diagGrad = clamp(vHeight * 0.92 - vLocalPos.x * 0.34 + 0.10, 0.0, 1.0);
        float mixMask = smoothstep(0.16, 0.84, diagGrad);
        vec3 bodyColor = mix(uTintBottom, uTintTop, mixMask);
        vec3 edgeColor = mix(uRimBottom, uRimTop, mixMask);

        // Studio lighting model with soft volumetric curvature
        float keyDiff = max(dot(N, uKeyDir), 0.0);
        float fillDiff = max(dot(N, uFillDir), 0.0);
        float lambert = 0.36 + 0.56 * keyDiff + 0.22 * fillDiff;

        // Borosilicate glass Fresnel bands (dark refractive thickness rim + bright inner highlight ring)
        float fresnel = pow(1.0 - ndotv, 2.05);
        float sharpRim = pow(1.0 - ndotv, 4.4);
        float innerCaustic = smoothstep(0.18, 0.44, ndotv) * smoothstep(0.68, 0.38, ndotv);

        // Crisp pure-white studio softbox reflections
        vec3 H1 = normalize(uKeyDir + V);
        float specSharp = pow(max(dot(N, H1), 0.0), 110.0) * 1.35 * uSpecStrength;
        float specRibbon = pow(max(dot(N, H1), 0.0), 22.0) * 0.28 * uSpecStrength;

        vec3 H2 = normalize(uFillDir + V);
        float specFill = pow(max(dot(N, H2), 0.0), 56.0) * 0.68 * uSpecStrength;

        // Subtle cool icy rim catchlight along lower-right contour
        vec3 H3 = normalize(uBackRimDir + V);
        float bottomSheen = pow(max(dot(N, H3), 0.0), 32.0) * 0.24 * uSpecStrength;

        vec3 finalCol;
        float alpha;

        if (uIsInner > 0.5) {
          // Sculpted internal crimson-cobalt myocardial chamber core (rich depth + subsurface glow)
          vec3 coreShade = mix(bodyColor * (0.48 + 0.72 * lambert), edgeColor * 0.75, fresnel * 0.62);
          coreShade += mix(vec3(1.0, 0.32, 0.42), vec3(0.28, 0.62, 1.0), 1.0 - mixMask) * (innerCaustic * 0.24 + uPulseGlow * 0.42);
          coreShade += vec3(1.0, 0.96, 0.98) * (specRibbon * 0.48);
          finalCol = coreShade;
          alpha = clamp(uCoreAlpha + fresnel * 0.28 + uPulseGlow * 0.08, 0.0, 0.88);
        } else {
          // Outer crystal borosilicate glass shell (thick refractive edge + luminous translucent shimmer + crisp speculars)
          vec3 glassCol = mix(bodyColor * 0.96, edgeColor * 0.86, fresnel * 0.58 + sharpRim * 0.34);
          // Luminous frosted cyan-rose Fresnel edge shimmer inside the glass thickness
          vec3 iceShimmer = mix(vec3(0.76, 0.89, 1.0), vec3(1.0, 0.82, 0.86), mixMask);
          glassCol = mix(glassCol, iceShimmer, innerCaustic * 0.42);
          glassCol += vec3(1.0, 0.995, 1.0) * (specSharp + specFill + bottomSheen + specRibbon * 0.46);
          glassCol += bodyColor * uPulseGlow * 0.32;
          finalCol = glassCol;
          alpha = clamp(
            uCoreAlpha + fresnel * uRimAlpha * 0.46 + sharpRim * 0.28 + specSharp * 0.85 + specFill * 0.52 + uPulseGlow * 0.08,
            0.0,
            0.94
          );
        }

        gl_FragColor = vec4(finalCol, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}

/**
 * Builds a hollow borosilicate glass great vessel with beveled glass exit rim & deep inner fluid core.
 */
function createGlassVessel(points, rStart, rEnd, outerMat, coreMat, tubularSegs = 32, radialSegs = 22, openEnd = true) {
  const group = new THREE.Group()
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])))

  const buildTaperedTube = (radiusMul, mat, radSegs) => {
    const geo = new THREE.TubeGeometry(curve, tubularSegs, 1, radSegs, false)
    const pos = geo.attributes.position
    const stride = radSegs + 1
    const center = new THREE.Vector3()
    const vert = new THREE.Vector3()
    for (let i = 0; i <= tubularSegs; i += 1) {
      const t = i / tubularSegs
      curve.getPointAt(t, center)
      const flare = openEnd && t > 0.88 ? 1 + (t - 0.88) * 0.48 : 1
      const r = THREE.MathUtils.lerp(rStart, rEnd, t) * radiusMul * flare
      for (let j = 0; j < stride; j += 1) {
        const idx = i * stride + j
        vert.fromBufferAttribute(pos, idx)
        vert.sub(center).multiplyScalar(r).add(center)
        pos.setXYZ(idx, vert.x, vert.y, vert.z)
      }
    }
    geo.computeVertexNormals()
    return new THREE.Mesh(geo, mat)
  }

  if (coreMat) {
    const core = buildTaperedTube(0.68, coreMat, Math.max(14, radialSegs - 4))
    core.renderOrder = 2
    group.add(core)
  }

  const shell = buildTaperedTube(1.0, outerMat, radialSegs)
  shell.renderOrder = 4
  group.add(shell)

  if (openEnd) {
    const endPt = curve.getPointAt(1)
    const tangent = curve.getTangentAt(1).normalize()
    const endR = rEnd * 1.05
    const rim = new THREE.Mesh(new THREE.TorusGeometry(endR * 0.90, endR * 0.13, 12, radialSegs), outerMat)
    rim.position.copy(endPt)
    rim.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tangent)
    rim.renderOrder = 5
    group.add(rim)
  }

  return group
}

/**
 * Builds a delicate sinuous internal branching vessel nestled just inside the crystal shell.
 */
function createInternalBranch(samples, rStart, rEnd, mat, offsetDefault = -0.022) {
  const pts = samples.map(([sx, sy, sz, off]) => projectSurface(sx, sy, sz, off ?? offsetDefault))
  const curve = new THREE.CatmullRomCurve3(pts)
  const tubularSegs = Math.max(20, pts.length * 9)
  const radialSegs = 8
  const geo = new THREE.TubeGeometry(curve, tubularSegs, 1, radialSegs, false)
  const pos = geo.attributes.position
  const stride = radialSegs + 1
  const center = new THREE.Vector3()
  const vert = new THREE.Vector3()
  for (let i = 0; i <= tubularSegs; i += 1) {
    const t = i / tubularSegs
    curve.getPointAt(t, center)
    const r = THREE.MathUtils.lerp(rStart, rEnd, t)
    for (let j = 0; j < stride; j += 1) {
      const idx = i * stride + j
      vert.fromBufferAttribute(pos, idx)
      vert.sub(center).multiplyScalar(r).add(center)
      pos.setXYZ(idx, vert.x, vert.y, vert.z)
    }
  }
  geo.computeVertexNormals()
  return new THREE.Mesh(geo, mat)
}

/**
 * Assembles the museum-grade pure-code TRANSLUCENT GLASS & CRIMSON-COBALT 3D anatomical heart.
 * Inspired by HeartBloom v2 + borosilicate crystal-glass anatomical references (ZERO images!).
 */
export function buildHeroHeart() {
  const root = new THREE.Group()
  const chambersGroup = new THREE.Group()
  const atriaGroup = new THREE.Group()
  const vesselsGroup = new THREE.Group()

  // ---------------- MATERIALS ----------------
  // 1. Continuous sculpted inner crimson-to-cobalt myocardial core (NO floating balloon spheres!)
  const innerCoreMat = createGlassFresnelMaterial({
    tintTop: 0xc2143a,
    tintBottom: 0x13389e,
    rimTop: 0x690a22,
    rimBottom: 0x091a59,
    coreAlpha: 0.62,
    rimAlpha: 0.85,
    specStrength: 0.55,
    isInnerCore: true,
  })

  // 2. Outer borosilicate crystal-glass physical clearcoat pass
  const outerGlassPhysicalMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.08,
    metalness: 0.04,
    ior: 1.45,
    thickness: 1.4,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 1.0,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    envMapIntensity: 2.0,
  })

  // 3. Outer borosilicate crystal Fresnel contour shader (deep jewel rim + bright white softbox speculars)
  const outerFresnelMat = createGlassFresnelMaterial({
    tintTop: 0xe11d48,
    tintBottom: 0x1525a8,
    rimTop: 0x7c0e2a,
    rimBottom: 0x0d1b64,
    coreAlpha: 0.08,
    rimAlpha: 0.94,
    specStrength: 1.15,
    isInnerCore: false,
  })

  // 4. Great vessel glass shells & rich inner fluid columns
  const aortaGlassMat = createGlassFresnelMaterial({
    tintTop: 0xdc1e44,
    tintBottom: 0x8f1232,
    rimTop: 0x61091f,
    rimBottom: 0x450618,
    coreAlpha: 0.18,
    rimAlpha: 0.92,
    specStrength: 1.05,
  })
  const aortaCoreMat = new THREE.MeshStandardMaterial({
    color: 0x9f1239,
    emissive: new THREE.Color(0x6e0c28),
    emissiveIntensity: 0.38,
    roughness: 0.36,
    metalness: 0.06,
    transparent: true,
    opacity: 0.78,
  })

  const pulmonaryGlassMat = createGlassFresnelMaterial({
    tintTop: 0x9d174d,
    tintBottom: 0x1e3a8a,
    rimTop: 0x4c0528,
    rimBottom: 0x0f1f5c,
    coreAlpha: 0.16,
    rimAlpha: 0.90,
    specStrength: 0.98,
  })
  const pulmonaryCoreMat = new THREE.MeshStandardMaterial({
    color: 0x3730a3,
    emissive: new THREE.Color(0x1e1b6e),
    emissiveIntensity: 0.35,
    roughness: 0.38,
    transparent: true,
    opacity: 0.72,
  })

  const venaGlassMat = createGlassFresnelMaterial({
    tintTop: 0x1d4ed8,
    tintBottom: 0x102875,
    rimTop: 0x0a1c5c,
    rimBottom: 0x071240,
    coreAlpha: 0.18,
    rimAlpha: 0.92,
    specStrength: 1.05,
  })
  const venaCoreMat = new THREE.MeshStandardMaterial({
    color: 0x173282,
    emissive: new THREE.Color(0x0f2573),
    emissiveIntensity: 0.42,
    roughness: 0.34,
    transparent: true,
    opacity: 0.80,
  })

  // 5. Fine sinuous internal coronary vessels (deep ruby arteries + sapphire-cobalt veins inside the glass!)
  const internalArteryMat = new THREE.MeshStandardMaterial({
    color: 0xdc1e44,
    emissive: new THREE.Color(0x9f1239),
    emissiveIntensity: 0.48,
    roughness: 0.30,
    metalness: 0.08,
  })

  const internalVeinMat = new THREE.MeshStandardMaterial({
    color: 0x3b82f6,
    emissive: new THREE.Color(0x1e3a8a),
    emissiveIntensity: 0.46,
    roughness: 0.28,
    metalness: 0.10,
  })

  // ---------------- 1. SCULPTED HEART CHAMBERS ----------------
  const buildDeformedHeartGeo = (scaleMul, wSegs, hSegs) => {
    const geo = new THREE.SphereGeometry(1, wSegs, hSegs)
    const pos = geo.attributes.position
    const tmp = new THREE.Vector3()
    for (let i = 0; i < pos.count; i += 1) {
      tmp.fromBufferAttribute(pos, i).normalize()
      const p = sampleHeartBody(tmp).multiplyScalar(scaleMul)
      pos.setXYZ(i, p.x, p.y, p.z)
    }
    geo.computeVertexNormals()
    return geo
  }

  // Single unified inner crimson-cobalt chamber volume nestled snugly inside thick borosilicate wall
  const innerChamber = new THREE.Mesh(buildDeformedHeartGeo(0.955, 64, 48), innerCoreMat)
  innerChamber.position.set(0, -0.14, 0)
  innerChamber.renderOrder = 1
  chambersGroup.add(innerChamber)

  // Subtle internal coronary arterial & venous arborization hugging just inside the glass wall
  const vesselTreeGroup = new THREE.Group()
  vesselTreeGroup.position.set(0, -0.14, 0)
  vesselTreeGroup.renderOrder = 2

  // LAD (Anterior Interventricular Artery) — sinuous natural descent
  vesselTreeGroup.add(
    createInternalBranch(
      [
        [-0.08, 0.66, 0.86, -0.022],
        [-0.01, 0.44, 0.95, -0.022],
        [0.02, 0.18, 0.98, -0.022],
        [0.14, -0.10, 0.97, -0.022],
        [0.18, -0.38, 0.90, -0.021],
        [0.28, -0.66, 0.74, -0.020],
        [0.34, -0.82, 0.56, -0.018],
      ],
      0.014,
      0.0032,
      internalArteryMat
    )
  )

  // Great Cardiac Vein curving alongside LAD
  vesselTreeGroup.add(
    createInternalBranch(
      [
        [0.02, 0.64, 0.87, -0.022],
        [0.09, 0.40, 0.95, -0.022],
        [0.12, 0.14, 0.98, -0.022],
        [0.22, -0.14, 0.96, -0.022],
        [0.27, -0.44, 0.88, -0.021],
        [0.34, -0.68, 0.70, -0.019],
      ],
      0.012,
      0.003,
      internalVeinMat
    )
  )

  const branches = [
    // LV diagonal arteries with delicate organic forks
    { mat: internalArteryMat, r0: 0.0095, r1: 0.0024, pts: [[0.01, 0.36, 0.96], [0.22, 0.28, 0.94], [0.46, 0.12, 0.86], [0.68, -0.08, 0.66]] },
    { mat: internalArteryMat, r0: 0.006, r1: 0.0018, pts: [[0.22, 0.28, 0.94], [0.36, 0.44, 0.84], [0.56, 0.40, 0.70]] },
    { mat: internalArteryMat, r0: 0.0055, r1: 0.0016, pts: [[0.44, 0.14, 0.86], [0.52, -0.06, 0.80], [0.60, -0.24, 0.66]] },
    { mat: internalArteryMat, r0: 0.0085, r1: 0.0022, pts: [[0.08, 0.04, 0.98], [0.32, -0.06, 0.93], [0.56, -0.26, 0.74], [0.68, -0.42, 0.56]] },
    { mat: internalArteryMat, r0: 0.0055, r1: 0.0016, pts: [[0.32, -0.06, 0.93], [0.40, -0.24, 0.86], [0.46, -0.44, 0.72]] },
    { mat: internalArteryMat, r0: 0.007, r1: 0.002, pts: [[0.18, -0.28, 0.94], [0.38, -0.44, 0.82], [0.56, -0.58, 0.58]] },

    // LV delicate icy-cobalt venous arborization
    { mat: internalVeinMat, r0: 0.008, r1: 0.0022, pts: [[0.10, 0.30, 0.96], [0.34, 0.16, 0.93], [0.58, -0.02, 0.78], [0.74, -0.20, 0.56]] },
    { mat: internalVeinMat, r0: 0.005, r1: 0.0016, pts: [[0.34, 0.16, 0.93], [0.44, 0.28, 0.86], [0.60, 0.22, 0.70]] },
    { mat: internalVeinMat, r0: 0.0075, r1: 0.002, pts: [[0.18, -0.02, 0.97], [0.40, -0.16, 0.89], [0.60, -0.36, 0.68]] },
    { mat: internalVeinMat, r0: 0.005, r1: 0.0015, pts: [[0.24, -0.34, 0.92], [0.42, -0.52, 0.76], [0.52, -0.68, 0.52]] },

    // RV organic sweeping arterial & venous tree
    { mat: internalArteryMat, r0: 0.010, r1: 0.0026, pts: [[-0.22, 0.52, 0.78], [-0.48, 0.34, 0.72], [-0.70, 0.08, 0.50], [-0.56, -0.24, 0.60], [-0.26, -0.46, 0.80]] },
    { mat: internalArteryMat, r0: 0.0058, r1: 0.0018, pts: [[-0.48, 0.34, 0.72], [-0.32, 0.10, 0.88], [-0.16, -0.16, 0.94]] },
    { mat: internalVeinMat, r0: 0.0085, r1: 0.0022, pts: [[-0.40, 0.44, 0.76], [-0.26, 0.14, 0.90], [-0.12, -0.18, 0.94], [0.02, -0.46, 0.86]] },
    { mat: internalVeinMat, r0: 0.0055, r1: 0.0016, pts: [[-0.26, 0.14, 0.90], [-0.46, -0.04, 0.84], [-0.58, -0.24, 0.68]] },
    { mat: internalVeinMat, r0: 0.005, r1: 0.0016, pts: [[-0.48, 0.32, 0.70], [-0.62, 0.12, 0.62], [-0.68, -0.08, 0.48]] },

    // Posterior branches (graceful on slow 3D yaw sway)
    { mat: internalArteryMat, r0: 0.010, r1: 0.0025, pts: [[0.02, 0.40, -0.84], [0.10, 0.04, -0.96], [0.22, -0.34, -0.86]] },
    { mat: internalVeinMat, r0: 0.009, r1: 0.0024, pts: [[0.10, 0.42, -0.82], [0.18, 0.06, -0.94], [0.28, -0.32, -0.84]] },
    { mat: internalVeinMat, r0: 0.0058, r1: 0.0018, pts: [[0.18, 0.06, -0.94], [0.44, -0.06, -0.82], [0.62, -0.24, -0.60]] },
  ]
  for (const b of branches) {
    vesselTreeGroup.add(createInternalBranch(b.pts, b.r0, b.r1, b.mat))
  }
  chambersGroup.add(vesselTreeGroup)

  // Left Atrium glass dome nestled seamlessly behind the pulmonary trunk
  const laGlass = new THREE.Mesh(new THREE.SphereGeometry(0.28, 32, 24), outerFresnelMat)
  laGlass.scale.set(1.16, 0.88, 0.80)
  laGlass.position.set(0.26, 0.42, -0.30)
  laGlass.renderOrder = 3
  atriaGroup.add(laGlass)
  chambersGroup.add(atriaGroup)

  // Outer Borosilicate Crystal-Glass Shell (dual-pass clearcoat + dark refractive Fresnel contour!)
  const outerGeo = buildDeformedHeartGeo(1.0, 72, 56)
  const outerGlassMesh = new THREE.Mesh(outerGeo, outerGlassPhysicalMat)
  outerGlassMesh.position.set(0, -0.14, 0)
  outerGlassMesh.renderOrder = 4
  chambersGroup.add(outerGlassMesh)

  const outerRimMesh = new THREE.Mesh(outerGeo, outerFresnelMat)
  outerRimMesh.position.set(0, -0.14, 0)
  outerRimMesh.renderOrder = 5
  chambersGroup.add(outerRimMesh)

  // ---------------- 2. CRYSTAL-GLASS GREAT VESSELS ----------------
  // Arching Aorta + 3 Superior Arch Branches (tighter, regal museum proportion)
  vesselsGroup.add(
    createGlassVessel(
      [
        [-0.04, 0.34, 0.02],
        [-0.12, 0.76, 0.04],
        [0.04, 1.06, -0.04],
        [0.24, 1.00, -0.22],
        [0.32, 0.60, -0.40],
        [0.26, -0.06, -0.48],
        [0.18, -0.58, -0.44],
      ],
      0.19,
      0.15,
      aortaGlassMat,
      aortaCoreMat,
      44,
      24,
      true
    )
  )
  vesselsGroup.add(
    createGlassVessel([[-0.06, 0.96, 0.01], [-0.11, 1.22, -0.01], [-0.14, 1.38, -0.03]], 0.076, 0.062, aortaGlassMat, aortaCoreMat, 16, 18, true)
  )
  vesselsGroup.add(
    createGlassVessel([[0.07, 1.02, -0.07], [0.07, 1.26, -0.09], [0.07, 1.44, -0.11]], 0.060, 0.048, aortaGlassMat, aortaCoreMat, 16, 18, true)
  )
  vesselsGroup.add(
    createGlassVessel([[0.19, 0.98, -0.18], [0.24, 1.22, -0.20], [0.27, 1.38, -0.22]], 0.062, 0.050, aortaGlassMat, aortaCoreMat, 16, 18, true)
  )

  // Pulmonary Trunk bifurcating cleanly
  vesselsGroup.add(
    createGlassVessel([[-0.08, 0.50, 0.28], [0.02, 0.74, 0.20], [0.20, 0.80, 0.06]], 0.155, 0.136, pulmonaryGlassMat, pulmonaryCoreMat, 20, 22, false)
  )
  vesselsGroup.add(
    createGlassVessel([[0.16, 0.79, 0.07], [0.42, 0.76, -0.02], [0.64, 0.72, -0.09]], 0.110, 0.088, pulmonaryGlassMat, pulmonaryCoreMat, 16, 18, true)
  )
  vesselsGroup.add(
    createGlassVessel([[0.14, 0.78, 0.04], [-0.20, 0.74, -0.14], [-0.52, 0.70, -0.20]], 0.104, 0.084, pulmonaryGlassMat, pulmonaryCoreMat, 18, 18, true)
  )

  // Superior & Inferior Vena Cava (sapphire-cobalt glass tucked naturally along RA shoulder)
  vesselsGroup.add(
    createGlassVessel([[-0.34, 0.42, -0.06], [-0.34, 0.86, -0.06], [-0.32, 1.24, -0.08]], 0.132, 0.118, venaGlassMat, venaCoreMat, 20, 22, true)
  )
  vesselsGroup.add(
    createGlassVessel([[-0.32, 0.04, -0.18], [-0.31, -0.32, -0.22], [-0.30, -0.58, -0.24]], 0.122, 0.106, venaGlassMat, venaCoreMat, 16, 18, true)
  )

  // 4 Pulmonary Veins (compact posterior exit)
  const pvs = [
    [[0.40, 0.44, -0.30], [0.64, 0.48, -0.34]],
    [[0.38, 0.30, -0.34], [0.62, 0.28, -0.38]],
    [[0.12, 0.44, -0.34], [-0.16, 0.46, -0.38]],
    [[0.12, 0.30, -0.36], [-0.16, 0.28, -0.40]],
  ]
  for (const pts of pvs) {
    vesselsGroup.add(createGlassVessel(pts, 0.066, 0.056, pulmonaryGlassMat, pulmonaryCoreMat, 10, 14, true))
  }

  root.add(chambersGroup)
  root.add(vesselsGroup)
  root.rotation.set(0.08, -0.22, -0.05)

  return {
    root,
    chambersGroup,
    atriaGroup,
    vesselsGroup,
    glowShaders: [innerCoreMat, outerFresnelMat, aortaGlassMat, pulmonaryGlassMat, venaGlassMat],
    glowEmissives: [
      { mat: internalArteryMat, base: 0.56, boost: 1.05 },
      { mat: internalVeinMat, base: 0.52, boost: 0.95 },
      { mat: aortaCoreMat, base: 0.38, boost: 0.55 },
      { mat: pulmonaryCoreMat, base: 0.35, boost: 0.52 },
      { mat: venaCoreMat, base: 0.42, boost: 0.56 },
    ],
  }
}

export function disposeHeroHeart(bundle) {
  if (!bundle) return
  const seenGeo = new Set()
  const seenMat = new Set()
  bundle.root.traverse((obj) => {
    if (obj.geometry && !seenGeo.has(obj.geometry)) {
      seenGeo.add(obj.geometry)
      obj.geometry.dispose()
    }
    if (obj.material) {
      const list = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of list) {
        if (!seenMat.has(m)) {
          seenMat.add(m)
          m.dispose()
        }
      }
    }
  })
}
