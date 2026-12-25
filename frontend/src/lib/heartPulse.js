/**
 * Pure cardiac motion math for the landing hero 3D heart.
 * - At rest (hoverBlend = 0): strictly zero beating (scale = 1).
 * - On hover (hoverBlend -> 1): gentle realistic systolic "lub-dub" pulse.
 */

export const CARDIAC_CYCLE_SECONDS = 0.88 // ~68 BPM realistic resting rhythm

function gaussian(x, center, width) {
  const d = (x - center) / width
  return Math.exp(-(d * d))
}

/**
 * Evaluates a normalized physiological ventricular "lub-dub" impulse in [0..1]
 * across a single cardiac cycle.
 * - S1 ("lub"): stronger ventricular systole peak near phase ~0.16
 * - S2 ("dub"): softer secondary rebound peak near phase ~0.34
 * - Diastole: calm resting interval (0.48..1.0)
 */
export function evaluateLubDubWave(elapsedSeconds = 0, cycleSeconds = CARDIAC_CYCLE_SECONDS) {
  if (!Number.isFinite(elapsedSeconds) || cycleSeconds <= 0) return 0
  const phase = ((elapsedSeconds % cycleSeconds) + cycleSeconds) % cycleSeconds / cycleSeconds
  const lub = gaussian(phase, 0.16, 0.055)
  const dub = 0.56 * gaussian(phase, 0.34, 0.048)
  return Math.max(0, Math.min(1, lub + dub))
}

/**
 * Computes subtle non-distorting chamber scale vector for the current pulse amplitude.
 */
export function computeHeartScale(pulseWave = 0, hoverBlend = 0) {
  const blend = Math.max(0, Math.min(1, hoverBlend))
  const amp = pulseWave * blend
  return {
    sx: 1 + amp * 0.058,
    sy: 1 + amp * 0.044,
    sz: 1 + amp * 0.064,
    atriaAmp: Math.max(0, Math.min(1, pulseWave * 0.65)) * blend,
  }
}
