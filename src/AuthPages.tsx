import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AudioLines } from 'lucide-react'
import { Link } from 'react-router'

export const resetPath = '/reset-password'

function createRecoveryClient() {
  const storageKey = 'voice-password-recovery'
  let ephemeralSession: string | null = null
  return createClient(import.meta.env.VITE_SUPABASE_URL,import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,{
    auth:{
      flowType:'pkce', detectSessionInUrl:false, autoRefreshToken:false, storageKey,
      // The verifier survives opening the email in a new tab. The recovery session stays in memory.
      storage:{
        getItem:key=>key===storageKey ? ephemeralSession : localStorage.getItem(key),
        setItem(key,value) {
          if (key===storageKey) ephemeralSession=value
          else localStorage.setItem(key,value)
        },
        removeItem(key) {
          if (key===storageKey) ephemeralSession=null
          else localStorage.removeItem(key)
        },
      },
    },
  }).auth
}

let recovery: ReturnType<typeof createRecoveryClient> | undefined
function recoveryAuth() { return recovery ??= createRecoveryClient() }

function AuthCard({heading,description,children}:{heading:string;description:string;children:ReactNode}) {
  return <main className="standalone login">
    <div className="brand"><span className="brand-icon"><AudioLines size={21} aria-hidden="true" /></span>Voice Agency</div>
    <section className="panel section profile-form">
      <header className="page-heading"><h1>{heading}</h1><p>{description}</p></header>
      {children}
    </section>
  </main>
}

export function Login({db}:{db:SupabaseClient}) {
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setError('')
    setBusy(true)
    try {
      const result = await db.auth.signInWithPassword({
        email:String(data.get('email')).trim(), password:String(data.get('password')),
      })
      if (result.error) throw result.error
    } catch { setError('Could not sign in. Check your email and password and try again.') }
    finally { setBusy(false) }
  }
  return <AuthCard heading="Workspace sign in" description="Access your Voice Agency workspace.">
    <form className="profile-form" onSubmit={submit}>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      {error && <p className="feedback error" role="alert">{error}</p>}
      <button className="button primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
    <Link className="back" to="/forgot-password">Forgot password?</Link>
  </AuthCard>
}

export function ForgotPassword() {
  const [state,setState] = useState<'idle'|'sending'|'sent'|'error'>('idle')
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = String(new FormData(event.currentTarget).get('email')).trim()
    setState('sending')
    try {
      const {error} = await recoveryAuth().resetPasswordForEmail(email,{redirectTo:window.location.origin+resetPath})
      if (error?.name==='AuthRetryableFetchError') { setState('error'); return }
      // Use one response for every account, including provider errors tied to a specific email.
      setState('sent')
    } catch { setState('error') }
  }
  return <AuthCard heading="Forgot password" description="Request a password reset link for your workspace account.">
    {state==='sent' ? <p className="feedback success" role="status">If an account exists for that email, a reset link will arrive shortly. Open it in the browser you used to request it.</p> :
      <form className="profile-form" onSubmit={submit}>
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        {state==='error' && <p className="feedback error" role="alert">Could not request a link. Try again in a moment.</p>}
        <button className="button primary" disabled={state==='sending'}>{state==='sending' ? 'Requesting…':'Send reset link'}</button>
      </form>}
    <Link className="back" to="/login">Back to sign in</Link>
  </AuthCard>
}

let pendingRecovery: Promise<boolean> | undefined
function verifyRecovery() {
  if (pendingRecovery) return pendingRecovery
  const url = new URL(window.location.href)
  const code = url.searchParams.get('code')
  const flowId = url.searchParams.get('sb_flow_id')
  window.history.replaceState(window.history.state,'',resetPath)
  if (!code || url.searchParams.has('error')) return Promise.resolve(false)
  const verification = Promise.resolve().then(()=>verifyRecoveryCode(recoveryAuth(),code,flowId)).catch(()=>false)
  pendingRecovery = verification.finally(()=>{ pendingRecovery=undefined })
  return pendingRecovery
}

export async function verifyRecoveryCode(
  auth: Pick<SupabaseClient['auth'], 'onAuthStateChange' | 'exchangeCodeForSession'>,
  code: string,
  flowId: string | null,
) {
  let recoveryUser: string | undefined
  const {data:{subscription}} = auth.onAuthStateChange((event,session)=>{
    if (event==='PASSWORD_RECOVERY') recoveryUser=session?.user.id
  })
  try {
    const {data,error} = await auth.exchangeCodeForSession(code,flowId ? {flowId} : undefined)
    return !error && !!recoveryUser && data.session?.user.id===recoveryUser
  } finally { subscription.unsubscribe() }
}

export function ResetPassword() {
  const [state,setState] = useState<'checking'|'invalid'|'ready'|'saving'|'saved'>('checking')
  const [error,setError] = useState('')
  useEffect(()=>{
    let active=true
    void verifyRecovery().then(valid=>{
      if (active) setState(valid ? 'ready':'invalid')
    })
    return ()=>{active=false}
  },[])
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (state!=='ready') return
    const data = new FormData(event.currentTarget)
    const password = String(data.get('password'))
    if (password!==data.get('confirm')) { setError('The passwords do not match.'); return }
    setError('')
    setState('saving')
    try {
      const result = await recoveryAuth().updateUser({password})
      if (result.error) {
        setError(result.error.code==='weak_password'
          ? 'Choose a stronger password that meets your workspace requirements.'
          : 'Could not update your password. Try again or request a new reset link.')
        setState('ready')
        return
      }
      setState('saved')
      void recoveryAuth().signOut({scope:'local'}).catch(()=>{})
    } catch {
      setError('Could not update your password. Try again or request a new reset link.')
      setState('ready')
    }
  }
  return <AuthCard heading="Reset password" description="Choose a new password for your workspace account.">
    {state==='checking' && <p className="feedback" role="status">Verifying your reset link…</p>}
    {state==='invalid' && <p className="feedback error" role="alert">This link is expired, already used, or was opened in a different browser.</p>}
    {state==='saved' && <p className="feedback success" role="status">Your password has been updated.</p>}
    {(state==='ready' || state==='saving') && <form className="profile-form" onSubmit={submit}>
      <label>New password<input name="password" type="password" autoComplete="new-password" minLength={8} required /></label>
      <label>Confirm new password<input name="confirm" type="password" autoComplete="new-password" minLength={8} required /></label>
      {error && <p className="feedback error" role="alert">{error}</p>}
      <button className="button primary" disabled={state==='saving'}>{state==='saving' ? 'Updating…':'Update password'}</button>
    </form>}
    {state==='invalid' && <Link className="button secondary" to="/forgot-password">Request a new link</Link>}
    <Link className="back" to="/login">Back to sign in</Link>
  </AuthCard>
}
