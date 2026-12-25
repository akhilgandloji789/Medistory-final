const FEMALE_HINTS = ['neerja', 'heera', 'swara', 'shruti', 'kalpana', 'zira', 'samantha', 'google female', 'female']
const MALE_HINTS = ['david', 'ravi', 'mark', 'prabhat', 'madhur', 'mohan']

export function pickFemaleVoice(voices = [], language = 'en-IN') {
  const langPrefix = (language || 'en-IN').slice(0, 2).toLowerCase()
  const scored = [...voices].map((voice) => {
    const name = `${voice.name || ''} ${voice.lang || ''}`.toLowerCase()
    let score = 0
    if ((voice.lang || '').toLowerCase().startsWith(langPrefix)) score += 8
    if ((voice.lang || '').toLowerCase() === language.toLowerCase()) score += 6
    FEMALE_HINTS.forEach((hint, idx) => {
      if (name.includes(hint)) score += 20 - idx
    })
    MALE_HINTS.forEach((hint) => {
      if (name.includes(hint)) score -= 30
    })
    return { voice, score }
  })
  scored.sort((a, b) => b.score - a.score)
  return scored[0]?.voice || null
}

export function speakWithBrowserFemaleVoice(text, language = 'en-IN') {
  return new Promise((resolve) => {
    if (!window.speechSynthesis || !text) {
      resolve(false)
      return
    }
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = language
    utterance.rate = 1
    utterance.pitch = 1.05
    const applyVoice = () => {
      const voice = pickFemaleVoice(window.speechSynthesis.getVoices() || [], language)
      if (voice) utterance.voice = voice
    }
    applyVoice()
    if (!window.speechSynthesis.getVoices()?.length) {
      window.speechSynthesis.onvoiceschanged = applyVoice
    }
    utterance.onend = () => resolve(true)
    utterance.onerror = () => resolve(false)
    window.speechSynthesis.speak(utterance)
  })
}
