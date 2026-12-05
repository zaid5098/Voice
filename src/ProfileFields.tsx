import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, Plus, Trash2 } from 'lucide-react'
import { findTimezones, timezoneLabel, weekdays } from './profileData'
import type { ProfileFaq, ProfileService } from './profileData'

export function TimezoneField({ initial, onEdit, disabled }: { initial: string; onEdit:()=>void; disabled:boolean }) {
  const id=useId()
  const [zone,setZone] = useState(initial)
  const [query,setQuery] = useState(initial ? timezoneLabel(initial) : '')
  const [open,setOpen] = useState(false)
  const [active,setActive] = useState(-1)
  const input=useRef<HTMLInputElement>(null)
  const matches=findTimezones(query===timezoneLabel(zone) ? '' : query,zone)
  const optionId=(index:number)=>id+'-option-'+index
  useEffect(()=>{
    if (open && active>=0) document.getElementById(id+'-option-'+active)?.scrollIntoView({block:'nearest'})
  },[id,open,active])
  function select(value:string) {
    setZone(value)
    setQuery(timezoneLabel(value))
    setOpen(false)
    setActive(-1)
    input.current?.setCustomValidity('')
    onEdit()
  }
  return <div className="timezone-picker">
    <label htmlFor={id}>Business timezone</label>
    <div className="combobox">
      <input ref={input} id={id} role="combobox" autoComplete="off" value={query} disabled={disabled}
        required aria-expanded={open} aria-autocomplete="list" aria-controls={id+'-list'}
        aria-activedescendant={open && active>=0 ? optionId(active) : undefined}
        placeholder="Search by city or region"
        onFocus={e=>{e.currentTarget.select();setOpen(true)}}
        onBlur={()=>{setOpen(false);setActive(-1)}}
        onChange={e=>{
          setZone('');setQuery(e.target.value);setOpen(true);setActive(-1);onEdit()
          e.target.setCustomValidity('Choose a timezone from the results.')
        }}
        onKeyDown={e=>{
          if (e.key==='Escape' && open) {e.preventDefault();setOpen(false);setActive(-1)}
          if (e.key==='ArrowDown' || e.key==='ArrowUp') {
            e.preventDefault();setOpen(true)
            setActive(i=>matches.length===0 ? -1 : e.key==='ArrowDown' ? Math.min(matches.length-1,i+1) : i<=0 ? matches.length-1 : i-1)
          }
          if (e.key==='Enter' && open && active>=0) {e.preventDefault();select(matches[active])}
        }} />
      <button type="button" aria-label="Show timezones" disabled={disabled} onMouseDown={e=>e.preventDefault()}
        onClick={()=>{if(open) setOpen(false);else {input.current?.focus();setOpen(true)}}}><ChevronDown size={17} /></button>
      <ul id={id+'-list'} role="listbox" aria-label="Timezones" hidden={!open}>
        {open && matches.map((value,index)=><li key={value} id={optionId(index)} role="option"
          aria-selected={value===zone} className={index===active ? 'highlighted':undefined}
          onMouseDown={e=>e.preventDefault()} onClick={()=>select(value)}>{timezoneLabel(value)}</li>)}
        {open && matches.length===0 && <li role="presentation"><span role="status">No matching timezones.</span></li>}
      </ul>
    </div>
    <input type="hidden" name="zone" value={zone} />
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

export function ServicesFields({services,onEdit}: {services:ProfileService[];onEdit:()=>void}) {
  const { rows,add,remove } = useRows(services)
  return <section className="panel section profile-form" id="business-services">
    <h2>Services</h2>
    {rows.length===0 && <p className="muted">Add the services this business offers. Duration and price are optional.</p>}
    {rows.map(({id,value},index)=><fieldset className="editor-row profile-form" key={id}>
      <legend>Service {index+1}</legend>
      <input type="hidden" name="service-id" value={id} />
      <div className="service-grid">
        <label>Service name<input name={'service-name-'+id} defaultValue={value.name} placeholder="e.g. Interior detailing" maxLength={160} required /></label>
        <label>Duration (minutes)<input name={'service-duration-'+id} type="number" min={1} max={99999} step={1} defaultValue={value.duration_minutes} /></label>
        <label>Price (USD)<input name={'service-price-'+id} type="number" min={0} step="any" inputMode="decimal" defaultValue={value.price_usd} /></label>
      </div>
      <button className="button subtle" type="button" onClick={()=>{remove(id);onEdit()}} aria-label={'Remove service '+(index+1)}><Trash2 size={16} aria-hidden="true" /> Remove</button>
    </fieldset>)}
    <button className="button secondary" type="button" disabled={rows.length>=100} onClick={()=>{add({name:''});onEdit()}}><Plus size={16} aria-hidden="true" /> Add service</button>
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

export function FaqFields({faq,onEdit}: {faq:ProfileFaq[];onEdit:()=>void}) {
  const {rows,add,remove} = useRows(faq)
  return <section className="panel section profile-form">
    <h2>Frequently asked questions</h2>
    {rows.length===0 && <p className="muted">Add approved answers for questions customers often ask.</p>}
    {rows.map(({id,value},index)=><fieldset className="editor-row profile-form" key={id}>
      <legend>FAQ {index+1}</legend>
      <input type="hidden" name="faq-id" value={id} />
      <label>Question<input name={'faq-question-'+id} defaultValue={value.question} placeholder="e.g. Do you accept walk-ins?" maxLength={500} required /></label>
      <label>Answer<textarea name={'faq-answer-'+id} defaultValue={value.answer} maxLength={2000} required /></label>
      <button className="button subtle" type="button" onClick={()=>{remove(id);onEdit()}} aria-label={'Remove FAQ '+(index+1)}><Trash2 size={16} aria-hidden="true" /> Remove</button>
    </fieldset>)}
    <button className="button secondary" type="button" disabled={rows.length>=100} onClick={()=>{add({question:'',answer:''});onEdit()}}><Plus size={16} aria-hidden="true" /> Add FAQ</button>
  </section>
}
