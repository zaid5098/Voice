import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const db = new PGlite()
const admin = randomUUID()
const outsider = randomUUID()
const tenants = [0, 1].map(() => ({
  id: randomUUID(), user: randomUUID(), profile: randomUUID(), agent: randomUUID(), verified: randomUUID(),
}))
const save = 'SELECT save_profile($1,$2,$3,$4,$5,$6,$7,$8) AS id'
const input = ['Test shop', 'America/Chicago', '[{"name":"Detailing"}]', '{"mon":"9–5"}', '[]', true]

async function asUser(id: string) {
  await db.exec('RESET ROLE; SET ROLE authenticated')
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [id])
}

beforeAll(async () => {
  // Supply the Supabase role and Auth contracts in a fresh PostgreSQL instance.
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,deleted_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated;`)
  const dir = 'supabase/migrations/'
  for (const file of readdirSync(dir).filter(name => name.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(dir + file, 'utf8'))
  }
  for (const id of [admin, outsider, ...tenants.map(t => t.user)]) await db.query('INSERT INTO auth.users VALUES ($1)', [id])
  await db.query("INSERT INTO agency_roles(user_id,role) VALUES ($1,'admin')", [admin])
  for (const t of tenants) {
    await db.query("INSERT INTO businesses(id,name,client_status) VALUES ($1,'Fixture','active')", [t.id])
    await db.query("INSERT INTO business_members(business_id,user_id,role) VALUES ($1,$2,'owner')", [t.id,t.user])
    await db.query("INSERT INTO business_profiles(id,business_id,revision,timezone) VALUES ($1,$2,1,'UTC')", [t.profile,t.id])
    await db.query(`INSERT INTO agents(id,business_id,profile_id,environment,provider,provider_account_ref,provider_agent_ref)
      VALUES ($1,$2,$3,'production','dograh','test',$4)`, [t.agent,t.id,t.profile,String(tenants.indexOf(t)+1)])
    const demoAgent = randomUUID()
    const link = randomUUID()
    await db.query("INSERT INTO agents(id,business_id,profile_id,environment) VALUES ($1,$2,$3,'demo')", [demoAgent,t.id,t.profile])
    await db.query('INSERT INTO demo_links(id,business_id,agent_id,slug_hash) VALUES ($1,$2,$3,$4)',
      [link,t.id,demoAgent, String(tenants.indexOf(t)).repeat(64)])
    await db.query("INSERT INTO demo_snapshots(demo_link_id,business_id,business_name,timezone) VALUES ($1,$2,'Fixture','UTC')",
      [link,t.id])
    await db.query(`INSERT INTO sessions(business_id,agent_id,demo_link_id,environment,channel,data_source)
      VALUES ($1,$2,$3,'demo','browser','synthetic')`,[t.id,demoAgent,link])
    for (const source of ['provider_verified','browser_observed']) {
      const session = source === 'provider_verified' ? t.verified : randomUUID()
      await db.query(`INSERT INTO sessions(id,business_id,agent_id,environment,channel,provider,provider_account_ref,provider_run_id,data_source)
        VALUES ($1,$2,$3,'production','browser','dograh','test',$4,$5)`, [session,t.id,t.agent,randomUUID(),source])
      await db.query(`INSERT INTO leads(business_id,session_id,authorization_ref,idempotency_key)
        VALUES ($1,$2,'test',$3)`, [t.id,session,session])
      for (const [revision,status] of [[1,'approved'],[2,'unreviewed']]) {
        await db.query(`INSERT INTO call_analyses(business_id,session_id,environment,summary,analysis_source,revision,review_status)
          VALUES ($1,$2,'production','fixture','human',$3,$4)`, [t.id,session,revision,status])
      }
    }
  }
}, 60000)

afterAll(async () => { await db.close() })

describe('migration and database authorization', () => {
  it('enforces anonymous grants on private data and RPCs', async () => {
    await db.exec('RESET ROLE; SET ROLE anon')
    for (const query of ['SELECT id FROM businesses','SELECT * FROM agency_roles','SELECT admin_businesses()']) {
      await expect(db.query(query)).rejects.toMatchObject({ code: '42501' })
    }
  })

  for (const [index, t] of tenants.entries()) {
    it('isolates member ' + (index+1) + ' and excludes unverified or unreviewed rows', async () => {
      await asUser(t.user)
      for (const [table, column, expected] of [
        ['businesses','id',t.id], ['sessions','id',t.verified], ['leads','session_id',t.verified],
        ['call_analyses','session_id',t.verified],
      ]) {
        expect((await db.query(`SELECT ${column} AS id FROM ${table}`)).rows).toEqual([{ id: expected }])
      }
      for (const sql of ['SELECT provider_run_id FROM sessions','SELECT * FROM agents',
        "UPDATE businesses SET name='new'",'DELETE FROM business_members','SELECT admin_businesses()']) {
        await expect(db.query(sql)).rejects.toMatchObject({ code: '42501' })
      }
      await expect(db.query(save, [t.id,1,...input])).rejects.toMatchObject({ code: '42501' })
    })
  }

  it('denies unknown members and checks revocation on the next read', async () => {
    await asUser(outsider)
    expect((await db.query('SELECT id FROM businesses')).rows).toEqual([])
    await db.exec('RESET ROLE')
    await db.query('DELETE FROM business_members WHERE user_id=$1',[tenants[0].user])
    await asUser(tenants[0].user)
    expect((await db.query('SELECT id FROM sessions')).rows).toEqual([])
  })

  it('keeps published snapshots immutable', async () => {
    await db.exec('RESET ROLE')
    await expect(db.exec("UPDATE demo_snapshots SET business_name='Revised'")).rejects.toThrow(/cannot be updated/)
  })

  it('enforces the link quota, duration and expiry ceilings', async () => {
    await db.exec('RESET ROLE')
    for (const change of ['max_sessions=3', 'max_session_seconds=121', "expires_at=created_at + interval '8 days'"]) {
      await expect(db.exec('UPDATE demo_links SET ' + change)).rejects.toMatchObject({ code: '23514' })
    }
  })

  it('rejects cross-tenant foreign keys and mismatched provider accounts', async () => {
    await db.exec('RESET ROLE')
    await expect(db.query("INSERT INTO agents(business_id,profile_id,environment) VALUES ($1,$2,'demo')",
      [tenants[0].id,tenants[1].profile])).rejects.toMatchObject({ code:'23503' })
    await expect(db.query("UPDATE sessions SET provider_account_ref='other' WHERE id=$1",[tenants[0].verified]))
      .rejects.toMatchObject({ code:'23503' })
  })

  it('creates, reads, revises and retires profiles with optimistic concurrency', async () => {
    await asUser(admin)
    expect((await db.query('SELECT workspace_is_admin() AS admin')).rows).toEqual([{admin:true}])
    const {rows:[{id}]} = await db.query<{id:string}>(save,[null,0,...input])
    await db.query(save,[id,1,...input])
    await expect(db.query(save,[id,1,...input])).rejects.toThrow(/changed/)
    await db.query('SELECT retire_profile($1,2)',[id])
    const {rows:[{statuses}]} = await db.query<{statuses:string[]}>(
      "SELECT ARRAY(SELECT p->>'status' FROM jsonb_array_elements(admin_profile($1)->'profiles') p) AS statuses",[id])
    expect(statuses).toEqual(['retired','reviewed','reviewed'])
    await expect(db.query(save,[id,2,...input])).rejects.toThrow(/changed/)
    await expect(db.query(save,[id,3,'Shop','Invalid/Zone','[]','{}','[]',true])).rejects.toThrow(/Invalid profile/)
    await expect(db.query(save,[id,3,'Shop','UTC','[{"price_usd":-1}]','{}','[]',true])).rejects.toThrow(/Invalid service/)
  })
})

describe('workflow management authorization and operation journal', () => {
  const target = tenants[1]
  const cmd = {business:target.id,environment:'demo',action:'create',key:randomUUID(),provider:'dograh_mock',account:'local'}
  const begin = (actor: string, command: object) => db.query<{value:{state:string;result:{agent:string}}}>(
    'SELECT begin_workflow_operation($1,$2) AS value',[actor,JSON.stringify(command)])

  it('denies direct browser reservation and rejects non-admin actors at the backend', async () => {
    await asUser(admin)
    await expect(begin(admin,cmd)).rejects.toMatchObject({code:'42501'})
    await db.exec('RESET ROLE; SET ROLE service_role')
    await expect(begin(outsider,cmd)).rejects.toMatchObject({code:'42501'})
  })

  it('serializes changes, replays confirmed results and isolates environment, business and provider', async () => {
    await db.exec('RESET ROLE')
    await db.query("UPDATE business_profiles SET status='reviewed',reviewed_at=now() WHERE id=$1",[target.profile])
    await db.exec('SET ROLE service_role')
    expect((await begin(admin,cmd)).rows[0].value.state).toBe('reserved')
    expect((await begin(admin,cmd)).rows[0].value.state).toBe('pending')
    await expect(begin(admin,{...cmd,key:randomUUID()})).rejects.toThrow(/reconciliation/)
    await expect(begin(admin,{...cmd,environment:'production'})).rejects.toThrow(/key already used/)
    const result = {id:234,workflow_uuid:randomUUID(),version_status:'draft',version_number:1}
    await db.query('SELECT finish_workflow_operation($1,$2,$3,$4,$5)',[cmd.key,target.profile,
      JSON.stringify(result),'test',JSON.stringify({mode:'realtime',personality:'Calm and patient'})])
    const replay = (await begin(admin,cmd)).rows[0].value
    expect(replay.state).toBe('done')
    expect((await db.query('SELECT voice_personality FROM businesses WHERE id=$1',[target.id])).rows)
      .toEqual([{voice_personality:'Calm and patient'}])
    for (const changes of [{environment:'production'}, {provider:'dograh'}, {account:'other'}, {business:tenants[0].id}]) {
      await expect(begin(admin,{...cmd,action:'update',agent:replay.result.agent,key:randomUUID(),...changes})).rejects.toThrow()
    }
    await expect(begin(admin,{...cmd,action:'link',workflow:234,key:randomUUID()})).rejects.toThrow(/already mapped/)
    const next = {...cmd,action:'publish',key:randomUUID(),agent:replay.result.agent}
    await begin(admin,next)
    await db.query("UPDATE workflow_operations SET state='uncertain' WHERE id=$1",[next.key])
    await expect(begin(admin,{...next,key:randomUUID()})).rejects.toThrow(/reconciliation/)
    expect((await begin(admin,next)).rows[0].value.state).toBe('uncertain')
  })
})

it('creates isolated immutable demo snapshots and resolves only valid public slugs', async () => {
  await db.exec('RESET ROLE')
  await db.exec("UPDATE workflow_operations SET state='failed' WHERE state='uncertain'")
  const demoAgents: string[] = []
  for (const [index, tenant] of tenants.entries()) {
    await db.query("UPDATE business_profiles SET status='reviewed',reviewed_at=now() WHERE id=$1",[tenant.profile])
    await db.query('UPDATE businesses SET name=$2 WHERE id=$1',[tenant.id,'Business '+index])
    const agent = randomUUID()
    demoAgents.push(agent)
    await db.query(`INSERT INTO agents(id,business_id,profile_id,environment,provider,provider_account_ref,provider_agent_ref,
      provider_workflow_uuid,provider_published_revision) VALUES ($1,$2,$3,'demo','dograh','test',$4,$5,'1')`,
      [agent,tenant.id,tenant.profile,String(index+301),randomUUID()])
  }
  const create = 'SELECT create_demo_link($1) AS slug'
  await asUser(outsider)
  await expect(db.query(create,[demoAgents[0]])).rejects.toMatchObject({code:'42501'})
  await asUser(admin)
  await expect(db.query(create,[tenants[1].agent])).rejects.toThrow(/published demo agent/)
  await expect(db.query('SELECT attach_demo_widget($1,$2)',[demoAgents[0],'https://example.test/script.js']))
    .rejects.toMatchObject({code:'42501'})
  const slugs = []
  for (const agent of [...demoAgents,demoAgents[1]]) {
    slugs.push((await db.query<{slug:string}>(create,[agent])).rows[0].slug)
  }
  expect(new Set(slugs).size).toBe(3)
  await db.exec('RESET ROLE')
  await db.query("UPDATE businesses SET name='Changed' WHERE id=$1",[tenants[0].id])
  await db.query(`UPDATE demo_links SET created_at=now()-interval '8 days',expires_at=now()-interval '1 day'
    WHERE slug_hash=encode(sha256(convert_to($1,'UTF8')),'hex')`,[slugs[2]])
  const {rows:[{id}]} = await db.query<{id:string}>(
    "SELECT id FROM demo_links WHERE slug_hash=encode(sha256(convert_to($1,'UTF8')),'hex')",[slugs[1]])
  await asUser(admin)
  const denied = await db.query<{result:{error:string}}>("SELECT admin_demo_usage('start',$1,$2) AS result",[id,randomUUID()])
  expect(denied.rows[0].result.error).toBe('Mock demo link unavailable')
  await db.exec('RESET ROLE')

  const resolve = (slug: string) => db.query<{demo:Record<string,unknown>|null}>('SELECT resolve_demo_link($1) AS demo',[slug])
  await db.exec('SET ROLE anon')
  await expect(db.query(create,[demoAgents[0]])).rejects.toMatchObject({code:'42501'})
  await expect(db.query('SELECT admin_demo_preview($1)',[demoAgents[0]])).rejects.toMatchObject({code:'42501'})
  const {rows:[{demo}]} = await resolve(slugs[0])
  expect(demo?.name).toBe('Business 0')
  expect(Object.keys(demo!)).toEqual(expect.arrayContaining(['name','agent','services','hours','faq','timezone','expiresAt','mock']))
  expect(Object.keys(demo!)).toHaveLength(8)
  expect((await resolve(slugs[1])).rows[0].demo?.name).toBe('Business 1')
  expect((await resolve(slugs[2])).rows[0].demo).toBeNull()
  expect((await resolve('unknown')).rows[0].demo).toBeNull()
  await asUser(admin)
  const {rows:[{preview}]} = await db.query<{preview:Record<string,unknown>}>('SELECT admin_demo_preview($1) AS preview',[demoAgents[1]])
  expect(preview.name).toBe('Business 1')
  expect(preview).not.toHaveProperty('slug')
  await db.query('SELECT admin_set_business_archived($1,true)',[tenants[1].id])
  expect((await resolve(slugs[1])).rows[0].demo).toBeNull()
  await db.query('SELECT admin_set_business_archived($1,false)',[tenants[1].id])
  expect((await resolve(slugs[1])).rows[0].demo?.name).toBe('Business 1')
  await db.query('SELECT revoke_demo_link($1)',[id])
  expect((await resolve(slugs[1])).rows[0].demo).toBeNull()
})

it('reserves one project-wide slot, reconciles uncertain usage, and fails closed on revocation and budget exhaustion', async () => {
  await db.exec('RESET ROLE')
  const ids: string[] = []
  for (const [index, tenant] of tenants.entries()) {
    const agent = randomUUID()
    await db.query(`INSERT INTO agents(id,business_id,profile_id,environment,provider,provider_account_ref,provider_agent_ref,
      provider_workflow_uuid,provider_published_revision) VALUES ($1,$2,$3,'demo','dograh_mock','test',$4,$5,'1')`,
      [agent,tenant.id,tenant.profile,String(index+501),randomUUID()])
    for (const offset of [0,1]) {
      const id=randomUUID()
      ids.push(id)
      await db.query('INSERT INTO demo_links(id,business_id,agent_id,slug_hash) VALUES ($1,$2,$3,$4)',
        [id,tenant.id,agent,String(index*2+offset+5).repeat(64)])
      await db.query("INSERT INTO demo_snapshots(demo_link_id,business_id,business_name,timezone) VALUES ($1,$2,'Fixture','UTC')",[id,tenant.id])
    }
  }
  type Usage = {error?:string; active:{id:string;state:string}|null; reservedPaise:number; spentPaise:number; sessions:number; requestState:string}
  async function usage(action:string, link:string|null=null, key:string|null=null) {
    return (await db.query<{result:Usage}>('SELECT admin_demo_usage($1,$2,$3) AS result',[action,link,key])).rows[0].result
  }
  await asUser(outsider)
  await expect(usage('start',ids[0],randomUUID())).rejects.toMatchObject({code:'42501'})
  await asUser(admin)
  const keys = [randomUUID(),randomUUID()]
  const parallel = await Promise.all(keys.map((key,i)=>usage('start',ids[i],key)))
  const winner = parallel.findIndex(r=>!r.error)
  expect(parallel.filter(r=>!r.error)).toHaveLength(1)
  const key=keys[winner]
  const link=ids[winner]
  expect((await usage('start',link,key)).reservedPaise).toBe(12000)
  expect((await usage('start',ids[2],key)).error).toMatch(/already used/)
  const settle = 'SELECT reconcile_demo_usage($1,$2,$3,$4)'
  await expect(db.query(settle,[key,'uncertain',null,null])).rejects.toMatchObject({code:'42501'})
  await db.exec('RESET ROLE; SET ROLE service_role')
  await db.query(settle,[key,'uncertain',null,null])
  await asUser(admin)
  expect((await usage('stop_all')).active?.state).toBe('uncertain')
  expect((await usage('start',ids[2],randomUUID())).error).toMatch(/stopped/)
  await usage('resume_mock')
  expect((await usage('start',ids[2],randomUUID())).error).toMatch(/reconciliation/)
  await db.exec('RESET ROLE; SET ROLE service_role')
  await db.query(settle,[key,'settled',12000,120])
  await db.query(settle,[key,'settled',12000,120])
  await asUser(admin)
  const second=randomUUID()
  await usage('start',link,second)
  await db.exec('RESET ROLE')
  await db.query("UPDATE app_private.demo_usage SET started_at=started_at-interval '121 seconds',deadline=deadline-interval '121 seconds' WHERE id=$1",[second])
  await asUser(admin)
  expect((await usage('status')).active).toBeNull()
  expect((await usage('status')).spentPaise).toBe(24000)
  expect((await usage('start',link,second)).requestState).toBe('settled')
  expect((await usage('start',link,randomUUID())).error).toMatch(/session limit/)
  const third=randomUUID()
  await usage('start',ids[2],third)
  await db.query('SELECT revoke_demo_link($1)',[ids[2]])
  expect((await usage('status')).active).toBeNull()
  expect((await usage('start',ids[2],randomUUID())).error).toMatch(/unavailable/)
  await db.exec('RESET ROLE')
  await db.query("UPDATE demo_links SET created_at=now()-interval '8 days',expires_at=now()-interval '1 day' WHERE id=$1",[ids[1-winner]])
  await asUser(admin)
  expect((await usage('start',ids[1-winner],randomUUID())).error).toMatch(/unavailable/)
  const last = randomUUID()
  expect((await usage('start',ids[3],last)).reservedPaise).toBe(12000)
  await db.exec('RESET ROLE; SET ROLE service_role')
  await db.query(settle,[last,'settled',15000,120])
  await asUser(admin)
  expect((await usage('start',ids[3],randomUUID())).error).toMatch(/budget/)
  await db.exec('RESET ROLE; SET ROLE anon')
  await expect(usage('start',ids[3],randomUUID())).rejects.toMatchObject({code:'42501'})
})

it('restricts conversion, appointments and report totals to their authorized paths', async () => {
  await asUser(admin)
  const {rows:[{id}]} = await db.query<{id:string}>(save,[null,0,...input])
  await asUser(outsider)
  await expect(db.query('SELECT convert_prospect($1)',[id])).rejects.toMatchObject({code:'42501'})
  await asUser(admin)
  await db.query('SELECT convert_prospect($1)',[id])
  await db.query('SELECT convert_prospect($1)',[id])
  await db.exec('RESET ROLE')
  expect((await db.query('SELECT prospect_status,client_status FROM businesses WHERE id=$1',[id])).rows)
    .toEqual([{prospect_status:'converted',client_status:'pilot'}])
  expect((await db.query('SELECT count(*)::integer AS n FROM agents WHERE business_id=$1',[id])).rows).toEqual([{n:0}])
  const tenant=tenants[1]
  const appoint="INSERT INTO appointment_details(business_id,session_id,external_ref,service,starts_at,status) VALUES ($1,$2,$3,'Detail',now(),'confirmed')"
  await db.query(appoint,[tenant.id,tenant.verified,'test-record'])
  await expect(db.query(appoint,[tenants[0].id,tenant.verified,'wrong-tenant'])).rejects.toMatchObject({code:'23503'})
  const mockAgent=randomUUID()
  await db.query(`INSERT INTO agents(id,business_id,profile_id,environment,provider,provider_account_ref,provider_agent_ref)
    VALUES ($1,$2,$3,'production','dograh_mock','fixture','601')`,[mockAgent,tenant.id,tenant.profile])
  await db.query(`INSERT INTO sessions(business_id,agent_id,environment,channel,provider,provider_account_ref,provider_run_id,data_source)
    VALUES ($1,$2,'production','browser','dograh_mock','fixture','mock','provider_verified')`,[tenant.id,mockAgent])
  const report="SELECT client_report($1,'2000-01-01','2100-01-01') AS report"
  await asUser(tenant.user)
  expect((await db.query(report,[tenant.id])).rows).toEqual([{report:{
    calls:1,measuredCalls:0,seconds:null,leads:1,appointments:1,outcomes:{unknown:1},
  }}])
  expect((await db.query('SELECT service FROM appointment_details')).rows).toEqual([{service:'Detail'}])
  await expect(db.query('SELECT external_ref FROM appointment_details')).rejects.toMatchObject({code:'42501'})
  await expect(db.query(report,[tenants[0].id])).rejects.toMatchObject({code:'42501'})
  await expect(db.query('SELECT admin_production_usage($1)',[tenant.id])).rejects.toMatchObject({code:'42501'})
  await asUser(outsider)
  expect((await db.query('SELECT service FROM appointment_details')).rows).toEqual([])
})

it('ingests matching completed runs once and rejects a replay with a different mapping', async () => {
  const tenant=tenants[1]
  const ingest="SELECT ingest_dograh_run('test',$1,'987654',now(),42) AS inserted"
  await asUser(tenant.user)
  await expect(db.query(ingest,['2'])).rejects.toMatchObject({code:'42501'})
  await db.exec('RESET ROLE')
  await db.query("UPDATE agents SET status='active' WHERE id IN ($1,$2)",[tenants[0].agent,tenant.agent])
  await db.exec('SET ROLE service_role')
  expect((await db.query(ingest,['2'])).rows).toEqual([{inserted:true}])
  expect((await db.query(ingest,['2'])).rows).toEqual([{inserted:false}])
  await expect(db.query(ingest,['1'])).rejects.toThrow(/mapping mismatch/i)
  await asUser(tenant.user)
  expect((await db.query("SELECT duration_seconds FROM sessions WHERE duration_seconds=42")).rows).toEqual([{duration_seconds:42}])
})

it('keeps a browser-observed run and its dependent records private on a webhook collision', async () => {
  const tenant = tenants[1]
  await db.exec('RESET ROLE')
  await db.query("UPDATE agents SET status='active' WHERE id=$1", [tenant.agent])
  const { rows: [observed] } = await db.query<{id:string}>(`UPDATE sessions SET provider_run_id='765432'
    WHERE business_id=$1 AND data_source='browser_observed' RETURNING id`, [tenant.id])
  await db.exec('SET ROLE service_role')
  await expect(db.query("SELECT ingest_dograh_run('test','2','765432',now(),NULL)")).rejects.toThrow(/source conflict/)
  await asUser(tenant.user)
  expect((await db.query('SELECT id FROM sessions WHERE id=$1',[observed.id])).rows).toEqual([])
  expect((await db.query('SELECT id FROM leads WHERE session_id=$1',[observed.id])).rows).toEqual([])
})

it('guards directory and membership changes, scopes access, and audits role changes', async () => {
  const target=tenants[1].id
  const assign="SELECT admin_set_business_member($1,'new-client@example.test',$2)"
  await db.exec('RESET ROLE')
  await db.query("UPDATE auth.users SET email='new-client@example.test',email_confirmed_at=now() WHERE id=$1",[outsider])
  await asUser(tenants[1].user)
  for (const [sql,args] of [
    ['SELECT admin_business_directory()',[]], ['SELECT admin_business_access($1)',[target]],
    [assign,[target,'owner']], ['SELECT admin_set_business_archived($1,true)',[target]],
    ["SELECT admin_delete_business($1,'Fixture')",[target]],
  ] as const) await expect(db.query(sql,[...args])).rejects.toMatchObject({code:'42501'})
  await asUser(admin)
  await expect(db.query(assign,[target,'admin'])).rejects.toThrow(/client role/i)
  await db.query(assign,[target,'owner'])
  await db.query(assign,[target,'viewer'])
  await asUser(outsider)
  expect((await db.query('SELECT id FROM businesses')).rows).toEqual([{id:target}])
  expect((await db.query('SELECT role FROM business_members')).rows).toEqual([{role:'viewer'}])
  await asUser(admin)
  await db.query('SELECT admin_set_business_member($1,NULL,NULL,$2)',[target,outsider])
  await asUser(outsider)
  expect((await db.query('SELECT id FROM businesses')).rows).toEqual([])
  await db.exec('RESET ROLE')
  expect((await db.query("SELECT count(*)::integer AS count FROM audit_events WHERE business_id=$1 AND action IN ('set_client_access','revoke_client_access')",[target])).rows)
    .toEqual([{count:3}])
})

it('archives reversibly and permanently deletes only an archived dependency-free prospect', async () => {
  const tenant=tenants[1]
  const archive='SELECT admin_set_business_archived($1,$2)'
  const remove='SELECT admin_delete_business($1,$2)'
  await asUser(admin)
  await db.query(archive,[tenant.id,true])
  await expect(db.query(remove,[tenant.id,'Business 1'])).rejects.toThrow(/client history/)
  await asUser(tenant.user)
  expect((await db.query('SELECT id FROM sessions')).rows).toEqual([])
  await asUser(admin)
  await db.query(archive,[tenant.id,false])
  await asUser(tenant.user)
  expect((await db.query('SELECT id FROM sessions')).rows.length).toBeGreaterThan(0)
  await asUser(admin)
  const {rows:[{id}]}=await db.query<{id:string}>(save,[null,0,...input])
  await expect(db.query(remove,[id,'Test shop'])).rejects.toThrow(/archive this business/i)
  await db.query(archive,[id,true])
  await expect(db.query(remove,[id,'wrong'])).rejects.toThrow(/exact business name/)
  await db.query(remove,[id,'Test shop'])
  await db.exec('RESET ROLE')
  expect((await db.query('SELECT id FROM businesses WHERE id=$1',[id])).rows).toEqual([])
  expect((await db.query("SELECT action FROM audit_events WHERE metadata->>'deleted_business_id'=$1 ORDER BY action",[id])).rows)
    .toEqual(['archive_business','delete_business','save_profile'].map(action=>({action})))
})

it('links a reviewed Cloud workflow once and denies stale profiles and duplicate UUIDs', async () => {
  await db.exec('RESET ROLE')
  const business = randomUUID()
  const profile = randomUUID()
  const stableUuid = randomUUID()
  const configuration = randomUUID()
  await db.query("INSERT INTO businesses(id,name) VALUES ($1,'Fictional Detailer')",[business])
  await db.query("INSERT INTO business_profiles(id,business_id,revision,timezone,status,reviewed_at) VALUES ($1,$2,1,'UTC','reviewed',now())",[profile,business])
  const command = {business,environment:'demo',provider:'dograh',account:'7',action:'link',workflow:409,key:randomUUID()}
  const confirmed = {id:409,workflow_uuid:stableUuid,version_status:'published',version_number:2}
  const settings = {definition:495,configuration,modelRevision:3,mode:'realtime'}
  const begin = (c: typeof command) => db.query<{value:{state:string}}>(
    'SELECT begin_workflow_operation($1,$2) AS value',[admin,JSON.stringify(c)])
  const finish = (c: typeof command, workflow = confirmed) => db.query(
    'SELECT finish_dograh_link($1,$2,$3,$4)',[c.key,profile,JSON.stringify(workflow),JSON.stringify(settings)])
  await asUser(admin)
  await expect(finish(command)).rejects.toMatchObject({code:'42501'})
  await db.exec('RESET ROLE; SET ROLE service_role')
  expect((await begin(command)).rows[0].value.state).toBe('reserved')
  await expect(finish(command,{...confirmed,id:411})).rejects.toThrow(/approval mismatch/)
  await finish(command)
  expect((await begin(command)).rows[0].value.state).toBe('done')
  await expect(begin({...command,key:randomUUID(),environment:'production'})).rejects.toThrow(/already mapped/)
  const duplicate = {...command,key:randomUUID(),workflow:410}
  await begin(duplicate)
  await expect(finish(duplicate,{...confirmed,id:410})).rejects.toMatchObject({code:'23505'})
  await db.exec('RESET ROLE')
  await db.query("INSERT INTO business_profiles(business_id,revision,timezone,status,reviewed_at) VALUES ($1,2,'UTC','reviewed',now())",[business])
  await db.exec('SET ROLE service_role')
  await expect(finish(duplicate,{...confirmed,id:410})).rejects.toThrow(/no longer current/)
  await db.exec('RESET ROLE')
})

it('binds Cloud run reconciliation to the active tenant and release, and updates one charge on replay', async () => {
  await db.exec('RESET ROLE')
  const tenant = tenants[1]
  const workflow = randomUUID()
  const configuration = randomUUID()
  await db.query(`UPDATE agents SET provider_workflow_uuid=$1, provider_published_revision='2',
    model_config=$2::jsonb, status='active' WHERE id=$3`,[workflow,JSON.stringify({definition:17,configuration,modelRevision:3}),tenant.agent])
  const args = ['test','2',workflow,tenant.id,tenant.profile,'2',17,configuration,3,'38491','2026-12-04T00:00:00Z',
    '2026-12-03T00:00:00Z',42,'faq',null,null,null,null]
  const ingest = (...values: unknown[]) => db.query('SELECT ingest_dograh_cloud_run('+args.map((_,i)=>'$'+(i+1)).join(',')+') AS inserted',values)
  await asUser(tenant.user)
  await expect(ingest(...args)).rejects.toMatchObject({code:'42501'})
  await db.exec('RESET ROLE; SET ROLE service_role')
  const change = (...overrides: [number,unknown][]) => {
    const updated: unknown[] = [...args]
    for (const [index,value] of overrides) updated[index] = value
    return updated
  }
  await expect(ingest(...change([3,tenants[0].id]))).rejects.toThrow()
  await expect(ingest(...change([6,18]))).rejects.toThrow()
  await expect(ingest(...change([13,'booked']))).rejects.toThrow(/Invalid approved run metadata/)
  expect((await ingest(...args)).rows).toEqual([{inserted:true}])
  const analysis = JSON.stringify({summary:'Asked about detailing prices.',intent:'pricing'})
  await expect(ingest(...change([16,analysis]))).rejects.toThrow('unauthorized call analysis')
  const withAnalysis = change([14,43],[15,0.02],[16,analysis],[17,randomUUID()])
  expect((await ingest(...withAnalysis)).rows).toEqual([{inserted:false}])
  expect((await ingest(...withAnalysis)).rows).toEqual([{inserted:false}])
  expect((await ingest(...args)).rows).toEqual([{inserted:false}])
  await expect(ingest(...change([2,randomUUID()]))).rejects.toThrow()
  await db.exec('RESET ROLE')
  expect((await db.query(`SELECT quantity::text,reconciled_cost::text FROM usage_events WHERE source='dograh_cloud'`)).rows)
    .toEqual([{quantity:'43.000000',reconciled_cost:'0.02000000'}])
  expect((await db.query("SELECT review_status FROM call_analyses WHERE summary='Asked about detailing prices.'")).rows)
    .toEqual([{review_status:'unreviewed'}])
  await asUser(tenant.user)
  expect((await db.query("SELECT summary FROM call_analyses WHERE summary='Asked about detailing prices.'")).rows).toEqual([])
  expect((await db.query("SELECT outcome FROM sessions WHERE outcome='faq'")).rows).toEqual([{outcome:'faq'}])
  await expect(db.query('SELECT * FROM usage_events')).rejects.toMatchObject({code:'42501'})
  await asUser(tenants[0].user)
  expect((await db.query("SELECT outcome FROM sessions WHERE outcome='faq'")).rows).toEqual([])
  await db.exec('RESET ROLE')
})
