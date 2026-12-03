import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

const root = createRoot(document.getElementById('root')!)

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
if (url && key) {
  const Workspace = lazy(() => import('./authenticated'))
  root.render(<StrictMode><Suspense fallback={<p role="status">Loading workspace…</p>}><Workspace /></Suspense></StrictMode>)
} else if (import.meta.env.DEV && !url && !key) {
  const Preview = lazy(async () => ({ default: (await import('./App')).App }))
  root.render(
    <StrictMode>
      <Suspense fallback={<main className="standalone" role="status">Loading local workspace…</main>}>
        <Preview />
      </Suspense>
    </StrictMode>,
  )
} else {
  root.render(
    <main className="standalone">
      <section className="panel empty-state">
        <div className="page-heading">
          <h1>Workspace unavailable</h1>
          <p>Live access is disabled. Use the local development server to review the fictional fixture.</p>
        </div>
      </section>
    </main>,
  )
}
