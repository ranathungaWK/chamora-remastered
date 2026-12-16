import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { BotMessageSquare, SendHorizontal } from 'lucide-react'
import { useApp } from '../components/AppLayout'
import { api } from '../lib/endpoints'
import { errorMessage } from '../lib/api'
import { Button, PageHead } from '../components/ui'
import { Markdown } from '../components/Markdown'

interface Msg {
  role: 'user' | 'bot'
  text: string
  sources?: string[]
  error?: boolean
}

const SUGGESTIONS = ['What were the most serious anomalies this week?', 'Why is memory pressure rising?', 'Which endpoint fails most often?', 'What should I check first after a restart?']

export default function Assistant() {
  const { appId, app } = useApp()
  const key = `chamora.chat.${appId}`
  const [msgs, setMsgs] = useState<Msg[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? '[]') as Msg[]
    } catch {
      return []
    }
  })
  const [text, setText] = useState('')
  const logRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    sessionStorage.setItem(key, JSON.stringify(msgs.slice(-40)))
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' })
  }, [msgs, key])

  const ask = useMutation({
    mutationFn: (q: string) => api.chat(appId, q),
    onSuccess: (r) => setMsgs((m) => [...m, { role: 'bot', text: r.answer || 'I could not form an answer. Try rephrasing.', sources: r.sources }]),
    onError: (e) => setMsgs((m) => [...m, { role: 'bot', text: errorMessage(e), error: true }]),
  })

  const send = (q: string) => {
    const question = q.trim()
    if (!question || ask.isPending) return
    setMsgs((m) => [...m, { role: 'user', text: question }])
    setText('')
    ask.mutate(question.slice(0, 2000))
  }
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    send(text)
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      send(text)
    }
  }

  return (
    <div className="page">
      <PageHead
        title="Assistant"
        sub={`Ask about ${app.name}: its anomalies, live metrics and your documents.`}
        actions={
          msgs.length > 0 ? (
            <Button size="sm" onClick={() => setMsgs([])}>
              Clear conversation
            </Button>
          ) : undefined
        }
      />
      <section className="card chat">
        <div className="chat__log" ref={logRef} aria-live="polite" aria-label="Conversation">
          {msgs.length === 0 && (
            <div className="empty" style={{ padding: '48px 16px' }}>
              <div className="empty__icon" aria-hidden="true">
                <BotMessageSquare />
              </div>
              <h3>Ask anything about this application</h3>
              <p>Answers use the measured metrics and documents only. When data is missing, the assistant says so.</p>
              <div className="suggestions" style={{ justifyContent: 'center', marginTop: 8 }}>
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" className="chip" onClick={() => send(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {msgs.map((m, i) => (
            <div key={i} className={`msg msg--${m.role}`}>
              <div className="msg__bubble" style={m.error ? { color: 'var(--critical)' } : { whiteSpace: 'normal' }}>
                {m.role === 'bot' && !m.error ? <Markdown text={m.text} /> : m.text}
              </div>
              <div className="msg__meta">
                {m.role === 'user' ? 'You' : 'Assistant'}
                {m.sources && m.sources.length > 0 && <span>· Sources: {m.sources.slice(0, 4).join(', ')}</span>}
              </div>
            </div>
          ))}
          {ask.isPending && (
            <div className="msg msg--bot">
              <div className="msg__bubble" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <span className="spinner" aria-hidden="true" /> Thinking
              </div>
            </div>
          )}
        </div>
        <form className="chat__form" onSubmit={onSubmit}>
          <label htmlFor="ask" className="sr-only">
            Your question
          </label>
          <textarea
            id="ask"
            ref={inputRef}
            className="textarea"
            rows={1}
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
            placeholder="Ask a question. Enter sends, Shift+Enter adds a line."
          />
          <Button type="submit" variant="primary" disabled={!text.trim()} loading={ask.isPending}>
            <SendHorizontal aria-hidden="true" /> Send
          </Button>
        </form>
      </section>
    </div>
  )
}
