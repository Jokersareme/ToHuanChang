import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import type { FrameState } from '@/types'

export function useFrameState() {
  const [state, setState] = useState<FrameState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [live, setLive] = useState(false)
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    try {
      const next = await api.state()
      if (!mounted.current) return
      setState(next)
      setError(null)
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : String(reason))
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    const events = new EventSource('/api/events')
    const update = (event: MessageEvent) => {
      if (!mounted.current) return
      setState(JSON.parse(event.data))
      setLive(true)
      setError(null)
    }
    events.addEventListener('state', update)
    events.onerror = () => setLive(false)
    const polling = window.setInterval(() => {
      if (events.readyState !== EventSource.OPEN) void refresh()
    }, 10_000)

    return () => {
      mounted.current = false
      events.close()
      window.clearInterval(polling)
    }
  }, [refresh])

  return { state, setState, refresh, error, live }
}
