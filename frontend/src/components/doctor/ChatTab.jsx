import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ExternalLink, MessageSquare, Send, Sparkles } from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import { EmptyState, ErrorState, LoadingSkeleton } from '../ui/States'
import { DaylightWaveBackdrop } from '../ui/DaylightAccents'

export const DOCTOR_SUGGESTED_QUESTIONS = [
  'Give me a 5-minute summary of conditions, medicines, allergies, procedures & key test results with dates',
  'What records across hospitals disagree, or show potential drug interactions and repeated tests?',
  'Highlight critical details across discharge summaries, lab reports, and prescriptions that must not be missed',
  'Which documented entries have missing dates, unclear notes, or missing follow-up records?',
]

export const PATIENT_SUGGESTED_QUESTIONS = [
  'Build a timeline of my conditions, medicines, allergies, procedures & key test results with dates',
  'Do any prescriptions or reports across different hospitals show repeated tests or interactions needing attention?',
  'Summarize my scattered discharge summaries, lab reports & prescriptions with exact source links for a 5-minute visit',
  'Which records in my files have missing dates, conflicting information, or unclear entries?',
]

export function ChatTab({
  patientId,
  onOpenDocument,
  apiPrefix = null,
  mode = 'doctor',
  suggestedQuestionsOverride = null,
  initialQuestion = '',
  onInitialQuestionSent = null,
}) {
  const basePath = apiPrefix || `/patients/${patientId}`
  const suggestedQuestions =
    suggestedQuestionsOverride || (mode === 'patient' ? PATIENT_SUGGESTED_QUESTIONS : DOCTOR_SUGGESTED_QUESTIONS)
  const [messages, setMessages] = useState([])
  const [conversationId, setConversationId] = useState(null)
  const [question, setQuestion] = useState('')
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const lastAutoSentRef = useRef('')
  const toast = useToast()

  const loadHistory = async () => {
    setLoadingHistory(true)
    setError('')
    try {
      const res = await apiRequest(`${basePath}/chat/conversations`)
      const convs = res.conversations || []
      if (convs.length > 0) {
        setConversationId(convs[0].id)
        setMessages(convs[0].messages || [])
      } else {
        setConversationId(null)
        setMessages([])
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoadingHistory(false)
    }
  }

  useEffect(() => {
    loadHistory()
  }, [basePath])

  const sendQuestion = async (textToSend, convOverride = undefined) => {
    const q = (textToSend ?? question).trim()
    if (!q || sending) return
    setSending(true)
    if (!textToSend) setQuestion('')

    const optimisticId = `temp-${Date.now()}`
    setMessages((prev) => [...prev, { id: optimisticId, sender: 'doctor', content: { text: q } }])

    try {
      const activeConv = convOverride !== undefined ? convOverride : conversationId
      const res = await apiRequest(`${basePath}/chat`, {
        method: 'POST',
        body: { question: q, conversation_id: activeConv },
      })
      setConversationId(res.conversation_id)
      setMessages((prev) => [
        ...prev,
        {
          id: res.message_id,
          sender: 'assistant',
          content: res,
        },
      ])
    } catch (err) {
      toast.error(err.message)
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId))
    } finally {
      setSending(false)
    }
  }

  useEffect(() => {
    const cleanInit = (initialQuestion || '').trim()
    if (!loadingHistory && cleanInit && lastAutoSentRef.current !== cleanInit) {
      lastAutoSentRef.current = cleanInit
      sendQuestion(cleanInit)
      if (onInitialQuestionSent) onInitialQuestionSent()
    }
  }, [loadingHistory, initialQuestion])

  return (
    <div className="space-y-4">
      <section className="daylight-lavender-card relative overflow-hidden p-5 space-y-3">
        <DaylightWaveBackdrop variant="lavender" />
        <div className="relative z-10 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-secondary-navy">
          <Sparkles className="h-4 w-4 text-[#1525A8]" />
          Suggested Topics &amp; Questions
        </div>
        <div className="relative z-10 flex flex-col sm:flex-row sm:flex-wrap gap-2">
          {suggestedQuestions.map((sq) => (
            <button
              key={sq}
              type="button"
              disabled={sending}
              onClick={() => sendQuestion(sq)}
              className="w-full sm:w-auto rounded-[18px] sm:rounded-full bg-white/85 backdrop-blur-sm px-4 py-2.5 sm:py-2 min-h-[42px] sm:min-h-[36px] text-xs font-medium text-primary-navy shadow-card hover:bg-white hover:shadow-pill transition-[background-color,box-shadow,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none text-left"
            >
              {sq}
            </button>
          ))}
        </div>
      </section>

      <section className="daylight-card p-6 space-y-5">
        {loadingHistory ? (
          <LoadingSkeleton rows={3} />
        ) : error ? (
          <ErrorState message={error} onRetry={loadHistory} />
        ) : messages.length === 0 ? (
          <EmptyState
            icon={MessageSquare}
            title={mode === 'patient' ? 'Ask Medistory AI About Your Records' : 'Evidence-First Patient Assistant'}
            description={
              mode === 'patient'
                ? 'Tap a suggested topic above or ask any question about your uploaded medical PDFs. Every answer links directly to the original document page.'
                : "Tap a suggested topic above or ask any clinical question grounded in this patient's uploaded reports and timeline."
            }
          />
        ) : (
          <div className="space-y-4 max-h-[540px] overflow-y-auto overscroll-contain pr-1">
            {messages.map((msg) =>
              msg.sender === 'doctor' ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-xl rounded-[20px] rounded-br-md bg-[#1525A8] px-5 py-3 text-sm text-[#F6F2DF] shadow-pill">
                    {msg.content?.text}
                  </div>
                </div>
              ) : (
                <div
                  key={msg.id}
                  className="rounded-[22px] rounded-bl-md bg-[#F4F2FE]/90 p-5 space-y-3 text-sm shadow-[0_8px_22px_rgba(92,88,178,0.08)]"
                >
                  <p className="font-semibold text-primary-navy leading-relaxed">
                    {msg.content?.direct_answer}
                  </p>

                  {msg.content?.details?.length > 0 && (
                    <ul className="list-disc pl-5 space-y-1 text-xs text-ink">
                      {msg.content.details.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  )}

                  {msg.content?.warnings?.length > 0 && (
                    <div className="rounded-ios bg-alert-red/10 p-3 text-xs text-alert-red space-y-1">
                      {msg.content.warnings.map((w, i) => (
                        <p key={i} className="flex items-center gap-1.5 font-medium">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          {w}
                        </p>
                      ))}
                    </div>
                  )}

                  {msg.content?.missing_information?.length > 0 && (
                    <div className="text-xs text-muted-slate">
                      <strong>Not found in uploaded records:</strong>{' '}
                      {msg.content.missing_information.join(' · ')}
                    </div>
                  )}

                  {msg.content?.uncertainty_statement && (
                    <p className="text-[11px] text-muted-slate italic">
                      {msg.content.uncertainty_statement}
                    </p>
                  )}

                  {msg.content?.citations?.length > 0 && (
                    <div className="pt-2 flex flex-wrap gap-2">
                      {msg.content.citations.map((cit) => (
                        <button
                          key={cit.fact_id}
                          type="button"
                          onClick={() =>
                            onOpenDocument(cit.document_id, cit.source_page, cit.bbox, cit.source_text)
                          }
                          className="btn-ios-soft px-3.5 py-1.5 min-h-[32px]"
                        >
                          <span>
                            {cit.document_filename} · p.{cit.source_page}
                          </span>
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            )}

            {sending && (
              <div className="rounded-ios bg-pale-lavender/80 px-4 py-3 text-xs text-secondary-navy animate-pulse">
                Retrieving patient facts and verifying citations...
              </div>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault()
            sendQuestion()
          }}
          className="flex items-center gap-2.5 pt-2"
        >
          <input
            type="text"
            aria-label="Ask clinical question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={
              mode === 'patient'
                ? 'Ask a question or tap a topic...'
                : 'Ask about this patient...'
            }
            disabled={sending}
            className="input-ios flex-1 min-w-0 rounded-full px-4 sm:px-5 py-2.5 min-h-[44px]"
          />
          <button type="submit" disabled={sending || !question.trim()} className="btn-ios-primary shrink-0 px-4 sm:px-6 min-h-[44px]">
            <Send className="h-4 w-4" />
            Ask
          </button>
        </form>
      </section>
    </div>
  )
}
