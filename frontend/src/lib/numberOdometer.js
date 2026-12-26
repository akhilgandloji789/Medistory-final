export function splitOdometerChars(value) {
  const safe = value === null || value === undefined || value === '' ? 0 : value
  const str = String(safe)
  return str.split('').map((char, index) => ({
    key: `${str.length - index}-${char >= '0' && char <= '9' ? 'd' : 's'}`,
    char,
    isDigit: char >= '0' && char <= '9',
    digit: char >= '0' && char <= '9' ? Number(char) : null,
  }))
}

export function getDigitTranslatePercent(digit) {
  const clamped = Number.isFinite(digit) ? Math.min(9, Math.max(0, Math.round(digit))) : 0
  return clamped === 0 ? 0 : -clamped * 10
}
