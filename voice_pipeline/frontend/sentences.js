const ABBREVIATIONS = ['dr', 'tab', 'mr', 'mrs', 'ms', 'prof', 'sr', 'jr', 'vs', 'etc', 'approx', 'no', 'eg', 'ie', 'e.g', 'i.e']

export function splitSentences(text) {
  const raw = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!raw) return []

  let protectedText = raw.replace(/(\d)\.(\d)/g, '$1<DECIMAL>$2')
  ABBREVIATIONS.forEach((abbr) => {
    const pattern = new RegExp(`\\b(${abbr.replace('.', '\\.')})\\.`, 'gi')
    protectedText = protectedText.replace(pattern, '$1<ABBR>')
  })

  const parts = protectedText.split(/(?<=[।])\s*|(?<=[.?!])\s+/)
  const sentences = parts
    .map((part) => part.replaceAll('<DECIMAL>', '.').replaceAll('<ABBR>', '.').trim())
    .filter(Boolean)
  return sentences.length ? sentences : [raw]
}
