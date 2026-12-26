import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import {
  CARDIAC_CYCLE_SECONDS,
  computeHeartScale,
  evaluateLubDubWave,
} from '../../lib/heartPulse'
import { buildHeroHeart, disposeHeroHeart } from './buildHeroHeart'

function detectSoftwareWebGL() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    if (!gl) return true
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER
    const gpu = String(gl.getParameter(param) || '')
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu)
  } catch {
    return true
  }
}

/**
 * Pure-code live translucent glass & crimson-cobalt 3D anatomical heart (Three.js / WebGL).
 * ZERO image files, ZERO <img> tags, seamless transparent canvas over the Butter-Cream editorial hero.
 * - Rest state: calm gentle float + slow 3D rotation (NOT beating).
 * - Hover state: smooth systolic "lub-dub" pulse + internal crimson/cobalt vessel illumination + pointer tilt.
 * - Reduced motion: renders a crisp static anterior 3/4 frame.
 */
export function HeroHeartAccent({
  reducedMotion = false,
  onHoverChange,
  onPointerParallax,
}) {
  const wrapRef = useRef(null)
  const mountRef = useRef(null)
  const [hovered, setHovered] = useState(false)

  const interactionRef = useRef({
    hovered: false,
    pointerX: 0,
    pointerY: 0,
    reducedMotion,
    onHoverChange,
    onPointerParallax,
  })
  interactionRef.current.hovered = hovered
  interactionRef.current.reducedMotion = reducedMotion
  interactionRef.current.onHoverChange = onHoverChange
  interactionRef.current.onPointerParallax = onPointerParallax

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return undefined

    const isSoftwareGl = detectSoftwareWebGL()
    const width = Math.max(220, mount.clientWidth || 420)
    const height = Math.max(280, mount.clientHeight || 500)

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    })
    renderer.setClearColor(0x000000, 0)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.12
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(width, height)
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.setAttribute(
      'aria-label',
      'Interactive translucent glass and crimson 3D anatomical human heart sculpture with visible internal coronary vessels, aortic arch, pulmonary trunk, and vena cava'
    )
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()

    // Studio HDR-like environment for luminous borosilicate crystal glass reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer)
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.035).texture
    scene.environment = envTex
    if ('environmentIntensity' in scene) {
      scene.environmentIntensity = 1.25
    }
    pmremGenerator.dispose()

    // Crisp multi-point studio lighting tuned for translucent glass & crimson-cobalt refraction
    const hemi = new THREE.HemisphereLight(0xf8fbff, 0x3b4d9c, 0.95)
    scene.add(hemi)

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.35)
    keyLight.position.set(3.4, 3.8, 4.4)
    scene.add(keyLight)

    const fillLight = new THREE.DirectionalLight(0xdbeafe, 1.15)
    fillLight.position.set(-3.6, 1.8, 2.8)
    scene.add(fillLight)

    const coolRim = new THREE.DirectionalLight(0x60a5fa, 1.85)
    coolRim.position.set(-2.4, 2.6, -3.4)
    scene.add(coolRim)

    const rubyRim = new THREE.DirectionalLight(0xffe4e6, 1.35)
    rubyRim.position.set(2.8, 1.4, -2.6)
    scene.add(rubyRim)

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 20)
    camera.position.set(0, 0.28, 5.15)
    camera.lookAt(0, 0.22, 0)

    const heart = buildHeroHeart()
    scene.add(heart.root)

    let frameId = 0
    let disposed = false
    let hoverBlend = 0
    let pulseClock = 0
    let smoothYawOffset = 0
    let smoothPitchOffset = 0
    let lastTime = performance.now()
    const baseRotX = 0.08
    const baseRotY = -0.22
    const baseRotZ = -0.05
    const startTime = lastTime

    const applyGlow = (pulseGlow) => {
      if (heart.glowShaders) {
        for (const shader of heart.glowShaders) {
          if (shader.uniforms?.uPulseGlow) {
            shader.uniforms.uPulseGlow.value = pulseGlow
          }
        }
      }
      if (heart.glowEmissives) {
        for (const item of heart.glowEmissives) {
          item.mat.emissiveIntensity = item.base + item.boost * pulseGlow
        }
      }
    }

    const renderFrame = (now) => {
      if (disposed) return
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
      lastTime = now
      const elapsed = (now - startTime) / 1000

      const {
        hovered: isHovered,
        pointerX,
        pointerY,
        reducedMotion: isReduced,
      } = interactionRef.current

      if (isReduced) {
        heart.root.position.set(0, 0.05, 0)
        heart.root.rotation.set(baseRotX, baseRotY, baseRotZ)
        heart.chambersGroup.scale.set(1, 1, 1)
        heart.atriaGroup.scale.set(1, 1, 1)
        heart.vesselsGroup.scale.set(1, 1, 1)
        applyGlow(0)
        renderer.render(scene, camera)
        return
      }

      // Smooth damped transition into/out of hover beat
      const targetBlend = isHovered ? 1 : 0
      hoverBlend = THREE.MathUtils.damp(hoverBlend, targetBlend, isHovered ? 8.5 : 5.5, dt)

      // Calm gentle float + slow 3D rotation at rest
      const floatY = Math.sin(elapsed * 0.85) * 0.095 + 0.05
      const slowYaw = Math.sin(elapsed * 0.34) * 0.40
      const slowPitch = Math.sin(elapsed * 0.27 + 0.8) * 0.055

      smoothYawOffset = THREE.MathUtils.damp(smoothYawOffset, isHovered ? pointerX * 0.42 : 0, 5.5, dt)
      smoothPitchOffset = THREE.MathUtils.damp(smoothPitchOffset, isHovered ? -pointerY * 0.22 : 0, 5.5, dt)

      heart.root.position.set(0, floatY, 0)
      heart.root.rotation.set(
        baseRotX + slowPitch + smoothPitchOffset,
        baseRotY + slowYaw + smoothYawOffset,
        baseRotZ + Math.sin(elapsed * 0.48) * 0.025
      )

      // Strictly NO beat at rest; systolic lub-dub pulse + vessel illumination only on hover
      if (hoverBlend > 0.004) {
        pulseClock = (pulseClock + dt) % CARDIAC_CYCLE_SECONDS
        const wave = evaluateLubDubWave(pulseClock, CARDIAC_CYCLE_SECONDS)
        const s = computeHeartScale(wave, hoverBlend)
        heart.chambersGroup.scale.set(s.sx, s.sy, s.sz)
        const atriaS = 1 + s.atriaAmp * 0.032
        heart.atriaGroup.scale.set(atriaS, atriaS, atriaS)
        const vesselS = 1 + wave * hoverBlend * 0.018
        heart.vesselsGroup.scale.set(vesselS, 1, vesselS)

        // Internal crimson/cobalt vessels softly illuminate with each lub-dub beat
        const pulseGlow = THREE.MathUtils.lerp(hoverBlend * 0.26, 1.0, wave * hoverBlend)
        applyGlow(pulseGlow)
      } else {
        pulseClock = 0
        heart.chambersGroup.scale.set(1, 1, 1)
        heart.atriaGroup.scale.set(1, 1, 1)
        heart.vesselsGroup.scale.set(1, 1, 1)
        applyGlow(0)
      }

      renderer.render(scene, camera)

      if (isSoftwareGl) {
        frameId = window.setTimeout(() => {
          if (!disposed) frameId = window.requestAnimationFrame(renderFrame)
        }, 55)
      } else {
        frameId = window.requestAnimationFrame(renderFrame)
      }
    }

    // Immediate initial frame
    renderFrame(performance.now())

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(180, Math.floor(entry.contentRect.width))
        const h = Math.max(220, Math.floor(entry.contentRect.height))
        camera.aspect = w / h
        camera.fov = w / h < 0.72 ? 38 : 34
        camera.updateProjectionMatrix()
        renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2))
        renderer.setSize(w, h)
        if (interactionRef.current.reducedMotion) {
          renderer.render(scene, camera)
        }
      }
    })
    resizeObserver.observe(mount)

    return () => {
      disposed = true
      window.cancelAnimationFrame(frameId)
      window.clearTimeout(frameId)
      resizeObserver.disconnect()
      disposeHeroHeart(heart)
      envTex.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement)
      }
    }
  }, [reducedMotion])

  const handlePointerEnter = () => {
    setHovered(true)
    interactionRef.current.onHoverChange?.(true)
  }

  const handlePointerMove = (e) => {
    if (!wrapRef.current) return
    const rect = wrapRef.current.getBoundingClientRect()
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1
    interactionRef.current.pointerX = nx
    interactionRef.current.pointerY = ny
    interactionRef.current.onPointerParallax?.(nx, ny)
  }

  const handlePointerLeave = () => {
    setHovered(false)
    interactionRef.current.pointerX = 0
    interactionRef.current.pointerY = 0
    interactionRef.current.onHoverChange?.(false)
  }

  return (
    <div
      ref={wrapRef}
      data-testid="hero-heart-accent"
      data-heart-engine="three-webgl"
      data-heart-mode={hovered && !reducedMotion ? 'pulse' : 'rest'}
      data-cursor={reducedMotion ? 'Inspect' : 'Lub-Dub'}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="relative mx-auto flex items-center justify-center w-full max-w-[290px] sm:max-w-[390px] lg:max-w-[460px] aspect-[4/5] select-none bg-transparent"
    >
      {/* Subtle precision optical ring & axis hairlines */}
      <svg
        aria-hidden="true"
        viewBox="0 0 360 450"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-40"
      >
        <circle
          cx="180"
          cy="225"
          r="142"
          fill="none"
          stroke="#1525A8"
          strokeOpacity="0.18"
          strokeWidth="1"
          strokeDasharray="3 7"
        />
        <circle
          cx="180"
          cy="225"
          r="116"
          fill="none"
          stroke="#E11D48"
          strokeOpacity="0.10"
          strokeWidth="0.75"
        />
        <line x1="180" y1="44" x2="180" y2="406" stroke="#1525A8" strokeOpacity="0.08" strokeWidth="1" />
        <line x1="26" y1="225" x2="334" y2="225" stroke="#1525A8" strokeOpacity="0.08" strokeWidth="1" />
      </svg>

      {/* Luminous crimson-cobalt ambient bloom behind the crystal glass heart (feathers seamlessly to 0%) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -inset-16 transition-opacity duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
          hovered ? 'opacity-100' : 'opacity-75'
        }`}
        style={{
          background:
            'radial-gradient(ellipse 52% 48% at 50% 48%, rgba(225,29,72,0.13) 0%, rgba(29,78,216,0.10) 40%, rgba(246,242,223,0) 72%)',
        }}
      />

      {/* Live 100% pure-code WebGL transparent canvas (ZERO <img>, NO rectangular box) */}
      <div
        ref={mountRef}
        className="relative z-10 w-full h-full bg-transparent"
      />

      {/* Meaningful caption describing the interactive cardiac model */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-1 inset-x-0 flex items-center justify-center gap-2.5 text-[10px] font-mono uppercase tracking-[0.14em] text-[#4B5172]"
      >
        <span>Interactive Cardiac Preview</span>
        <span className="h-px w-5 bg-[#1525A8]/30" />
        <span>
          {hovered && !reducedMotion
            ? 'Lub-Dub Pulse Active'
            : 'Hover for Pulse'}
        </span>
      </div>
    </div>
  )
}
