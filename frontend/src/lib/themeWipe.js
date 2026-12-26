export const THEME_STORAGE_KEY = 'medistory_theme'

export function normalizeTheme(value) {
  return value === 'night' ? 'night' : 'light'
}

export function computeInkWipeRadius(x, y, width, height) {
  const safeW = Number.isFinite(width) && width > 0 ? width : 0
  const safeH = Number.isFinite(height) && height > 0 ? height : 0
  const safeX = Number.isFinite(x) ? Math.min(Math.max(x, 0), safeW) : safeW / 2
  const safeY = Number.isFinite(y) ? Math.min(Math.max(y, 0), safeH) : safeH / 2
  const maxDx = Math.max(safeX, safeW - safeX)
  const maxDy = Math.max(safeY, safeH - safeY)
  return Math.ceil(Math.hypot(maxDx, maxDy))
}

export function clampSplitPercent(value, min = 15, max = 85) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 58
  return Math.round(Math.min(max, Math.max(min, n)))
}

export function stepSplitPercent(current, key, { step = 5, largeStep = 12, shift = false, min = 15, max = 85 } = {}) {
  const delta = shift ? largeStep : step
  if (key === 'ArrowLeft') return clampSplitPercent(current - delta, min, max)
  if (key === 'ArrowRight') return clampSplitPercent(current + delta, min, max)
  if (key === 'Home') return clampSplitPercent(min, min, max)
  if (key === 'End') return clampSplitPercent(max, min, max)
  return clampSplitPercent(current, min, max)
}
