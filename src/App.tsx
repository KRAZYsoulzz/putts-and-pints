import { lazy, Suspense, useEffect, useRef, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { DataProvider } from './lib/store'
import { SpecialEventsProvider } from './lib/special-events-store'
import { documentTitle } from './lib/document-title'
import Notices from './components/Notices'
import Shell from './components/Shell'
import Tonight from './pages/Tonight'
import RequireAdmin from './components/RequireAdmin'

const Standings = lazy(() => import('./pages/Standings'))
const Players = lazy(() => import('./pages/Players'))
const Pots = lazy(() => import('./pages/Pots'))
const SpecialEvents = lazy(() => import('./pages/SpecialEvents'))
const SeasonPage = lazy(() => import('./pages/Season'))
const SettingsPage = lazy(() => import('./pages/Settings'))
const Login = lazy(() => import('./pages/Login'))

function RouteFallback() {
  return <div className="route-fallback" role="status">Loading…</div>
}

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<RouteFallback />}>{children}</Suspense>
}

function RouteEffects() {
  const { pathname } = useLocation()
  const first = useRef(true)
  useEffect(() => {
    document.title = documentTitle(pathname)
    if (first.current) {
      first.current = false
      return
    }
    const main = document.getElementById('main')
    if (main instanceof HTMLElement) main.focus({ preventScroll: true })
  }, [pathname])
  return null
}

export default function App() {
  return (
    <DataProvider>
      <SpecialEventsProvider>
        <Notices />
        <BrowserRouter>
          <RouteEffects />
          <Routes>
            <Route path="/login" element={<Lazy><Login /></Lazy>} />
            <Route path="/tv" element={<Tonight projectorMode />} />
            <Route path="/" element={<Shell />}>
              <Route index element={<Tonight />} />
              <Route path="standings" element={<Lazy><Standings /></Lazy>} />
              <Route path="players" element={<Lazy><Players /></Lazy>} />
              <Route path="pots" element={<Lazy><Pots /></Lazy>} />
              <Route path="special-events" element={<Lazy><SpecialEvents /></Lazy>} />
              <Route path="season" element={<RequireAdmin><Lazy><SeasonPage /></Lazy></RequireAdmin>} />
              <Route path="settings" element={<RequireAdmin><Lazy><SettingsPage /></Lazy></RequireAdmin>} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </SpecialEventsProvider>
    </DataProvider>
  )
}
