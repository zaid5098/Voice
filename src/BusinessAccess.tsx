import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ClientStatus } from './domain'

type Role = 'owner'|'viewer'
type Member = {id:string;email:string|null;role:Role}
type Access = {members:Member[];blockers:string[]}
type Feedback = {kind:'error'|'success';text:string}

export function BusinessAccess({db,id,name,archived,client,dirty,refresh}:{
  db:SupabaseClient;id:string;name:string;archived:boolean;client:ClientStatus;dirty:boolean;refresh:(text:string)=>void
}) {
  const navigate=useNavigate()
  const [access,setAccess]=useState<Access>()
  const [loadError,setLoadError]=useState(false)
  const [attempt,reload]=useState(0)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState<Feedback>()
  const [confirm,setConfirm]=useState('')
  const [email,setEmail]=useState('')
  const [role,setRole]=useState<Role>('viewer')
  const canAssign=!archived && ['pilot','active','paused'].includes(client)
  useEffect(()=>{
    let current=true
    void db.rpc('admin_business_access',{target:id}).then(({data,error})=>{
      if(current) {setAccess(data ?? undefined);setLoadError(Boolean(error))}
    })
    return ()=>{current=false}
  },[db,id,attempt])
  async function run(method:string,args:Record<string,unknown>,success:string,onSuccess:()=>void) {
    setBusy(true)
    setNotice(undefined)
    try {
      const {error}=await db.rpc(method,{target:id,...args})
      if(error) throw new Error(error.message)
      setNotice({kind:'success',text:success})
      onSuccess()
    } catch(error) {setNotice({kind:'error',text:error instanceof Error ? error.message : 'Could not complete the change.'})}
    finally {setBusy(false)}
  }
  function membership(account:string|null,memberRole:Role|null,userId:string|null=null) {
    const text=memberRole ? 'Client membership saved.' : 'Client access revoked.'
    void run('admin_set_business_member',{account_email:account,member_role:memberRole,account_id_arg:userId},text,()=>{
      setEmail('')
      reload(v=>v+1)
    })
  }
  function assign(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    membership(email,role)
  }
  return <>
    <section className="panel section profile-form" id="business-access">
      <h2>Client access</h2>
      <p className="muted">Assign a confirmed Supabase Auth account by its exact email. Owners and viewers have read-only access to this business’s verified activity.</p>
      {!canAssign && <p className="feedback">Assignment and role changes require a pilot, active, or paused client business outside the archive.</p>}
      {loadError ? <><p className="feedback error" role="alert">Could not check membership and deletion permissions.</p>
        <button className="button secondary" onClick={()=>{setLoadError(false);reload(v=>v+1)}}>Retry access check</button></> :
        !access ? <p className="feedback" role="status">Loading client access…</p> : <>
          {access.members.length===0 ? <p className="muted">No client members have access.</p> :
            <ul className="rows">{access.members.map(member=><li key={member.id}>
              <span><strong>{member.email ?? member.id}</strong> · {member.role}</span>
              <div className="action-row">
                {canAssign && <button className="button secondary" disabled={busy}
                  onClick={()=>membership(null,member.role==='owner' ? 'viewer':'owner',member.id)}>
                  Change to {member.role==='owner' ? 'viewer':'owner'}
                </button>}
                <button className="button secondary" disabled={busy}
                  onClick={()=>{if(window.confirm('Revoke access to this business?')) membership(null,null,member.id)}}>Revoke access</button>
              </div>
            </li>)}</ul>}
          {canAssign && <form className="profile-form" onSubmit={assign}>
            <div className="field-grid">
              <label>Client account email<input value={email} onChange={e=>setEmail(e.target.value)} type="email" required placeholder="client@example.com" /></label>
              <label>Client role<select value={role} onChange={e=>setRole(e.target.value as Role)}><option value="viewer">Viewer</option><option value="owner">Owner</option></select></label>
            </div>
            <button className="button primary" disabled={busy}>{busy ? 'Updating…':'Assign client access'}</button>
          </form>}
        </>}
      {notice && <p className={'feedback '+notice.kind} role={notice.kind==='error' ? 'alert':'status'}>{notice.text}</p>}
    </section>
    <section className="panel section profile-form">
      <h2>Business lifecycle</h2>
      <p className="muted">{archived ? 'Restoring returns the business to the directory and restores eligible memberships and unexpired demo links.' :
        'Archiving suspends client access and demo links while retaining profiles, memberships and activity.'}</p>
      {dirty && <p className="muted">Save or discard your profile changes before changing archive status.</p>}
      <button className="button secondary" disabled={busy || dirty} onClick={()=>{
        if(!archived && !window.confirm('Archive this business and suspend client access and demo links?')) return
        const text=archived ? 'Business restored.' : 'Business archived.'
        void run('admin_set_business_archived',{archived:!archived},text,()=>refresh(text))
      }}>{archived ? 'Restore business':'Archive business'}</button>
      {archived && access && <details className="history-entry">
        <summary>Permanent deletion</summary>
        {access.blockers.length>0 ? <ul className="list-disc pl-5">{access.blockers.map(reason=><li key={reason}>{reason}</li>)}</ul> :
          <form className="profile-form" onSubmit={event=>{
            event.preventDefault()
            void run('admin_delete_business',{confirm_name:confirm},'Business permanently deleted.',
              ()=>navigate('/admin/businesses',{replace:true,state:{businessNotice:'Business permanently deleted.'}}))
          }}>
            <p>Deletion removes this business and its profile revisions. The audit history is retained.</p>
            <label>Type the exact business name to confirm <strong>{name}</strong><input required value={confirm} onChange={e=>setConfirm(e.target.value)} autoComplete="off" /></label>
            <button className="button danger" disabled={busy || dirty || confirm!==name}>Permanently delete business</button>
          </form>}
      </details>}
      {notice?.kind==='error' && <p className="feedback error">{notice.text}</p>}
    </section>
  </>
}
