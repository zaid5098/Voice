import { expect, it, vi } from 'vitest'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { verifyRecoveryCode } from './AuthPages'

it.each([
  ['PASSWORD_RECOVERY', 'same-user', true],
  ['SIGNED_IN', 'same-user', false],
  ['PASSWORD_RECOVERY', 'different-user', false],
] as const)('checks %s for the exchanged user (%s)', async (event, eventUser, expected) => {
  const unsubscribe = vi.fn()
  const session = { user:{ id:'same-user' } } as Session
  let listen: (event: AuthChangeEvent, session: Session | null) => void = () => {}
  const onAuthStateChange = vi.fn((callback: typeof listen) => {
    listen = callback
    return {data:{subscription:{id:'test',callback,unsubscribe}}}
  })
  const exchangeCodeForSession = vi.fn(async () => {
    listen(event, {user:{id:eventUser}} as Session)
    return {data:{session,user:session.user},error:null}
  })
  expect(await verifyRecoveryCode({onAuthStateChange,exchangeCodeForSession},'test-code','test-flow')).toBe(expected)
  expect(exchangeCodeForSession).toHaveBeenCalledWith('test-code',{flowId:'test-flow'})
  expect(unsubscribe).toHaveBeenCalledOnce()
})
