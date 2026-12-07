/* global document, fetch, navigator, window */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import process from 'node:process'
import console from 'node:console'
import { URL } from 'node:url'
import { chromium } from 'playwright-core'
import { createClient } from '@supabase/supabase-js'
import { createServer } from 'vite'

// This suite seeds explicitly fictional records in a disposable local stack.
const config=JSON.parse(execFileSync(process.env.VOICE_SUPABASE_CLI || 'supabase',['status','-o','json'],{
  cwd:process.env.VOICE_SUPABASE_WORKDIR || process.cwd(),encoding:'utf8',
}))
const api=new URL(config.API_URL)
assert(['127.0.0.1','localhost'].includes(api.hostname),'Local Supabase required')
const publicKey=config.PUBLISHABLE_KEY || config.ANON_KEY
const backendKey=config.SECRET_KEY || config.SERVICE_ROLE_KEY
const options={auth:{persistSession:false,autoRefreshToken:false}}
const service=createClient(api.href,backendKey,options)
const agentEndpoint='http://127.0.0.1:8212'
const web='http://localhost:5173'
const demoUI=process.env.VOICE_DEMO_UI ?? 'hardened'
assert(['legacy','hardened'].includes(demoUI),'Unknown demo UI contract')
const legacyDemoUI=demoUI==='legacy'
const screenshots=process.env.VOICE_QA_SCREENSHOTS
process.env.VITE_SUPABASE_URL=api.href
process.env.VITE_SUPABASE_PUBLISHABLE_KEY=publicKey
process.env.VITE_VOICE_QA='true'

async function ok(request) {
  const {data,error}=await request
  if (error) throw new Error(error.message)
  return data
}
async function account(label) {
  const email=label+'-'+randomUUID()+'@example.test'
  const password=randomUUID()
  const {user}=await ok(service.auth.admin.createUser({email,password,email_confirm:true}))
  const client=createClient(api.href,publicKey,options)
  await ok(client.auth.signInWithPassword({email,password}))
  return {id:user.id,email,password,client}
}
async function openPage(browser,user) {
  const context=await browser.newContext({viewport:{width:1440,height:900},permissions:['clipboard-read','clipboard-write']})
  // Forward only this local function route to the real Deno handler. Auth and PostgREST use local Supabase.
  await context.route('**/functions/v1/agent-management',async route=>{
    const request=route.request()
    const response=await fetch(agentEndpoint,{method:request.method(),headers:await request.allHeaders(),body:request.postData() ?? undefined})
    await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()})
  })
  const page=await context.newPage()
  page.setDefaultTimeout(10_000)
  if (user) {
    await page.goto(web+'/login')
    await page.getByLabel('Email',{exact:true}).fill(user.email)
    await page.getByLabel('Password',{exact:true}).fill(user.password)
    await button(page,'Sign in').click()
    await page.waitForURL(url=>url.pathname!=='/login')
  }
  return page
}
const button=(page,name)=>page.getByRole('button',{name,exact:true})
const heading=(page,name)=>page.getByRole('heading',{name,exact:true})
async function capture(page,name) {
  if (screenshots) await page.screenshot({path:screenshots+'/'+name+'.png',fullPage:true,animations:'disabled'})
}
async function fit(page,width) {
  const size=await page.evaluate(()=>({
    viewport:window.innerWidth, content:document.documentElement.scrollWidth,
    main:document.querySelector('.main-content')?.getBoundingClientRect().top,
  }))
  assert(size.content<=size.viewport, new URL(page.url()).pathname+' overflows at '+width+' px')
  if (width<=768 && size.main!==undefined) assert(size.main<245,'Mobile navigation has excessive vertical space')
}
async function verifyAuthRecovery(browser,user) {
  const page=await openPage(browser)
  await page.goto(web+'/reset-password')
  await page.getByText(/This link is expired/).waitFor()
  await page.getByRole('link',{name:'Request a new link'}).click()
  await page.getByLabel('Email',{exact:true}).fill(user.email)
  await button(page,'Send reset link').click()
  await page.getByText(/If an account exists/).waitFor()
  const inbox=new URL(config.MAILPIT_URL || config.INBUCKET_URL || 'http://127.0.0.1:54324')
  assert(['127.0.0.1','localhost'].includes(inbox.hostname),'Local mail inbox required')
  let email
  for(let attempt=0;attempt<24&&!email;attempt++) {
    const result=await fetch(new URL('/api/v1/messages',inbox)).then(response=>response.json())
    const message=result.messages?.find(item=>item.To.some(to=>to.Address===user.email))
    if(message) email=await fetch(new URL('/api/v1/message/'+message.ID,inbox)).then(response=>response.json())
    else await delay(250)
  }
  const recoveryUrl=email?.HTML.match(/href="([^"]*\/verify\?[^"]+)"/)?.[1]?.replaceAll('&amp;','&')
  assert(recoveryUrl,'Expected a recovery link in the local inbox')
  assert(['127.0.0.1','localhost'].includes(new URL(recoveryUrl).hostname),'Local recovery link required')
  const recovery=await page.context().newPage()
  await recovery.goto(recoveryUrl)
  const password=randomUUID()
  await recovery.getByLabel('New password',{exact:true}).fill(password)
  await recovery.getByLabel('Confirm new password').fill(password)
  await button(recovery,'Update password').click()
  await recovery.getByText('Your password has been updated.').waitFor()
  await recovery.goto(recoveryUrl)
  await recovery.getByText(/This link is expired/).waitFor()
  await ok(user.client.auth.signInWithPassword({email:user.email,password}))

  const {properties}=await ok(service.auth.admin.generateLink({type:'magiclink',email:user.email,options:{redirectTo:web+'/login'}}))
  await page.goto(properties.action_link)
  await page.getByText('Business membership required.').waitFor()
}

