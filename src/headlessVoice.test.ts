import { expect, it, vi } from 'vitest'
import { bindHeadlessVoice, loadDograhHeadless, mockHeadlessVoice } from './headlessVoice'
import type { HeadlessWidget } from './headlessVoice'

it('blocks the external script while live activation is disabled', async () => {
  await expect(loadDograhHeadless('https://app.dograh.com','1',vi.fn())).rejects.toThrow('Live voice is disabled')
})

it('handles permission denial, disconnect, duplicate starts and singleton reuse', async () => {
  let onError!: (error: Error) => void
  let disconnected!: () => void
  const widget: HeadlessWidget = {
    start: vi.fn(), end: vi.fn(), onCallConnected: vi.fn(), onCallEnd: vi.fn(), onStatusChange: vi.fn(),
    onError: cb=>{ onError=cb }, onCallDisconnected: cb=>{ disconnected=cb },
  }
  const report = vi.fn()
  const adapter = bindHeadlessVoice(widget,report)
  await adapter.start()
  await adapter.start()
  expect(widget.start).toHaveBeenCalledTimes(1)
  onError(new DOMException('Denied','NotAllowedError'))
  disconnected()
  expect(report).toHaveBeenLastCalledWith('error','Microphone permission denied.')
  expect(()=>bindHeadlessVoice(widget,report)).toThrow('Reload')
})

it('reports listening and speaking in QA, then disconnects or cancels safely', async () => {
  vi.useFakeTimers()
  try {
    const report = vi.fn()
    await mockHeadlessVoice(report).start()
    vi.advanceTimersByTime(5200)
    expect(report.mock.calls.map(([state])=>state)).toEqual(
      ['ready','connecting','connected','listening','speaking','listening','disconnected'])
    const second = mockHeadlessVoice(report)
    await second.start()
    second.dispose()
    vi.advanceTimersByTime(10000)
    expect(report).toHaveBeenLastCalledWith('connecting')
  } finally { vi.useRealTimers() }
})
