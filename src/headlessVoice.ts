export type VoiceState = 'loading' | 'ready' | 'connecting' | 'connected' | 'listening' | 'speaking' | 'disconnected' | 'error'
type Report = (state: VoiceState, detail?: string) => void

export interface HeadlessWidget {
  start(): void | Promise<void>
  end(): void | Promise<void>
  onStatusChange(cb: (status: 'idle' | 'connecting' | 'connected' | 'failed') => void): void
  onCallConnected(cb: () => void): void
  onCallDisconnected(cb: () => void): void
  onCallEnd(cb: () => void): void
  onError(cb: (error: Error) => void): void
}

export interface HeadlessVoiceAdapter {
  start(): Promise<void>
  stop(): void
  dispose(): void
}

const boundWidgets = new WeakSet<HeadlessWidget>()

export function bindHeadlessVoice(widget: HeadlessWidget, report: Report): HeadlessVoiceAdapter {
  // The Dograh singleton has no documented reset or listener unsubscribe API.
  if (boundWidgets.has(widget)) throw new Error('Reload the page before starting another widget session.')
  boundWidgets.add(widget)
  let cleanupAfterStart = false
  let phase: 'ready' | 'connecting' | 'connected' | 'ended' = 'ready'
  const isActive = () => phase === 'connecting' || phase === 'connected'
  function finish(state: 'disconnected' | 'error', detail?: string) {
    if (!isActive()) return false
    phase = 'ended'
    report(state, detail)
    return true
  }
  function end() {
    try { void Promise.resolve(widget.end()).catch(() => undefined) } catch { /* teardown is best effort */ }
  }
  function fail(error: unknown) {
    // Dograh wraps its media exception with a fixed message before onError.
    const denied = error instanceof Error && (error.name === 'NotAllowedError'
      || error.name === 'PermissionDeniedError' || error.message.startsWith('Microphone permission denied.'))
    if (finish('error', denied ? 'Microphone permission denied.' : 'Unable to connect to the receptionist.')) {
      cleanupAfterStart = true
      end()
    }
  }
  widget.onCallConnected(() => {
    if (phase !== 'connecting') return
    phase = 'connected'
    report('connected')
  })
  widget.onCallDisconnected(() => finish('disconnected'))
  widget.onCallEnd(() => finish('disconnected'))
  widget.onError(fail)
  widget.onStatusChange(status => {
    // The widget reports failed immediately before it calls onError.
    if (status === 'failed') queueMicrotask(() => fail(undefined))
  })
  report('ready')
  return {
    async start() {
      if (phase !== 'ready') return
      phase = 'connecting'
      report('connecting')
      if (!isActive()) return
      try { await widget.start() }
      catch (error) { fail(error) }
      finally { if (cleanupAfterStart) end() }
    },
    stop() {
      if (!finish('disconnected')) return
      cleanupAfterStart = true
      end()
    },
    dispose() {
      const wasActive = isActive()
      phase = 'ended'
      if (wasActive) {
        cleanupAfterStart = true
        end()
      }
      const ignore = () => undefined
      widget.onStatusChange(ignore)
      widget.onCallConnected(ignore)
      widget.onCallDisconnected(ignore)
      widget.onCallEnd(ignore)
      widget.onError(ignore)
    },
  }
}

export function mockHeadlessVoice(report: Report): HeadlessVoiceAdapter {
  let connected: () => void
  let ended: () => void
  const timers: ReturnType<typeof setTimeout>[] = []
  const widget: HeadlessWidget = {
    start() {
      timers.push(setTimeout(() => { connected(); report('listening') }, 350))
      timers.push(setTimeout(() => report('speaking'), 1450))
      timers.push(setTimeout(() => report('listening'), 3000))
      timers.push(setTimeout(() => { widget.end(); ended() }, 5200))
    },
    end() { timers.forEach(clearTimeout) },
    onCallConnected(cb) { connected = cb },
    onCallEnd(cb) { ended = cb },
    onCallDisconnected() {},
    onError() {},
    onStatusChange() {},
  }
  return bindHeadlessVoice(widget,report)
}
