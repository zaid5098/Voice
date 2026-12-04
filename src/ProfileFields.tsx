import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { findTimezones, timezoneLabel, weekdays } from './profileData'
import type { ProfileFaq, ProfileService } from './profileData'

export function TimezoneField({ initial }: { initial: string }) {
  const [zone, setZone] = useState(initial)
  const [query, setQuery] = useState('')
  const matches = findTimezones(query, zone)
  return <div className="field-grid">
    <label>Find a timezone<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search by city or region" /></label>
    <label>Business timezone
      <select name="zone" value={zone} onChange={e=>setZone(e.target.value)} required>
        {!matches.includes(zone) && <option value={zone}>{timezoneLabel(zone)} (selected)</option>}
        {matches.map(value=><option value={value} key={value}>{timezoneLabel(value)}</option>)}
      </select>
    </label>
    {matches.length===0 && <p className="muted" role="status">No matching timezones. Your selection is retained.</p>}
  </div>
}

function useRows<T>(initial:T[]) {
  const [rows,setRows] = useState(()=>initial.map((value,id)=>({id,value})))
  const nextId = useRef(initial.length)
  return { rows,
    add(value:T) { const id=nextId.current++; setRows(prior=>[...prior,{id,value}]) },
    remove(id:number) { setRows(prior=>prior.filter(row=>row.id!==id)) },
  }
}

export function ServicesFields({services}: {services:ProfileService[]}) {
  const { rows,add,remove } = useRows(services)
  return <section className="panel section profile-form">
    <h2>Services</h2>
    {rows.length===0 && <p className="muted">Add the services this business offers. Duration and price are optional.</p>}
    {rows.map(({id,value},index)=><fieldset className="editor-row profile-form" key={id}>
      <legend>Service {index+1}</legend>
      <input type="hidden" name="service-id" value={id} />
      <div className="service-grid">
        <label>Service name<input name={'service-name-'+id} defaultValue={value.name} maxLength={160} required /></label>
        <label>Duration (minutes)<input name={'service-duration-'+id} type="number" min={1} max={99999} step={1} defaultValue={value.duration_minutes} /></label>
        <label>Price (USD)<input name={'service-price-'+id} type="number" min={0} step="any" inputMode="decimal" defaultValue={value.price_usd} /></label>
      </div>
      <button className="button subtle" type="button" onClick={()=>remove(id)} aria-label={'Remove service '+(index+1)}><Trash2 size={16} aria-hidden="true" /> Remove</button>
    </fieldset>)}
    <button className="button secondary" type="button" disabled={rows.length>=100} onClick={()=>add({name:''})}><Plus size={16} aria-hidden="true" /> Add service</button>
  </section>
}

export function HoursFields({hours}: {hours:Record<string,string>}) {
  return <section className="panel section profile-form">
    <h2>Business hours</h2>
    <p className="muted">Enter hours in the business timezone. Use “Closed” for closed days or leave a day blank if its hours are unknown.</p>
    <div className="field-grid">
      {weekdays.map(([key,label])=><label key={key}>{label}<input name={'hours-'+key} maxLength={120} defaultValue={hours[key]} placeholder="e.g. 9 AM–5 PM" /></label>)}
    </div>
  </section>
}

export function FaqFields({faq}: {faq:ProfileFaq[]}) {
  const {rows,add,remove} = useRows(faq)
  return <section className="panel section profile-form">
    <h2>Frequently asked questions</h2>
    {rows.length===0 && <p className="muted">Add approved answers for questions customers often ask.</p>}
    {rows.map(({id,value},index)=><fieldset className="editor-row profile-form" key={id}>
      <legend>FAQ {index+1}</legend>
      <input type="hidden" name="faq-id" value={id} />
      <label>Question<input name={'faq-question-'+id} defaultValue={value.question} maxLength={500} required /></label>
      <label>Answer<textarea name={'faq-answer-'+id} defaultValue={value.answer} maxLength={2000} required /></label>
      <button className="button subtle" type="button" onClick={()=>remove(id)} aria-label={'Remove FAQ '+(index+1)}><Trash2 size={16} aria-hidden="true" /> Remove</button>
    </fieldset>)}
    <button className="button secondary" type="button" disabled={rows.length>=100} onClick={()=>add({question:'',answer:''})}><Plus size={16} aria-hidden="true" /> Add FAQ</button>
  </section>
}
