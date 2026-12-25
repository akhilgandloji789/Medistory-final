/**
 * Pure orbital arc math for the landing page feature card choreography.
 * Cards travel strictly along a smooth circular/elliptical arc from
 * LEFT (negative angle) -> CENTER APEX (angle = 0) -> RIGHT (positive angle).
 */

export const ORBIT_MAX_ANGLE_RAD = 1.18 // ~67.6 degrees each side of apex

export function clampUnit(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

/**
 * Compute GPU-only transform state for card `index` out of `total`
 * given normalized scroll progress `0..1`.
 *
 * - At card center (`offset === 0`): x=0, y=0, rotateZ=0, rotateY=0, scale=1, opacity=1.
 * - Entering from left (`offset < 0`): x < 0, y > 0 (curved down), gently tilted inward.
 * - Sweeping off right (`offset > 0`): x > 0, y > 0 (curved down), gently tilted outward.
 */
export function computeOrbitalCardPose({
  index,
  total,
  progress,
  radiusX = 520,
  radiusY = 230,
  spacing = 0.62,
}) {
  const p = clampUnit(progress)
  const safeTotal = Math.max(1, total)

  // Focal card position glides continuously from 0 to (safeTotal - 1)
  const focalIndex = p * Math.max(0, safeTotal - 1)
  // Negative offset = entering from LEFT; positive offset = exiting to RIGHT
  // Subtracting focalIndex moves card from RIGHT -> LEFT as scroll grows;
  // Using (focalIndex - index) moves cards from LEFT -> APEX -> RIGHT as user scrolls down!
  const offset = focalIndex - index

  const angle = Math.max(
    -ORBIT_MAX_ANGLE_RAD,
    Math.min(ORBIT_MAX_ANGLE_RAD, offset * spacing)
  )

  const absOffset = Math.abs(offset)
  const cosA = Math.cos(angle)
  const sinA = Math.sin(angle)

  const x = sinA * radiusX
  const y = (1 - cosA) * radiusY
  const rotateZ = (angle * 180) / Math.PI * 0.2
  const rotateY = -sinA * 18
  const scale = 0.8 + 0.2 * Math.pow(Math.max(0, cosA), 1.35)

  // Smooth opacity curve: 1.0 crisp at apex, graceful fade toward outer orbit edges
  let opacity = 1
  if (absOffset > 0.25) {
    const fadeT = Math.min(1, (absOffset - 0.25) / 1.0)
    opacity = Math.max(0, 1 - fadeT * fadeT)
  }

  const zIndex = Math.round((1 - Math.min(1, absOffset / Math.max(1, safeTotal))) * 30)

  return {
    offset,
    angle,
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    rotateZ: Number(rotateZ.toFixed(2)),
    rotateY: Number(rotateY.toFixed(2)),
    scale: Number(scale.toFixed(4)),
    opacity: Number(opacity.toFixed(3)),
    zIndex,
    isApex: absOffset < 0.45,
  }
}

export function getOrbitalApexIndex(progress, total) {
  const safeTotal = Math.max(1, total)
  const p = clampUnit(progress)
  return Math.min(safeTotal - 1, Math.max(0, Math.round(p * (safeTotal - 1))))
}
