import type { ComponentType } from 'react'
import type { SiteData } from './types'
import { BrowserRouter, Outlet, Route, Routes } from 'react-router-dom'
import { Footer } from './components/Footer'
import { Header } from './components/Header'
import { ScrollToHash } from './components/ScrollToHash'
import { useSiteData } from './hooks/useSiteData'
import { AboutPage } from './pages/AboutPage'
import { ContactsPage } from './pages/ContactsPage'
import { HomePage } from './pages/HomePage'
import { NewsPage } from './pages/NewsPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { PrivacyPage } from './pages/PrivacyPage'
import { ResortPage } from './pages/ResortPage'

const routerBasename = (() => {
  const base = import.meta.env.BASE_URL
  if (!base || base === '/') return undefined
  return base.replace(/\/$/, '')
})()

function CatalogPage({ page: Page }: { page: ComponentType<{ data: SiteData }> }) {
  const state = useSiteData()
  return (
    <>
      <ScrollToHash ready={state.status === 'ready'} />
      {state.status === 'ready' ? (
        <Page data={state.data} />
      ) : (
        <section className="section page-narrow">
          {state.status === 'error' && <h1>Не удалось загрузить данные</h1>}
          <p>{state.status === 'loading' ? 'Загружаем курорты…' : state.message}</p>
        </section>
      )}
    </>
  )
}

export default function App() {
  return (
    <BrowserRouter basename={routerBasename}>
      <div className="app-shell">
        <Header />
        <main>
          <Routes>
            <Route path="/" element={<CatalogPage page={HomePage} />} />
            <Route path="/news" element={<CatalogPage page={NewsPage} />} />
            <Route path="/resort/:id" element={<CatalogPage page={ResortPage} />} />
            <Route element={<StaticPage />}>
              <Route path="/about" element={<AboutPage />} />
              <Route path="/contacts" element={<ContactsPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </main>
        <Footer />
      </div>
    </BrowserRouter>
  )
}

function StaticPage() {
  return (
    <>
      <ScrollToHash ready />
      <Outlet />
    </>
  )
}
