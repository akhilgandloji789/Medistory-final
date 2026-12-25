import { useCallback, useRef, useState } from 'react'
import { speakWithBrowserFemaleVoice } from './voicePlayback.js'
import { splitSentences } from './sentences.js'

function stopAudioElement(audio) {
  if (!audio) return
  try {
    audio.pause()
    audio.currentTime = 0
    audio.removeAttribute('src')
    audio.load?.()
  } catch (_err) {
    // Ignore media reset errors during barge-in.
  }
}

export function useVoicePipeline({
  patientId,
  language = 'en-IN',
  dataVersion = null,
  apiRequest,
  apiAudioRequest,
  apiStreamRequest,
} = {}) {
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState(false)
  const [playback, setPlayback] = useState('idle')
  const abortRef = useRef(null)
  const audioRef = useRef(null)
  const queueRef = useRef([])
  const generationRef = useRef(0)
  const lastSpokenRef = useRef('')
  const playWaitRef = useRef(null)

  const finishPlaybackWait = useCallback(() => {
    const resolve = playWaitRef.current
    playWaitRef.current = null
    resolve?.()
  }, [])

  const bargeIn = useCallback(() => {
    generationRef.current += 1
    abortRef.current?.abort()
    abortRef.current = new AbortController()
    stopAudioElement(audioRef.current)
    audioRef.current = null
    queueRef.current = []
    finishPlaybackWait()
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel()
    setPlayback('idle')
    return abortRef.current
  }, [finishPlaybackWait])

  const playBlob = useCallback(async (blob, generation) => {
    if (generation !== generationRef.current) return
    const url = URL.createObjectURL(blob)
    const audio = new Audio(url)
    audioRef.current = audio
    await new Promise((resolve) => {
      const done = () => {
        URL.revokeObjectURL(url)
        if (audioRef.current === audio) audioRef.current = null
        if (playWaitRef.current === done) playWaitRef.current = null
        resolve()
      }
      playWaitRef.current = done
      audio.onended = done
      audio.onerror = done
      audio.play().catch(() => done())
    })
  }, [])

  const playSentenceQueue = useCallback(
    async (generation, signal, { waitForMore } = {}) => {
      setPlayback('playing')
      while (true) {
        if (generation !== generationRef.current || signal?.aborted) return
        if (!queueRef.current.length) {
          if (waitForMore?.()) {
            await new Promise((resolve) => setTimeout(resolve, 30))
            continue
          }
          break
        }
        const item = queueRef.current[0]
        let result = null
        try {
          result = await item.promise
        } catch (err) {
          if (err?.name === 'AbortError') return
          result = { kind: 'unavailable' }
        }
        if (generation !== generationRef.current || signal?.aborted) return
        queueRef.current.shift()
        if (result?.kind === 'audio' && result.blob) {
          await playBlob(result.blob, generation)
        } else {
          await speakWithBrowserFemaleVoice(item.text, language)
        }
      }
      if (generation === generationRef.current) setPlayback('idle')
    },
    [language, playBlob]
  )

  const enqueueSentence = useCallback(
    (text, signal) => {
      const promise = apiAudioRequest
        ? apiAudioRequest('/api/voice/tts', { text, language }, { signal })
        : Promise.resolve({ kind: 'unavailable' })
      queueRef.current.push({ text, promise })
    },
    [apiAudioRequest, language]
  )

  const speakSentences = useCallback(
    async (text, { signal } = {}) => {
      const spoken = String(text || '').trim()
      if (!spoken) return
      lastSpokenRef.current = spoken
      const generation = generationRef.current
      const sentences = splitSentences(spoken)
      sentences.forEach((sentence) => enqueueSentence(sentence, signal))
      await playSentenceQueue(generation, signal)
    },
    [enqueueSentence, playSentenceQueue]
  )

  const search = useCallback(
    async (query, { signal } = {}) => {
      if (!apiRequest || !patientId) return null
      setBusy(true)
      try {
        const payload = await apiRequest(`/api/voice/search/${patientId}?q=${encodeURIComponent(query)}`, { signal })
        setAnswer(payload.answer_text || '')
        return payload
      } finally {
        setBusy(false)
      }
    },
    [apiRequest, patientId]
  )

  const askStream = useCallback(
    async (query, { signal, onSentence, onDone } = {}) => {
      if (!patientId) return null
      const q = String(query || '').trim()
      if (!q) return null
      setBusy(true)
      const generation = generationRef.current
      const spokenParts = []
      let playStarted = false
      let streamOpen = true
      try {
        if (apiStreamRequest) {
          let donePayload = null
          const playbackDone = { current: null }
          await apiStreamRequest(
            '/api/voice/query/stream',
            {
              patient_id: patientId,
              query_text: q,
              language,
              data_version: dataVersion,
            },
            {
              signal,
              onEvent: (event, data) => {
                if (event === 'sentence' && data?.text) {
                  spokenParts.push(data.text)
                  setAnswer(spokenParts.join(' '))
                  enqueueSentence(data.text, signal)
                  onSentence?.(data)
                  if (!playStarted) {
                    playStarted = true
                    playbackDone.current = playSentenceQueue(generation, signal, {
                      waitForMore: () => streamOpen,
                    })
                  }
                }
                if (event === 'done') {
                  donePayload = data
                  setAnswer(data.answer_text || spokenParts.join(' '))
                  lastSpokenRef.current = data.spoken_text || data.answer_text || spokenParts.join(' ')
                  onDone?.(data)
                }
              },
            }
          )
          streamOpen = false
          if (playbackDone.current) await playbackDone.current
          else if (spokenParts.length) {
            await playSentenceQueue(generation, signal)
          }
          return donePayload
        }

        const payload = await apiRequest('/api/voice/query', {
          method: 'POST',
          body: { patient_id: patientId, query_text: q, language },
          signal,
        })
        setAnswer(payload.answer_text || '')
        await speakSentences(payload.spoken_text || payload.answer_text || '', { signal })
        onDone?.(payload)
        return payload
      } finally {
        setBusy(false)
      }
    },
    [apiRequest, apiStreamRequest, dataVersion, enqueueSentence, language, patientId, playSentenceQueue, speakSentences]
  )

  const speak = useCallback(
    async (text) => {
      const controller = bargeIn()
      await speakSentences(text, { signal: controller.signal })
    },
    [bargeIn, speakSentences]
  )

  const pausePlayback = useCallback(() => {
    const audio = audioRef.current
    const audioActive = Boolean(audio && !audio.paused && !audio.ended)
    const speechActive =
      typeof window !== 'undefined' && Boolean(window.speechSynthesis?.speaking || window.speechSynthesis?.pending)
    if (audioActive) audio.pause()
    if (speechActive) window.speechSynthesis.pause()
    if (audioActive || speechActive) setPlayback('paused')
  }, [])

  const resumePlayback = useCallback(async () => {
    const audio = audioRef.current
    if (audio && !audio.ended) {
      setPlayback('playing')
      try {
        await audio.play()
        return true
      } catch (_err) {
        setPlayback('paused')
        return false
      }
    }
    if (typeof window !== 'undefined' && window.speechSynthesis?.paused) {
      window.speechSynthesis.resume()
      setPlayback('playing')
      return true
    }
    return false
  }, [])

  return {
    answer,
    busy,
    playback,
    audioRef,
    lastSpokenRef,
    bargeIn,
    pausePlayback,
    resumePlayback,
    search,
    speak,
    speakSentences,
    askStream,
    setAnswer,
    setPlayback,
  }
}