async function createBusiness(admin,name) {
  return ok(admin.client.rpc('save_profile',{
    target:null, expected_revision:0,business_name:name,zone:'America/Chicago',services:[],hours:{},faq:[],reviewed:true,
  }))
}
async function addReportingFixtures(business,label) {
  const profile=await ok(service.from('business_profiles').select('id').eq('business_id',business).order('revision',{ascending:false}).limit(1).single())
  const agent=await ok(service.from('agents').insert({
    business_id:business,profile_id:profile.id,environment:'production',provider:'dograh',
    provider_account_ref:'local-fictional-'+randomUUID(),provider_agent_ref:'1',status:'active',
  }).select('id,provider_account_ref').single())
  const addCall=(source,outcome,seconds,created)=>ok(service.from('sessions').insert({
    agent_id:agent.id,business_id:business,environment:'production',channel:'browser',provider:'dograh',
    provider_account_ref:agent.provider_account_ref,provider_run_id:randomUUID(),status:'completed',
    data_source:source,outcome,started_at:created,...(seconds!==null && {duration_seconds:seconds}),
  }).select('id').single())
  const started=new Date().toISOString()
  const {id}=await addCall('provider_verified','lead',85,started)
  await addCall('provider_verified','faq',55,started)
  await addCall('browser_observed','unknown',null,started)
  await ok(service.from('leads').insert({business_id:business,session_id:id,contact_name:label+' QA Customer',
    authorization_ref:'fictional-local-fixture',idempotency_key:randomUUID(),qualification:'qualified'}))
  await ok(service.from('call_analyses').insert({business_id:business,session_id:id,environment:'production',
    summary:label+' local QA summary',analysis_source:'human',review_status:'approved'}))
  await ok(service.from('appointment_details').insert({business_id:business,session_id:id,external_ref:randomUUID(),
    service:label+' QA detail appointment',starts_at:started,status:'confirmed'}))
}

