import {
  Activity, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, AudioLines,
  Building2, CircleHelp, FlaskConical, LayoutGrid, Link2, Radio, ShieldCheck,
} from 'lucide-react'
import { BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useParams } from 'react-router'
import type { ReactNode } from 'react'
import { demoLimits, liveActivationEnabled } from './domain'
import { businesses, demos } from './fixtures'
import { Simulation } from './Simulation'

function Brand() {
  return (
    <Link to="/admin" className="brand">
      <span className="brand-icon"><AudioLines size={21} /></span>
      <span>Voice Agency<small>Workspace</small></span>
    </Link>
  )
}

function Shell() {
  return (
    <div className="workspace">
      <a className="skip" href="#main">Skip to content</a>
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Workspace" className="sidebar-links">
          <NavLink end to="/admin"><LayoutGrid size={18} /> Overview</NavLink>
          <NavLink to="/admin/demos"><Radio size={18} /> Demos</NavLink>
          <NavLink to="/portal"><ShieldCheck size={18} /> Client portal</NavLink>
        </nav>
        <div className="sidebar-footer">
          <FlaskConical size={17} />
          <div><strong>Development preview</strong><small>Fictional data · Live off</small></div>
        </div>
      </aside>
      <div className="workspace-content">
        <header className="topbar">
          <span>Agency workspace</span>
          <span className="status"><i /> Live disabled</span>
        </header>
        <main id="main" className="main-content" tabIndex={-1}><Outlet /></main>
      </div>
    </div>
  )
}

function PageHeading({ title, children }: { title: string; children: ReactNode }) {
  return <div className="page-heading"><h1>{title}</h1><p>{children}</p></div>
}

function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel empty-state">
      <span className="tile-icon"><CircleHelp size={20} /></span>
      <h2>{title}</h2>
      <p>{children}</p>
    </section>
  )
}

function Overview() {
  const records = businesses.list()
  return (
    <>
      <PageHeading title="Agency overview">Review fictional businesses and test the receptionist experience locally.</PageHeading>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <span className="hero-kicker"><AudioLines size={17} /> Receptionist demo</span>
          <h2 id="hero-title">Try the Clearview receptionist</h2>
          <p>Explore service questions, opening hours, and a sample booking in a guided text simulation.</p>
          <Link className="button primary" to="/demo/clearview-auto-detailing">Open simulation <ArrowUpRight size={17} /></Link>
        </div>
        <div aria-hidden="true" className="wave-art">
          <div className="wave-box">
            {[16, 30, 48, 69, 100, 66, 38, 59, 83, 53, 34, 20, 11].map((height, index) =>
              <span key={index} style={{ height: `${height}%` }} />,
            )}
          </div>
        </div>
      </section>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="panel stat"><span className="tile-icon"><Building2 size={18} /></span><div><span>Test businesses</span><strong>{records.length}</strong></div></div>
        <div className="panel stat"><span className="tile-icon"><Radio size={18} /></span><div><span>QA demos</span><strong>{demos.list().length}</strong></div></div>
        <div className="panel stat"><span className="tile-icon"><Activity size={18} /></span><div><span>Live voice</span><strong>{liveActivationEnabled ? 'Enabled' : 'Disabled'}</strong></div></div>
      </div>
      <section className="panel registry" aria-labelledby="businesses-title">
        <div className="section-heading"><h2 id="businesses-title">Businesses</h2><span className="muted">Fictional fixtures</span></div>
        {records.map((business) =>
          <Link to={`/admin/businesses/${business.id}`} className="record" key={business.id}>
            <span className="record-icon"><Building2 size={21} /></span>
            <span className="record-name"><strong>{business.name}</strong><small>{business.industry} · {business.timezone}</small></span>
            <span className="record-status">{business.prospectStatus.replace('_', ' ')}</span>
            <ArrowRight size={18} />
          </Link>,
        )}
      </section>
    </>
  )
}

