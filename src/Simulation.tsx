import { useEffect, useRef, useState } from 'react'
import { AudioLines, Play, Square } from 'lucide-react'
import { demoLimits } from './domain'
import type { Business, Demo } from './domain'
import { createSimulation } from './voice'
import type { DemoInput, VoiceAdapter } from './voice'

type Stage = 'idle' | 'questions' | 'slots' | 'confirm'
type SessionState = 'ready' | 'running' | 'stopped' | 'timeout'

interface Exchange {
  prompt?: string
  response: string
}

export function Simulation({ business, demo }: { business: Business; demo: Demo }) {
  const adapter = useRef<VoiceAdapter | null>(null)
  const conversation = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<Stage>('idle')
  const [sessionState, setSessionState] = useState<SessionState>('ready')
  const [exchange, setExchange] = useState<Exchange>()
  const running = stage !== 'idle'

  useEffect(() => () => adapter.current?.stop(), [])

  function finish(reason: 'stopped' | 'timeout') {
    setStage('idle')
    setSessionState(reason)
  }

  function start() {
    adapter.current ??= createSimulation(business, demo, () => finish('timeout'))
    setExchange({ response: adapter.current.start().message })
    setSessionState('running')
    setStage('questions')
  }

  function stop() {
    adapter.current?.stop()
    finish('stopped')
  }

  function send(prompt: string, input: DemoInput, nextStage: Stage) {
    const reply = adapter.current?.respond(input)
    if (!reply) return
    setExchange({ prompt, response: reply.message })
    setStage(nextStage)
    if (nextStage !== stage) conversation.current?.focus()
  }

  const status = {
    ready: 'Ready',
    running: 'In progress',
    stopped: 'Session ended',
    timeout: 'Session timed out',
  }[sessionState]

  return (
    <section className="panel simulation" aria-labelledby="simulation-title">
      <div className="simulation-header">
        <span className="record-icon"><AudioLines size={25} /></span>
        <div><h2 id="simulation-title">{demo.agentName} · Receptionist</h2><p className="muted">Text simulation · {demoLimits.secondsPerCall}-second session</p></div>
      </div>
      <p className="disclosure">Use the sample prompts below to try the conversation. No microphone or contact details are collected, and all appointments are fictional.</p>
      <div ref={conversation} className="conversation" tabIndex={-1} aria-live="polite" aria-atomic="true">
        <p className="muted">{status}</p>
        {exchange && <>
          {exchange.prompt && <p className="visitor-line">{exchange.prompt}</p>}
          <p className="reply">{exchange.response}</p>
        </>}
      </div>
      {stage === 'questions' && (
        <div className="choices" role="group" aria-label="Sample prompts">
          {business.questions.map(({ id, question }) =>
            <button className="button secondary" key={id} onClick={() => send(question, { type: 'question', id }, 'questions')}>{question}</button>,
          )}
          {business.services.map(({ id, name }) => {
            const question = `How much is ${name.toLowerCase()}?`
            return <button className="button secondary" key={id} onClick={() => send(question, { type: 'service', id }, 'questions')}>{question}</button>
          })}
          <button className="button secondary" onClick={() => send('Try a sample booking', { type: 'booking' }, 'slots')}>Try a sample booking</button>
        </div>
      )}
      {stage === 'slots' && (
        <div className="choices" role="group" aria-label="Fictional slots">
          {demo.sampleSlots.map((slot) =>
            <button className="button secondary" key={slot} onClick={() => send(slot, { type: 'slot', slot }, 'confirm')}>{slot} (fictional)</button>,
          )}
        </div>
      )}
      {stage === 'confirm' && (
        <div className="choices">
          <button className="button secondary" onClick={() => send('Confirm sample appointment', { type: 'confirm' }, 'questions')}>Confirm sample appointment</button>
          <button className="button secondary" onClick={() => send('Choose another slot', { type: 'booking' }, 'slots')}>Choose another slot</button>
        </div>
      )}
      <div className="simulation-actions">
        <button className={`button ${running ? 'secondary' : 'primary'}`} onClick={running ? stop : start}>
          {running ? <><Square size={16} /> End simulation</> : <><Play size={16} /> Start simulation</>}
        </button>
      </div>
    </section>
  )
}
