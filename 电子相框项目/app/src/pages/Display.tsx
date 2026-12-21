import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { ArrowLeft, Expand, Image as ImageIcon, Minimize, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { Link } from 'react-router'
import { api } from '@/lib/api'
import { useFrameState } from '@/hooks/useFrameState'

export default function Display() {
  const { state, setState, error } = useFrameState()
  const [controlsVisible, setControlsVisible] = useState(true)
  const [fullscreen, setFullscreen] = useState(Boolean(document.fullscreenElement))
  const hideTimer = useRef<number | null>(null)
  const touchStart = useRef<{ x: number; y: number; id: number } | null>(null)

  const revealControls = useCallback(() => {
    setControlsVisible(true)
    if (hideTimer.current) window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => setControlsVisible(false), 2800)
  }, [])

  const command = useCallback(async (action: 'next' | 'previous' | 'toggle') => {
    try {
      const playback = await api.command(action)
      setState((previous) => previous ? { ...previous, playback } : previous)
    } catch {
      // The management page displays detailed connection errors.
    }
  }, [setState])

  const toggleFullscreen = useCallback(async () => {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  }, [])

  const onPhotoPointerDown = useCallback((event: ReactPointerEvent<HTMLImageElement>) => {
    revealControls()
    if (!event.isPrimary) return
    touchStart.current = { x: event.clientX, y: event.clientY, id: event.pointerId }
  }, [revealControls])

  const onPhotoPointerUp = useCallback((event: ReactPointerEvent<HTMLImageElement>) => {
    const start = touchStart.current
    touchStart.current = null
    if (!start || start.id !== event.pointerId) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      void command(dx < 0 ? 'next' : 'previous')
    } else if (Math.abs(dx) <= 12 && Math.abs(dy) <= 12) {
      void command('toggle')
    }
  }, [command])

  const onPhotoPointerCancel = useCallback(() => {
    touchStart.current = null
  }, [])

  useEffect(() => {
    hideTimer.current = window.setTimeout(() => setControlsVisible(false), 2800)
    const onKeyDown = (event: KeyboardEvent) => {
      revealControls()
      if (event.key === 'ArrowRight') void command('next')
      if (event.key === 'ArrowLeft') void command('previous')
      if (event.key === ' ') { event.preventDefault(); void command('toggle') }
      if (event.key.toLowerCase() === 'f') void toggleFullscreen()
    }
    const onFullscreen = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('fullscreenchange', onFullscreen)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('fullscreenchange', onFullscreen)
      if (hideTimer.current) window.clearTimeout(hideTimer.current)
    }
  }, [command, revealControls, toggleFullscreen])

  const photo = state?.photos.find((item) => item.id === state.playback.currentPhotoId)

  return (
    <main className={`display-screen ${controlsVisible ? 'controls-visible' : ''}`} onPointerMove={revealControls}>
      {photo ? (
        <img
          key={photo.id}
          className="display-photo"
          src={photo.imageUrl}
          alt={photo.originalName}
          draggable={false}
          style={{ objectFit: state?.playback.fit || 'contain' }}
          onPointerDown={onPhotoPointerDown}
          onPointerUp={onPhotoPointerUp}
          onPointerCancel={onPhotoPointerCancel}
        />
      ) : (
        <div className="display-empty">
          <ImageIcon size={44} />
          <h1>{error ? '相框服务暂时不可用' : '还没有正在展示的照片'}</h1>
          <p>{error || '返回管理页，点击任意照片即可在这里展示。'}</p>
          <Link to="/">返回相册管理</Link>
        </div>
      )}

      <header className="display-top-controls">
        <Link to="/" className="display-back"><ArrowLeft size={18} />管理相册</Link>
        <div className="display-title">
          <strong>{photo?.originalName || '本地电子相框'}</strong>
          {state && <span>{state.playback.order === 'sequential' ? '顺序' : '随机'} · {state.playback.intervalSeconds} 秒 · {state.runtime.mode === 'standalone' ? '独立预览' : 'picframe3'}</span>}
        </div>
        <button onClick={() => void toggleFullscreen()} aria-label={fullscreen ? '退出全屏' : '进入全屏'}>
          {fullscreen ? <Minimize size={19} /> : <Expand size={19} />}{fullscreen ? '退出全屏' : '全屏'}
        </button>
      </header>

      <div className="display-bottom-controls">
        <button onClick={() => void command('previous')} aria-label="上一张"><SkipBack size={21} /></button>
        <button className="display-play" onClick={() => void command('toggle')} aria-label={state?.playback.isPlaying ? '暂停' : '播放'}>
          {state?.playback.isPlaying ? <Pause size={23} fill="currentColor" /> : <Play size={23} fill="currentColor" />}
        </button>
        <button onClick={() => void command('next')} aria-label="下一张"><SkipForward size={21} /></button>
        <span>左右滑动 / ← → 切换 · 轻点画面 / 空格 暂停</span>
      </div>
    </main>
  )
}