function BusinessPage() {
  const { id } = useParams()
  const business = id ? businesses.find(id) : undefined
  if (!business) return <EmptyState title="Business unavailable">Open a fictional business from the overview.</EmptyState>

  return (
    <>
      <Link className="back" to="/admin"><ArrowLeft size={16} /> Overview</Link>
      <PageHeading title={business.name}>Fictional profile · {business.industry} · {business.timezone}</PageHeading>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <section className="panel section"><h2>Prospect pipeline</h2><p className="capitalize">{business.prospectStatus.replace('_', ' ')}</p></section>
        <section className="panel section"><h2>Client status</h2><p className="capitalize">{business.clientStatus}</p></section>
        <section className="panel section"><h2>Services</h2>
          <ul className="rows">{business.services.map((service) => <li key={service.id}><strong>{service.name}</strong><span>{service.durationMinutes} min · ${service.priceUsd}</span></li>)}</ul>
        </section>
        <section className="panel section"><h2>Hours</h2>
          <ul className="rows">{business.hours.map(({ days, time }) => <li key={days}><strong>{days}</strong><span>{time}</span></li>)}</ul>
        </section>
      </div>
      <section className="panel section"><h2>Reviewed questions</h2>
        <dl className="faq">{business.questions.map(({ id, question, answer }) => <div key={id}><dt>{question}</dt><dd>{answer}</dd></div>)}</dl>
      </section>
    </>
  )
}

function DemosPage() {
  return (
    <>
      <PageHeading title="Demos">Open the local QA simulation. Live voice and public sharing are disabled.</PageHeading>
      <section className="panel registry" aria-labelledby="demos-title">
        <div className="section-heading"><h2 id="demos-title">QA demos</h2><span className="muted">Fictional fixtures</span></div>
        {demos.list().map((demo) =>
          <Link className="record" to={`/demo/${demo.slug}`} key={demo.slug}>
            <span className="record-icon"><Link2 size={21} /></span>
            <span className="record-name"><strong>{businesses.find(demo.businessId)?.name ?? 'Unknown business'}</strong><small>{demo.agentName} · Text simulation</small></span>
            <ArrowUpRight size={18} />
          </Link>,
        )}
      </section>
      <section className="panel section">
        <h2>Live demo limits</h2>
        <p className="muted">Activation requires verified enforcement by the voice provider.</p>
        <ul className="rows">
          <li><strong>Call duration</strong><span>{demoLimits.secondsPerCall} seconds maximum</span></li>
          <li><strong>Sessions per link</strong><span>{demoLimits.sessionsPerLink}</span></li>
          <li><strong>Link expiry</strong><span>{demoLimits.expiryDays} days</span></li>
          <li><strong>Concurrent calls</strong><span>{demoLimits.concurrentCalls} across the project</span></li>
        </ul>
      </section>
    </>
  )
}

function Portal() {
  return (
    <>
      <PageHeading title="Client portal">Call history and reporting</PageHeading>
      <section className="panel section">
        <h2>Fictional QA example</h2>
        <dl className="faq">
          <div><dt>Example call · 42 sec</dt><dd>Caller asked about interior detailing and opening hours.</dd></div>
          <div><dt>Example lead</dt><dd>Fictional caller interested in an interior detail.</dd></div>
          <div><dt>Example appointment</dt><dd>Interior detailing · Tuesday at 10 AM · simulated.</dd></div>
        </dl>
      </section>
      <EmptyState title="No verified production sessions">Call history and analytics will appear here once authorized, provider-verified production activity is available.</EmptyState>
    </>
  )
}

function DemoPage() {
  const { slug } = useParams()
  const demo = slug ? demos.find(slug) : undefined
  const business = demo ? businesses.find(demo.businessId) : undefined

  return (
    <main className="standalone demo-page">
      <Link className="back" to="/admin/demos"><ArrowLeft size={16} /> Back to demos</Link>
      {demo && business
        ? <>
            <PageHeading title={business.name}>Fictional business · Independent QA simulation</PageHeading>
            <Simulation key={demo.slug} business={business} demo={demo} />
          </>
        : <EmptyState title="Demo unavailable">Choose an available fixture from the demos page.</EmptyState>}
    </main>
  )
}

function Login() {
  return (
    <main className="standalone login">
      <Brand />
      <section className="panel section">
        <PageHeading title="Workspace access">This local preview uses fictional data and requires no account.</PageHeading>
        <Link className="button primary" to="/admin">Open local workspace <ArrowDownRight size={18} /></Link>
      </section>
    </main>
  )
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/admin" replace />} />
        <Route path="/login" element={<Login />} />
        <Route path="/demo/:slug" element={<DemoPage />} />
        <Route element={<Shell />}>
          <Route path="/admin" element={<Overview />} />
          <Route path="/admin/businesses/:id" element={<BusinessPage />} />
          <Route path="/admin/demos" element={<DemosPage />} />
          <Route path="/portal" element={<Portal />} />
          <Route path="*" element={<EmptyState title="Page unavailable">Use the workspace navigation to continue.</EmptyState>} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
