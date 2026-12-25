import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { RotateCcw } from 'lucide-react'
import {
  ANATOMY_SUBSTRUCTURES,
  computeLayerVisibility,
  resolveCameraPreset,
} from '../../lib/anatomyModel3D'
import { buildAnatomyFigureGroup, disposeAnatomyGroup } from './buildAnatomyScene'

// Module-scope reusable math helpers (zero GC inside animation loop)
const _vec3 = new THREE.Vector3()
const _targetPos = new THREE.Vector3()
const _pointer = new THREE.Vector2()

const RING_COLORS = {
  documented: 0xb91c1c,
  medication: 0xd97706,
  lab: 0x1525a8,
}

const REGION_ANCHORS = {
  heart: [0.026, 1.242, 0.068],
  neuro: [0, 1.6, 0.095],
  endocrine: [0, 1.432, 0.065],
  metabolic: [0.015, 1.12, 0.098],
  renal: [-0.056, 1.07, -0.072],
  skeletal: [0, 0.905, 0.095],
}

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

export function Anatomy3DCanvas({
  gender = 'neutral',
  activeLayer = 'all',
  regionContexts = {},
  selectedRegionId = 'heart',
  onSelectRegion = null,
  onHoverSubstructure = null,
}) {
  const mountRef = useRef(null)
  const [preset, setPreset] = useState('anterior')
  const [hoveredInfo, setHoveredInfo] = useState(null)

  const stateRef = useRef({
    activeLayer,
    regionContexts,
    selectedRegionId,
    onSelectRegion,
    onHoverSubstructure,
  })
  stateRef.current = {
    activeLayer,
    regionContexts,
    selectedRegionId,
    onSelectRegion,
    onHoverSubstructure,
  }

  const sceneApiRef = useRef(null)

  // Build WebGLRenderer, studio lighting, environment, and OrbitControls once
  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return undefined

    const isSoftwareGl = detectSoftwareWebGL()
    const width = Math.max(240, mount.clientWidth || 360)
    const height = Math.max(320, mount.clientHeight || 480)

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    })
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.08
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(width, height)
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.touchAction = 'none'
    renderer.domElement.setAttribute('aria-label', 'Interactive 360-degree 3D Human Anatomy canvas')
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0xeae2c8)
    scene.fog = new THREE.FogExp2(0xeae2c8, 0.07)

    // Studio environment reflection
    const pmremGenerator = new THREE.PMREMGenerator(renderer)
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex
    pmremGenerator.dispose()

    // Balanced 3-point sculptural lighting rig (warm key, cool fill, ultramarine rim)
    const hemi = new THREE.HemisphereLight(0xf6f8ff, 0xdfd3ad, 0.88)
    scene.add(hemi)

    const keyLight = new THREE.DirectionalLight(0xfff4df, 1.75)
    keyLight.position.set(2.5, 3.4, 3.1)
    scene.add(keyLight)

    const fillLight = new THREE.DirectionalLight(0xd5e0ff, 0.66)
    fillLight.position.set(-2.8, 1.9, 1.6)
    scene.add(fillLight)

    const rimLight = new THREE.DirectionalLight(0x1525a8, 0.92)
    rimLight.position.set(-1.5, 2.3, -3.0)
    scene.add(rimLight)

    const aspect = width / height
    const camera = new THREE.PerspectiveCamera(aspect < 0.85 ? 36 : 32, aspect, 0.1, 25)
    const initPreset = resolveCameraPreset('anterior')
    const target = new THREE.Vector3(0, 0.80, 0)
    camera.position.set(
      Math.sin(initPreset.yaw) * initPreset.distance,
      target.y + Math.sin(initPreset.pitch) * initPreset.distance,
      Math.cos(initPreset.yaw) * initPreset.distance
    )

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.copy(target)
    controls.enableDamping = !isSoftwareGl
    controls.dampingFactor = 0.07
    controls.enablePan = false
    controls.enableRotate = true
    controls.enableZoom = true
    controls.minDistance = 1.35
    controls.maxDistance = 5.4
    // Full 360-degree yaw & near-full pitch orbit
    controls.minAzimuthAngle = -Infinity
    controls.maxAzimuthAngle = Infinity
    controls.minPolarAngle = 0.08
    controls.maxPolarAngle = Math.PI - 0.08
    controls.update()

    // Invisible lightweight proxy meshes for fast substructure hover/click raycasting
    const proxyGroup = new THREE.Group()
    const proxyMeshes = []
    const proxyMat = new THREE.MeshBasicMaterial({ visible: false })
    for (const sub of ANATOMY_SUBSTRUCTURES) {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(sub.radius, 8, 8), proxyMat)
      mesh.position.set(...sub.pos)
      mesh.layers.set(1)
      mesh.userData = { sub }
      proxyGroup.add(mesh)
      proxyMeshes.push(mesh)
    }
    scene.add(proxyGroup)

    const raycaster = new THREE.Raycaster()
    raycaster.layers.set(1)

    let currentBundle = null
    let frameId = 0
    let disposed = false
    let renderBusy = false
    let renderDirty = false
    let activePresetTransition = null
    let layerTransitionActive = false
    let lastTime = performance.now()

    const currentOpacities = computeLayerVisibility(stateRef.current.activeLayer)
    const targetOpacities = { ...currentOpacities }

    const applyOpacityValues = () => {
      if (!currentBundle) return
      for (const [layerKey, mats] of Object.entries(currentBundle.materials)) {
        const op = currentOpacities[layerKey] ?? 1
        mats.forEach((m) => {
          m.opacity = op
          m.visible = op > 0.02
          m.depthWrite = op > 0.85 && layerKey !== 'muscles'
        })
      }
      if (currentBundle.groups.rings) {
        currentBundle.groups.rings.visible = (currentOpacities.rings ?? 1) > 0.05
        currentBundle.groups.rings.traverse((obj) => {
          if (obj.material) {
            const baseOp = obj.userData.baseOpacity ?? 0.9
            obj.material.opacity = baseOp * (currentOpacities.rings ?? 1)
          }
        })
      }
    }

    const rebuildRings = () => {
      if (!currentBundle) return
      const ringsGroup = currentBundle.groups.rings
      while (ringsGroup.children.length > 0) {
        const child = ringsGroup.children.pop()
        child.traverse((node) => {
          node.geometry?.dispose()
          node.material?.dispose()
        })
      }
      const ctxMap = stateRef.current.regionContexts || {}
      for (const [regionId, pos] of Object.entries(REGION_ANCHORS)) {
        const ctx = ctxMap[regionId]
        // STRICT REAL DATA ONLY: never render an organ ring unless real facts exist for this region
        if (!ctx || !ctx.total || ctx.status === 'none') continue
        const color = RING_COLORS[ctx.status] || 0x1525a8
        const isSelected = regionId === stateRef.current.selectedRegionId

        const marker = new THREE.Group()
        marker.position.set(...pos)
        marker.userData = { regionId }

        const outerR = isSelected ? 0.056 : 0.042
        const tubeR = isSelected ? 0.0028 : 0.0021

        // Hairline precision torus ring
        const ringGeo = new THREE.TorusGeometry(outerR, tubeR, 10, 48)
        const ringMat = new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: isSelected ? 0.92 : 0.72,
          depthTest: false,
        })
        const ring = new THREE.Mesh(ringGeo, ringMat)
        ring.userData = { baseOpacity: isSelected ? 0.92 : 0.72 }
        ring.renderOrder = 6
        marker.add(ring)

        // Subtle translucent radial aura disc
        const haloGeo = new THREE.CircleGeometry(outerR * 0.96, 36)
        const haloMat = new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: isSelected ? 0.14 : 0.08,
          depthWrite: false,
          depthTest: false,
          side: THREE.DoubleSide,
        })
        const halo = new THREE.Mesh(haloGeo, haloMat)
        halo.userData = { baseOpacity: isSelected ? 0.14 : 0.08 }
        halo.renderOrder = 5
        marker.add(halo)

        // Selected crosshair tick marks (4 cardinal ticks)
        if (isSelected) {
          const tickGeo = new THREE.PlaneGeometry(0.014, 0.0022)
          const tickMat = new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.9,
            depthTest: false,
            side: THREE.DoubleSide,
          })
          tickMat.userData = {}
          for (let i = 0; i < 4; i += 1) {
            const angle = (i * Math.PI) / 2
            const tick = new THREE.Mesh(tickGeo, tickMat.clone())
            tick.position.set(Math.cos(angle) * (outerR + 0.008), Math.sin(angle) * (outerR + 0.008), 0)
            tick.rotation.z = angle
            tick.userData = { baseOpacity: 0.9 }
            tick.renderOrder = 6
            marker.add(tick)
          }
          tickMat.dispose()
        }

        // Tiny glowing center anchor dot
        const dotGeo = new THREE.CircleGeometry(isSelected ? 0.0065 : 0.0045, 16)
        const dotMat = new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: isSelected ? 0.95 : 0.8,
          depthTest: false,
          side: THREE.DoubleSide,
        })
        const dot = new THREE.Mesh(dotGeo, dotMat)
        dot.userData = { baseOpacity: isSelected ? 0.95 : 0.8 }
        dot.renderOrder = 7
        marker.add(dot)

        ringsGroup.add(marker)
      }
      applyOpacityValues()
    }

    const rebuildFigure = (nextGender) => {
      if (currentBundle) {
        scene.remove(currentBundle.root)
        disposeAnatomyGroup(currentBundle)
        currentBundle = null
      }
      currentBundle = buildAnatomyFigureGroup(nextGender, renderer)
      scene.add(currentBundle.root)
      rebuildRings()
      applyOpacityValues()
      if (!isSoftwareGl) {
        renderer.compile(scene, camera)
      }
    }

    function afterDraw(cb) {
      try {
        const gl = renderer.getContext()
        const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
        if (!sync) {
          frameId = window.setTimeout(cb, 40)
          return
        }
        gl.flush()
        const poll = () => {
          if (disposed) {
            gl.deleteSync(sync)
            return
          }
          const status = gl.getSyncParameter(sync, gl.SYNC_STATUS)
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 6)
          } else {
            gl.deleteSync(sync)
            frameId = window.setTimeout(cb, 50)
          }
        }
        frameId = window.setTimeout(poll, 6)
      } catch {
        frameId = window.setTimeout(cb, 40)
      }
    }

    const orientRingsToCamera = () => {
      if (!currentBundle) return
      currentBundle.groups.rings.children.forEach((child) => {
        child.quaternion.copy(camera.quaternion)
      })
    }

    function requestRender() {
      if (disposed) return
      if (renderBusy) {
        renderDirty = true
        return
      }
      renderBusy = true
      frameId = window.requestAnimationFrame(() => {
        if (disposed) return
        renderDirty = false
        const now = performance.now()
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
        lastTime = now

        let keepAnimating = false

        // Smooth damped camera preset transition
        if (activePresetTransition) {
          const { yaw, pitch, distance } = activePresetTransition
          _targetPos.set(
            Math.sin(yaw) * Math.cos(pitch) * distance,
            target.y + Math.sin(pitch) * distance,
            Math.cos(yaw) * Math.cos(pitch) * distance
          )
          if (isSoftwareGl) {
            camera.position.copy(_targetPos)
            activePresetTransition = null
          } else {
            camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, 7.5, dt)
            camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, 7.5, dt)
            camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetPos.z, 7.5, dt)
            if (camera.position.distanceTo(_targetPos) < 0.015) {
              camera.position.copy(_targetPos)
              activePresetTransition = null
            } else {
              keepAnimating = true
            }
          }
          controls.target.copy(target)
        }

        // Smooth layer opacity fade
        if (layerTransitionActive) {
          let maxDiff = 0
          for (const key of Object.keys(targetOpacities)) {
            const next = isSoftwareGl
              ? targetOpacities[key]
              : THREE.MathUtils.damp(currentOpacities[key], targetOpacities[key], 9.0, dt)
            maxDiff = Math.max(maxDiff, Math.abs(next - targetOpacities[key]))
            currentOpacities[key] = next
          }
          applyOpacityValues()
          if (maxDiff < 0.008) {
            Object.assign(currentOpacities, targetOpacities)
            applyOpacityValues()
            layerTransitionActive = false
          } else {
            keepAnimating = true
          }
        }

        const didUpdate = controls.update()
        if (didUpdate && !isSoftwareGl) {
          // Orbit damping continues until velocity settles
        }
        orientRingsToCamera()
        renderer.render(scene, camera)

        const done = () => {
          renderBusy = false
          if (renderDirty || keepAnimating) {
            requestRender()
          }
        }
        if (isSoftwareGl) afterDraw(done)
        else done()
      })
    }

    const onControlStart = () => {
      activePresetTransition = null
    }
    const onControlChange = () => {
      requestRender()
    }
    controls.addEventListener('start', onControlStart)
    controls.addEventListener('change', onControlChange)

    // Throttled pointermove hover raycasting
    let lastRaycastMs = 0
    const onPointerMove = (e) => {
      const now = performance.now()
      if (now - lastRaycastMs < 48) return
      lastRaycastMs = now

      const rect = renderer.domElement.getBoundingClientRect()
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(_pointer, camera)

      const activeLayerNow = stateRef.current.activeLayer
      const targets =
        activeLayerNow === 'all'
          ? proxyMeshes
          : proxyMeshes.filter((m) => m.userData.sub.layer === activeLayerNow || m.userData.sub.layer === 'organs')

      const hits = raycaster.intersectObjects(targets, false)
      if (hits.length > 0) {
        const sub = hits[0].object.userData.sub
        const projected = _vec3.set(...sub.pos).project(camera)
        const px = ((projected.x + 1) / 2) * rect.width
        const py = ((-projected.y + 1) / 2) * rect.height
        setHoveredInfo({ sub, x: Math.max(12, Math.min(rect.width - 12, px)), y: Math.max(18, py) })
        stateRef.current.onHoverSubstructure?.(sub)
      } else {
        setHoveredInfo((prev) => (prev ? null : prev))
        stateRef.current.onHoverSubstructure?.(null)
      }
    }

    let downPos = null
    const onPointerDown = (e) => {
      downPos = { x: e.clientX, y: e.clientY }
    }
    const onPointerUp = (e) => {
      if (!downPos) return
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y)
      downPos = null
      if (dist > 6) return // ignore drag-orbit gestures
      const rect = renderer.domElement.getBoundingClientRect()
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(_pointer, camera)
      const hits = raycaster.intersectObjects(proxyMeshes, false)
      if (hits.length > 0) {
        const sub = hits[0].object.userData.sub
        stateRef.current.onSelectRegion?.(sub.regionId, sub)
      }
    }
    const onPointerLeave = () => {
      setHoveredInfo(null)
      stateRef.current.onHoverSubstructure?.(null)
    }

    renderer.domElement.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointerup', onPointerUp)
    renderer.domElement.addEventListener('pointerleave', onPointerLeave)

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(200, Math.floor(entry.contentRect.width))
        const h = Math.max(260, Math.floor(entry.contentRect.height))
        camera.aspect = w / h
        camera.fov = w / h < 0.85 ? 36 : 32
        camera.updateProjectionMatrix()
        renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2))
        renderer.setSize(w, h)
        requestRender()
      }
    })
    resizeObserver.observe(mount)

    sceneApiRef.current = {
      setGender: (g) => {
        rebuildFigure(g)
        requestRender()
      },
      setLayer: (nextLayer) => {
        Object.assign(targetOpacities, computeLayerVisibility(nextLayer))
        layerTransitionActive = true
        requestRender()
      },
      updateRings: () => {
        rebuildRings()
        requestRender()
      },
      applyPreset: (presetId) => {
        const p = resolveCameraPreset(presetId)
        activePresetTransition = { yaw: p.yaw, pitch: p.pitch, distance: p.distance }
        requestRender()
      },
    }

    // Initial build
    rebuildFigure(gender)
    requestRender()

    return () => {
      disposed = true
      window.cancelAnimationFrame(frameId)
      window.clearTimeout(frameId)
      resizeObserver.disconnect()
      controls.removeEventListener('start', onControlStart)
      controls.removeEventListener('change', onControlChange)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave)
      controls.dispose()
      proxyMeshes.forEach((m) => m.geometry.dispose())
      proxyMat.dispose()
      if (currentBundle) disposeAnatomyGroup(currentBundle)
      envTex.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement)
      }
      sceneApiRef.current = null
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Reactive updates without tearing down WebGL context
  useEffect(() => {
    sceneApiRef.current?.setGender(gender)
  }, [gender])

  useEffect(() => {
    sceneApiRef.current?.setLayer(activeLayer)
  }, [activeLayer])

  useEffect(() => {
    sceneApiRef.current?.updateRings()
  }, [regionContexts, selectedRegionId])

  const triggerPreset = (presetId) => {
    setPreset(presetId === 'reset' ? 'anterior' : presetId)
    sceneApiRef.current?.applyPreset(presetId)
  }

  return (
    <div
      data-testid="anatomy-3d-stage"
      data-cursor="Drag 3D"
      className="relative mx-auto w-full min-w-0 max-w-full h-[440px] sm:h-[520px] rounded-2xl border border-[#D4CCA8] bg-[#EAE2C8] shadow-[0_18px_44px_rgba(17,22,58,0.12),inset_0_1px_0_rgba(255,255,255,0.65)] overflow-hidden"
    >
      {/* Isolated WebGL mount (zero sibling React HUD inside) */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Crisp solid hover detail card (no backdrop-filter over WebGL) */}
      {hoveredInfo && (
        <div
          className="pointer-events-none absolute z-20 max-w-[210px] rounded-xl border border-[#CFC7AB] bg-[#FFFDF5]/95 px-3 py-2 shadow-[0_10px_24px_rgba(17,22,58,0.16)]"
          style={{
            left: `${hoveredInfo.x}px`,
            top: `${Math.max(14, hoveredInfo.y - 12)}px`,
            transform: 'translate(-50%, -100%)',
          }}
        >
          <p className="text-[11px] font-bold text-[#1525A8] leading-tight">
            {hoveredInfo.sub.label}
          </p>
          <p className="text-[10px] text-[#535775] leading-snug mt-0.5">
            {hoveredInfo.sub.detail}
          </p>
        </div>
      )}

      {/* Subtle top-left drag/zoom guidance */}
      <div className="pointer-events-none absolute top-2.5 left-2.5 rounded-lg border border-[#DCD5B9] bg-[#FFFDF5]/90 px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] font-mono font-semibold text-[#535775]">
        <span className="sm:hidden">Drag 360° · Zoom</span>
        <span className="hidden sm:inline">Drag 360° · Scroll to zoom</span>
      </div>

      {/* Unified bottom control dock (Anterior / Posterior / Lateral / Reset) */}
      <div
        role="group"
        aria-label="3D anatomy camera views"
        className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-0.5 sm:gap-1 rounded-xl border border-[#D4CCB0] bg-[#FFFDF5]/95 p-1 shadow-[0_8px_22px_rgba(17,22,58,0.12)] max-w-[calc(100%-16px)]"
      >
        {[
          { id: 'anterior', label: 'Anterior' },
          { id: 'posterior', label: 'Posterior' },
          { id: 'lateral', label: 'Lateral' },
        ].map((item) => {
          const active = preset === item.id
          return (
            <button
              key={item.id}
              type="button"
              data-cursor="Rotate"
              aria-pressed={active}
              onClick={() => triggerPreset(item.id)}
              className={`rounded-lg px-2 sm:px-3 py-1.5 min-h-[32px] text-[10.5px] sm:text-[11px] font-semibold whitespace-nowrap transition-[background-color,color] duration-200 ${
                active
                  ? 'bg-[#1525A8] text-[#F6F2DF]'
                  : 'text-[#11163A] hover:bg-[#EFEAD5] hover:text-[#1525A8]'
              }`}
            >
              {item.label}
            </button>
          )
        })}
        <button
          type="button"
          data-cursor="Reset"
          onClick={() => triggerPreset('reset')}
          aria-label="Reset 3D view"
          className="inline-flex items-center gap-1 rounded-lg px-2 sm:px-2.5 py-1.5 min-h-[32px] text-[10.5px] sm:text-[11px] font-semibold text-[#535775] hover:bg-[#EFEAD5] hover:text-[#1525A8] whitespace-nowrap"
        >
          <RotateCcw className="h-3 w-3 shrink-0" />
          Reset
        </button>
      </div>
    </div>
  )
}