async function run() {
  if (screenshots) await mkdir(screenshots,{recursive:true})
  const deno=spawn(process.env.VOICE_DENO || 'deno',[
    'run','--no-lock','--allow-net='+api.host+',127.0.0.1:8212,0.0.0.0:8212',
    '--allow-env','supabase/functions/agent-management/index.ts',
  ],{env:{...process.env,VOICE_QA_EDGE_PORT:'8212',SUPABASE_URL:api.href,SUPABASE_SERVICE_ROLE_KEY:backendKey,
    DOGRAH_MANAGEMENT_MODE:'mock'},stdio:['ignore','ignore','inherit']})
  let startFailure
  deno.on('error',error=>{startFailure=error})
  const server=await createServer({logLevel:'error',server:{host:'127.0.0.1',port:5173,strictPort:true}})
  let browser
  try {
    let ready=false
    for (let attempt=0;attempt<60;attempt++) {
      if (startFailure) throw startFailure
      if (deno.exitCode!==null) throw new Error('Local mock Edge Function exited.')
      try { ready=(await fetch(agentEndpoint,{method:'OPTIONS'})).ok } catch { await delay(250) }
      if (ready) break
    }
    assert(ready,'Local mock Edge Function did not start')
    await server.listen()
    browser=await chromium.launch({executablePath:process.env.VOICE_CHROMIUM, args:['--no-sandbox']})
    const admin=await account('admin')
    const client=await account('client')
    const other=await account('other')
    await ok(service.from('agency_roles').insert({user_id:admin.id,role:'admin'}))
    await verifyAuthRecovery(browser,await account('recovery'))
    assert((await client.client.rpc('admin_business_directory')).error)
    const outsiderToken=(await ok(client.client.auth.getSession())).session.access_token
    assert.equal((await fetch(agentEndpoint,{method:'POST',headers:{Authorization:'Bearer '+outsiderToken},body:'{}'})).status,403)
    assert.equal((await fetch(agentEndpoint,{method:'POST',body:'{}'})).status,401)

    const page=await openPage(browser,admin)
    page.on('dialog',dialog=>{void dialog.accept()})
    await page.goto(web+'/admin/businesses/new')
    await heading(page,'Create business profile').waitFor()
    assert.equal(await page.getByLabel('Business timezone',{exact:true}).inputValue(),'')
    await page.getByLabel('Business name').fill('Clearview Auto Detailing')
    await page.getByRole('link',{name:'Overview',exact:true}).click()
    await button(page,'Stay on this page').waitFor()
    await button(page,'Stay on this page').click()
    await page.getByRole('combobox',{name:'Business timezone'}).fill('central chicago')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await button(page,'Add service').click()
    await page.getByLabel('Service name').fill('Signature detail')
    await page.getByLabel('Duration (minutes)').fill('90')
    await page.getByLabel('Price (USD)').fill('149')
    await page.getByLabel('Monday').fill('9 AM–5 PM')
    await page.getByLabel('Sunday').fill('Closed')
    await button(page,'Add FAQ').click()
    await page.getByLabel('Question').fill('Do you accept walk-ins?')
    await page.getByLabel('Answer').fill('Please call ahead to check availability.')
    await page.getByLabel('I have reviewed this revision').check()
    await button(page,'Save new revision').click()
    await heading(page,'Clearview Auto Detailing').waitFor()
    assert.match(await page.getByRole('combobox',{name:'Business timezone'}).inputValue(),/Chicago/)
    const businessUrl=page.url()
    const business=new URL(businessUrl).pathname.split('/').pop()
    await page.getByText(/Private QA mock ·/).waitFor()
    await capture(page,'profile-desktop')
    await button(page,'Create from template').click()
    await page.getByText(/Workflow \d+ · draft, version 1\./).waitFor()
    await page.getByLabel('Business personality').selectOption('Calm and patient')
    await page.getByLabel('Voice architecture').selectOption('pipeline')
    await button(page,'Save draft').click()
    await page.getByText(/Workflow \d+ · draft, version 1\./).waitFor()
    const original=await page.getByLabel('Workflow',{exact:true}).inputValue()
    const originalMapping=await ok(service.from('agents').select('model_config,instructions').eq('id',original).single())
    assert.equal(originalMapping.model_config.mode,'pipeline')
    assert.match(originalMapping.instructions,/Voice runtime: "simulation"/)
    await button(page,'Duplicate').click()
    await page.waitForFunction(prior=>document.querySelector('select option:checked')!==null && [...document.querySelectorAll('select')].some(select=>select.querySelector(`option[value="${prior}"]`) && select.value!==prior && select.value!==''),original)
    const duplicate=await page.getByRole('combobox',{name:'Workflow',exact:true}).inputValue()
    await button(page,'Publish saved draft').click()
    await page.getByText(/Workflow \d+ · published, version 1\./).waitFor()
    await button(page,'Refresh status').click()
    await page.getByText(/Workflow \d+ · published, version 1\./).waitFor()
    await page.getByRole('link',{name:'Demos',exact:true}).click()
    const picker=page.getByLabel('Published demo agent')
    await picker.selectOption(duplicate)
    await button(page,'Preview profile').click()
    await page.getByText('Administrator preview').waitFor()
    await button(page,'Close preview').click()
    await capture(page,'demos-desktop')
    await page.setViewportSize({width:390,height:844})
    const createButton = button(page,'Create seven-day link')
    if (legacyDemoUI) {
      const request = page.waitForRequest('**/rpc/create_demo_link')
      await createButton.click()
      assert.deepEqual((await request).postDataJSON(),{target:duplicate})
    } else {
      const positions = await createButton.boundingBox()
      const requestIds = []
      const createRoute = '**/rpc/create_demo_link'
      await page.route(createRoute, async route=>{
        requestIds.push(route.request().postDataJSON().request_id)
        if (requestIds.length===1) {
          await delay(200)
          await route.fulfill({status:503,json:{message:'Fictional network failure'}})
        } else await route.continue()
      })
      await createButton.evaluate(element=>{
        element.click()
        element.click()
        element.click()
      })
      await page.getByText('Creating demo link…').waitFor()
      assert.deepEqual(await createButton.boundingBox(),positions)
      await page.getByRole('alert').filter({hasText:'Fictional network failure'}).waitFor()
      assert.equal(requestIds.length,1)
      await createButton.click()
      await page.getByText(/Demo link created/).waitFor()
      assert(requestIds[0])
      assert.deepEqual(requestIds,[requestIds[0],requestIds[0]])
      assert.deepEqual(await createButton.boundingBox(),positions)
      assert(await createButton.isDisabled())
      await page.unroute(createRoute)
    }
    await page.getByText(/Demo link created/).waitFor()
    const demo=await page.getByLabel('New shareable URL').inputValue()
    await button(page,'Copy URL').click()
    await page.getByText('Link copied.').waitFor()
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),demo)
    if (process.env.VOICE_RESTRICTED_QA) {
      await page.getByText(/QA usage controls are restricted/).waitFor()
      assert.equal(await button(page,'Reserve mock session').count(),0)
    } else {
      await button(page,'Reserve mock session').click()
      await page.getByText(/Mock slot reserved until/).waitFor()
      assert.equal(await button(page,'Confirm revocation').count(),0)
      await button(page,'Emergency stop').click()
      await page.getByText(/Mock slot reserved until/).waitFor({state:'hidden'})
      await page.getByText(/Emergency stop active/).waitFor()
      await page.reload()
      await page.getByText(/Emergency stop active/).waitFor()
      assert(await button(page,'Reserve mock session').isDisabled())
      await button(page,'Resume mocks').click()
      await page.getByText(/Mock starts allowed/).waitFor()
      assert(await button(page,'Reserve mock session').isEnabled())
      await button(page,'Reserve mock session').click()
      await page.getByText(/Mock slot reserved until/).waitFor()
      await button(page,'End mock session').click()
      await page.getByText('Mock session allowance exhausted.').waitFor()
      assert(await button(page,'Reserve mock session').isDisabled())
      await picker.selectOption(duplicate)
    }
    const visitor=await openPage(browser)
    await visitor.goto(web+'/demo/'+ '0'.repeat(64))
    await heading(visitor,'Demo unavailable').waitFor()
    await visitor.goto(demo)
    await heading(visitor,'Clearview Auto Detailing').waitFor()
    await visitor.getByText('Fictional QA demo profile').waitFor()
    await visitor.setViewportSize({width:390,height:844})
    await capture(visitor,'demo-mobile')
    await button(page,'Revoke').first().click()
    if (!legacyDemoUI) {
      await button(page,'Keep link').click()
      await visitor.reload()
      await heading(visitor,'Clearview Auto Detailing').waitFor()
      await button(page,'Revoke').first().click()
      await button(page,'Confirm revocation').click()
    }
    await page.getByText('Link revoked.').waitFor()
    await visitor.reload()
    await heading(visitor,'Demo unavailable').waitFor()
    if (!legacyDemoUI && process.env.VOICE_RESTRICTED_QA) await button(page,'Prepare another link').click()
    await button(page,'Create seven-day link').click()
    await page.getByText(/Demo link created/).waitFor()
    await page.setViewportSize({width:1440,height:900})
    const expiring=await page.getByLabel('New shareable URL').inputValue()
    assert.notEqual(expiring,demo)
    await visitor.goto(expiring)
    await heading(visitor,'Clearview Auto Detailing').waitFor()
    const slug=new URL(expiring).pathname.split('/').pop()
    const hit=await ok(service.from('demo_links').update({
      created_at:new Date(Date.now()-8*86400000).toISOString(),
      expires_at:new Date(Date.now()-86400000).toISOString(),
    }).eq('slug_hash',createHash('sha256').update(slug).digest('hex')).select('id'))
    assert.equal(hit.length,1)
    await visitor.reload()
    await heading(visitor,'Demo unavailable').waitFor()
    if (!legacyDemoUI) await button(page,'Prepare another link').click()
    await button(page,'Create seven-day link').click()
    await page.getByText(/Demo link created/).waitFor()
    const activeDemo=await page.getByLabel('New shareable URL').inputValue()

    await page.goto(businessUrl)
    await button(page,'Convert to pilot').click()
    await page.getByText('Business converted to a pilot client.').waitFor()
    await page.getByLabel('Client account email').fill(client.email)
    await button(page,'Assign client access').click()
    await page.getByText('Client membership saved.').waitFor()
    await button(page,'Change to owner').click()
    await button(page,'Change to viewer').waitFor()
    const otherName='Riverside Auto Care '+randomUUID().slice(0,4)
    const otherBusiness=await createBusiness(admin,otherName)
    await ok(admin.client.rpc('convert_prospect',{target:otherBusiness}))
    await ok(admin.client.rpc('admin_set_business_member',{target:otherBusiness,account_email:other.email,member_role:'viewer'}))
    await addReportingFixtures(business,'Clearview')
    await addReportingFixtures(otherBusiness,'Riverside')

    const member=await openPage(browser,client)
    await member.getByText('Call outcomes').waitFor()
    assert.equal(await member.locator('.metric').filter({hasText:'Verified calls'}).locator('dd').innerText(),'2')
    assert.equal((await ok(client.client.from('sessions').select('id').eq('business_id',otherBusiness))).length,0)
    assert((await client.client.rpc('client_report',{target:otherBusiness,from_time:'1970-01-01',to_time:'2100-01-01'})).error)
    await member.goto(web+'/admin')
    await member.getByText('Agency administrator access required.').waitFor()
    await member.goto(web+'/portal/leads')
    await member.getByText('Clearview QA Customer').waitFor()
    assert.equal(await member.getByText('Riverside QA Customer').count(),0)
    await member.goto(web+'/portal/reports')
    await heading(member,'Call outcomes').waitFor()
    await capture(member,'reports-desktop')
    await member.setViewportSize({width:390,height:844})
    await capture(member,'reports-mobile')
    await member.getByLabel('From (UTC)').fill('2000-01-01')
    await member.getByLabel('Through (UTC)').fill('2000-12-31')
    await heading(member,'No verified production calls in this period').waitFor()
    await button(member,'Clear dates').click()
    await heading(member,'Call outcomes').waitFor()

    await button(page,'Archive business').click()
    await page.getByText('Business archived.',{exact:true}).waitFor()
    await page.getByText('The business has a client history.').waitFor({state:'attached'})
    await visitor.goto(activeDemo)
    await heading(visitor,'Demo unavailable').waitFor()
    assert.equal((await ok(client.client.from('businesses').select('id'))).length,0)
    await button(page,'Restore business').click()
    await page.getByText('Business restored.',{exact:true}).waitFor()
    await visitor.reload()
    await heading(visitor,'Clearview Auto Detailing').waitFor()
    await page.getByRole('link',{name:'Overview',exact:true}).click()
    await heading(page,'Agency overview').waitFor()
    await page.getByText('Pilot or active clients',{exact:true}).waitFor()
    await capture(page,'overview-desktop')
    await page.setViewportSize({width:390,height:844})
    await capture(page,'overview-mobile')
    await page.setViewportSize({width:1440,height:900})
    const disposable=await createBusiness(admin,'Disposable QA prospect')
    await page.goto(web+'/admin/businesses/'+disposable)
    await button(page,'Archive business').click()
    await page.getByText('Business archived.',{exact:true}).waitFor()
    await page.getByText('Permanent deletion',{exact:true}).click()
    await page.getByLabel(/Type the exact business name/).fill('wrong')
    assert(await button(page,'Permanently delete business').isDisabled())
    await page.getByLabel(/Type the exact business name/).fill('Disposable QA prospect')
    await button(page,'Permanently delete business').click()
    await page.getByText('Business permanently deleted.',{exact:true}).waitFor()
    await page.getByLabel('Search businesses').fill(otherName)
    await page.getByText('1 result',{exact:true}).waitFor()
    await page.getByLabel('Client status',{exact:true}).selectOption('active')
    await heading(page,'No matching businesses').waitFor()
    await page.getByLabel('Client status',{exact:true}).selectOption('')
    await page.getByLabel('Search businesses').clear()
    await capture(page,'directory-desktop')

    const viewports=[320,360,390,430,768,1024,1440]
    for(const width of viewports) {
      await page.setViewportSize({width,height:900})
      for(const [route,title,loaded] of [
        ['/admin','Agency overview','Pilot or active clients'],['/admin/businesses','Businesses','Profile · reviewed'],
        ['/admin/businesses/'+business,'Clearview Auto Detailing','Workflow management'],
        ['/admin/demos','Personalized demos','Revoke'],
      ]) {
        await page.goto(web+route)
        await heading(page,title).waitFor()
        await page.getByText(loaded,{exact:true}).first().waitFor()
        await fit(page,width)
      }
      await member.setViewportSize({width,height:900})
      for(const section of ['','calls','leads','appointments','reports']) {
        await member.goto(web+'/portal'+(section ? '/'+section:''))
        await heading(member,'Client portal').waitFor()
        const visible={
          '':'Call outcomes',calls:'Clearview local QA summary',leads:'Clearview QA Customer',
          appointments:'Clearview QA detail appointment',reports:'Call outcomes',
        }
        await member.getByText(visible[section],{exact:true}).first().waitFor()
        await fit(member,width)
      }
      await visitor.setViewportSize({width,height:900})
      await visitor.goto(activeDemo)
      await heading(visitor,'Clearview Auto Detailing').waitFor()
      await fit(visitor,width)
    }

    const [verifiedCall]=await ok(service.from('sessions').select('id').eq('business_id',business).eq('data_source','provider_verified').limit(1))
    await ok(service.from('leads').insert(Array.from({length:20},(_,index)=>({
      business_id:business,session_id:verifiedCall.id,contact_name:'QA pagination lead '+index,
      authorization_ref:'fictional-local-fixture',idempotency_key:randomUUID(),
    }))))
    await member.goto(web+'/portal/leads')
    await button(member,'Next').click()
    await member.getByText('Page 2',{exact:true}).waitFor()
    assert(await button(member,'Next').isDisabled())
    await button(member,'Previous').click()
    await member.getByText('Page 1',{exact:true}).waitFor()

    const createRequest = {target:duplicate,request_id:randomUUID()}
    const anonymous = createClient(api.href,publicKey,options)
    for (const caller of [anonymous, client.client]) {
      assert.equal((await caller.rpc('create_demo_link',createRequest)).error?.code,'42501')
    }
    const before = await ok(admin.client.rpc('admin_demo_catalog'))
    assert((await admin.client.rpc('create_demo_link',{...createRequest,target:randomUUID()})).error)
    const tokens = await Promise.all([0,1,2].map(()=>ok(admin.client.rpc('create_demo_link',createRequest))))
    const [winner] = tokens.filter(Boolean)
    assert.equal(tokens.filter(Boolean).length,1)
    assert.equal(await ok(admin.client.rpc('create_demo_link',createRequest)),null)
    const after = await ok(admin.client.rpc('admin_demo_catalog'))
    assert.equal(after.links.length,before.links.length+1)
    const newLink = after.links.find(item=>!before.links.some(prior=>prior.id===item.id))
    assert((await service.from('demo_snapshots').update({business_name:'Unapproved'}).eq('demo_link_id',newLink.id)).error)
    assert.equal((await ok(anonymous.rpc('resolve_demo_link',{slug:winner}))).name,'Clearview Auto Detailing')
    console.log('PostgREST creation deduplication, replay, authorization and snapshot checks passed.')

    if (!process.env.VOICE_RESTRICTED_QA) {
      await page.route('**/rpc/admin_demo_usage',route=>route.fulfill({
        status:403,json:{code:'42501',message:'permission denied'},headers:{'access-control-allow-origin':'*'},
      }))
    }
    await page.goto(web+'/admin/demos')
    await page.getByText(/QA usage controls are restricted/).waitFor()
    assert(await button(page,'Revoke').first().isVisible())

    await page.goto(businessUrl)
    await button(page,'Revoke access').click()
    await page.getByText('Client access revoked.').waitFor()
    await member.reload()
    await member.getByText('Business membership required.').waitFor()
    console.log('Passed local browser QA for administrator, member and anonymous flows at '+viewports.join(', ')+' px.')
  } finally {
    if(browser) await browser.close()
    await server.close()
    deno.kill()
  }
}
run().catch(error=>{console.error(error);process.exitCode=1})
