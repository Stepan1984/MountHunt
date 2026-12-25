import { useEffect, useState } from 'react'
import { loadSiteData } from '../lib/data'
import type { SiteData } from '../types'

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: SiteData }

const REFRESH_INTERVAL = 15 * 60 * 1000

export function useSiteData(): State {
  const [state, setState] = useState<State>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    let busy = false
    let current: SiteData | undefined

    async function refresh() {
      if (busy || cancelled) return
      busy = true
      try {
        current = await loadSiteData(current)
        if (!cancelled) setState({ status: 'ready', data: current })
      } catch (error) {
        if (!cancelled && !current) {
          setState({
            status: 'error',
            message: error instanceof Error ? error.message : 'Ошибка загрузки данных',
          })
        }
      } finally {
        busy = false
      }
    }

    function onVisible() {
      if (document.visibilityState === 'visible') void refresh()
    }
    queueMicrotask(refresh)
    const timer = window.setInterval(onVisible, REFRESH_INTERVAL)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  return state
}
