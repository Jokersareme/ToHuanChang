import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Check, Image as ImageIcon, Images, ListOrdered, LoaderCircle, Pause, PauseCircle, Play, Settings, Shuffle, X } from 'lucide-react'
import { Link } from 'react-router'
import { api } from '@/lib/api'
import { useFrameState } from '@/hooks/useFrameState'
import { UploadQrCode } from '@/components/UploadQrCode'
import { DisplayMusic } from '@/components/DisplayMusic'
import { PlaylistDialog } from '@/components/PlaylistDialog'
import type { Photo } from '@/types'

type SlideshowMode = 'sequential' | 'random' | 'none'

interface ToastInfo {
  id: number
  text: string
  playing?: boolean
}

function mainImageSrc(item: Photo) {
  return item.mime === 'image/gif' ? item.imageUrl : (item.displayUrl || item.imageUrl)
}

export default function Display() {
  const { state, setState, error } = useFrameState()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [musicOpen, setMusicOpen] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const [idle, setIdle] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [applying, setApplying] = useState(false)
  const [actionError, setActionError] = useState('')
  const [toast, setToast] = useState<ToastInfo | null>(null)

  const hideTimer = useRef<number | null>(null)
  const toastTimer = useRef<number | null>(null)
  const touchStart = useRef<{ x: number; y: number; id: number } | null>(null)
  const activeWrapRef = useRef<HTMLDivElement | null>(null)

  const photo = state?.photos.find((item) => item.id === state.playback.currentPhotoId) ?? (state?.playback.currentPhotoId ? undefined : state?.photos[0])
  const anyPanelOpen = settingsOpen || musicOpen || listOpen

  const resetDragTransform = useCallback(() => {
    if (activeWrapRef.current) activeWrapRef.current.style.transform = ''
  }, [])

  const wake = useCallback(() => {
    setIdle(false)
    if (hideTimer.current) window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => setIdle(true), 5000)
  }, [])

  const showToast = useCallback((text: string, playing?: boolean) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    setToast({ id: Date.now(), text, playing })
    toastTimer.current = window.setTimeout(() => setToast(null), 1700)
  }, [])

  useEffect(() => () => {
    if (hideTimer.current) window.clearTimeout(hideTimer.current)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
  }, [])

  // Preload the next photo in the current list so swiping does not wait on decode/network.
  useEffect(() => {
    if (!state || !photo) return
    const selected = state.playback.selectedIds.length ? state.playback.selectedIds : state.photos.map((item) => item.id)
    const pool = state.photos.filter((item) => selected.includes(item.id))
    if (!pool.length) return
    const index = pool.findIndex((item) => item.id === photo.id)
    const nextPhoto = pool[(index + 1) % pool.length]
    if (!nextPhoto || nextPhoto.id === photo.id) return
    const main = new Image()
    main.src = mainImageSrc(nextPhoto)
    const backdrop = new Image()
    backdrop.src = nextPhoto.backdropUrl || nextPhoto.imageUrl
  }, [photo, state])

  const command = useCallback(async (action: 'next' | 'previous') => {
    try {
      const playback = await api.command(action)
      setState((previous) => previous ? { ...previous, playback } : previous)
      return playback
    } catch {
      return null
    }
  }, [setState])

  const applyMode = async (mode: SlideshowMode) => {
    if (!state || applying) return
    setApplying(true)
    setActionError('')
    try {
      if (mode === 'none') {
        const playback = await api.command('pause')
        setState((previous) => previous ? { ...previous, playback } : previous)
        showToast('不自动播放 · 保持当前画面', false)
      } else {
        await api.updatePlayback({ order: mode })
        const playback = await api.play()
        setState((previous) => previous ? { ...previous, playback } : previous)
        showToast(mode === 'sequential' ? '顺序播放已开启' : '随机播放已开启', true)
      }
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setApplying(false)
    }
  }

  const updateSetting = async (patch: { intervalSeconds?: number; fit?: 'contain' | 'cover' }) => {
    setApplying(true)
    setActionError('')
    try {
      const playback = await api.updatePlayback(patch)
      setState((previous) => previous ? { ...previous, playback } : previous)
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setApplying(false)
    }
  }

  const openSettingsPanel = () => {
    wake()
    setMusicOpen(false)
    setListOpen(false)
    setActionError('')
    setSettingsOpen((open) => !open)
  }

  const openListWindow = () => {
    wake()
    if (!listOpen) {
      setSettingsOpen(false)
      setMusicOpen(false)
    }
    setListOpen((open) => !open)
  }

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      // Some embedded browsers disallow programmatic fullscreen without user activation.
    }
  }, [])

  const onStagePointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    wake()
    if (!event.isPrimary) return
    touchStart.current = { x: event.clientX, y: event.clientY, id: event.pointerId }
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* ignore */ }
    setDragging(true)
  }, [wake])

  const onStagePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const start = touchStart.current
    if (!start || start.id !== event.pointerId) return
    wake()
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    const offset = Math.abs(dx) > Math.abs(dy) ? Math.max(-220, Math.min(220, dx * 0.35)) : 0
    if (activeWrapRef.current) activeWrapRef.current.style.transform = offset ? `translate3d(${Math.round(offset)}px, 0, 0)` : ''
  }, [wake])

  const onStagePointerUp = useCallback(async (event: ReactPointerEvent<HTMLDivElement>) => {
    wake()
    const start = touchStart.current
    touchStart.current = null
    setDragging(false)
    resetDragTransform()
    if (!start || start.id !== event.pointerId) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      await command(dx < 0 ? 'next' : 'previous')
    }
  }, [command, resetDragTransform, wake])

  const onStagePointerCancel = useCallback(() => {
    touchStart.current = null
    setDragging(false)
    resetDragTransform()
  }, [resetDragTransform])

  useEffect(() => {
    wake()
    const onKeyDown = (event: KeyboardEvent) => {
      wake()
      if (event.key === 'Escape') { setSettingsOpen(false); setMusicOpen(false); setListOpen(false); return }
      if (event.key.toLowerCase() === 'f' && !anyPanelOpen) void toggleFullscreen()
      if (anyPanelOpen) return
      if (event.key === 'ArrowRight') void command('next')
      if (event.key === 'ArrowLeft') void command('previous')
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [anyPanelOpen, command, toggleFullscreen, wake])

  const playback = state?.playback
  const mode: SlideshowMode = !playback?.isPlaying ? 'none' : playback.order
  const modeLabel = mode === 'sequential' ? '顺序播放' : mode === 'random' ? '随机播放' : '不播放'
  const fit = playback?.fit || 'contain'

  return (
    <main className={`display-screen ${idle && !anyPanelOpen ? 'display-idle' : ''}`}>
      <div
        className={`display-stage ${dragging ? 'display-stage-dragging' : ''}`}
        onPointerDown={onStagePointerDown}
        onPointerMove={onStagePointerMove}
        onPointerUp={(event) => void onStagePointerUp(event)}
        onPointerCancel={onStagePointerCancel}
      >
        {photo ? (
          <>
            <div key={`bg-${photo.id}`} className="display-backdrop-wrap" aria-hidden="true">
              <img className="display-backdrop" src={photo.backdropUrl || photo.thumbnailUrl} alt="" draggable={false} />
            </div>
            <div
              ref={activeWrapRef}
              className={`display-active-wrap ${dragging ? 'is-dragging' : ''}`}
            >
              <img
                key={photo.id}
                className="display-photo"
                src={mainImageSrc(photo)}
                alt={photo.originalName}
                draggable={false}
                style={{ objectFit: fit }}
              />
            </div>
          </>
        ) : (
          <div className="display-empty">
            <ImageIcon size={44} />
            <h1>{error ? '相框服务暂时不可用' : '还没有正在展示的照片'}</h1>
            <p>{error || '用手机扫码或打开相册管理页，上传照片即可开始展示。'}</p>
            <Link to="/upload">手机上传页</Link>
          </div>
        )}
      </div>

      <div className={`display-hud ${idle && !anyPanelOpen ? 'is-idle' : ''}`} data-testid="display-hud">
        <button
          type="button"
          className={`display-settings-fab ${settingsOpen ? 'settings-fab-open' : ''}`}
          aria-label="设置"
          aria-expanded={settingsOpen}
          onClick={openSettingsPanel}
        >
          <Settings size={21} strokeWidth={1.9} />
        </button>
        <button
          type="button"
          className={`display-list-fab ${listOpen ? 'list-fab-open' : ''}`}
          aria-label="图片和音乐列表"
          aria-expanded={listOpen}
          data-testid="playlist-fab"
          onClick={openListWindow}
        >
          <Images size={19} strokeWidth={1.9} />
          <span>列表</span>
        </button>
        <div className="display-mode-status" data-testid="playback-mode-status" aria-live="polite">
          <span className={`mode-status-dot ${mode === 'none' ? 'paused' : 'playing'}`} />
          {mode === 'sequential' ? <ListOrdered size={15} /> : mode === 'random' ? <Shuffle size={15} /> : <PauseCircle size={15} />}
          <span>{modeLabel}</span>
        </div>
        <DisplayMusic
          open={musicOpen}
          onOpenChange={(open) => { wake(); if (open) { setSettingsOpen(false); setListOpen(false) } setMusicOpen(open) }}
          state={state}
          setState={setState}
          onWake={wake}
          showToast={showToast}
        />
      </div>

      {toast && (
        <div key={toast.id} className="display-toast" role="status" data-testid="display-toast">
          {toast.playing !== undefined && (toast.playing ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />)}
          <span>{toast.text}</span>
        </div>
      )}

      {listOpen && (
        <PlaylistDialog
          onClose={() => setListOpen(false)}
          state={state}
          setState={setState}
          onWake={wake}
          showToast={showToast}
        />
      )}

      {settingsOpen && (
        <>
          <div className="display-settings-scrim" onClick={() => { wake(); setSettingsOpen(false) }} />
          <section className="display-settings-panel" role="dialog" aria-label="幻灯片设置" onPointerDown={wake}>
            <header className="display-settings-header">
              <div>
                <span className="display-settings-eyebrow">DISPLAY SETTINGS</span>
                <h2>幻灯片与上传</h2>
              </div>
              <button type="button" className="display-panel-close" aria-label="关闭设置" onClick={() => setSettingsOpen(false)}><X size={18} /></button>
            </header>

            <div className="display-setting-group">
              <div className="display-setting-label"><span>播放方式</span>{applying && <LoaderCircle size={13} className="animate-spin" />}</div>
              <div className="display-segmented display-mode-segmented">
                <button type="button" data-mode="sequential" className={mode === 'sequential' ? 'active' : ''} aria-pressed={mode === 'sequential'} disabled={applying} onClick={() => void applyMode('sequential')}>
                  <ListOrdered size={16} /><span>顺序</span>
                </button>
                <button type="button" data-mode="random" className={mode === 'random' ? 'active' : ''} aria-pressed={mode === 'random'} disabled={applying} onClick={() => void applyMode('random')}>
                  <Shuffle size={16} /><span>随机</span>
                </button>
                <button type="button" data-mode="none" className={mode === 'none' ? 'active' : ''} aria-pressed={mode === 'none'} disabled={applying} onClick={() => void applyMode('none')}>
                  <PauseCircle size={16} /><span>不播放</span>
                </button>
              </div>
            </div>

            <div className={`display-setting-group ${mode === 'none' ? 'setting-group-muted' : ''}`}>
              <div className="display-setting-label"><span>切换间隔</span></div>
              <div className="display-chip-row">
                {[5, 10, 30, 60].map((seconds) => (
                  <button key={seconds} type="button" className={playback?.intervalSeconds === seconds ? 'active' : ''} disabled={applying || mode === 'none'} onClick={() => void updateSetting({ intervalSeconds: seconds })}>{seconds} 秒</button>
                ))}
              </div>
            </div>

            <div className="display-setting-group">
              <div className="display-setting-label"><span>画面比例</span></div>
              <div className="display-segmented">
                <button type="button" className={fit === 'contain' ? 'active' : ''} disabled={applying} onClick={() => void updateSetting({ fit: 'contain' })}>{fit === 'contain' && <Check size={14} />}完整适应</button>
                <button type="button" className={fit === 'cover' ? 'active' : ''} disabled={applying} onClick={() => void updateSetting({ fit: 'cover' })}>{fit === 'cover' && <Check size={14} />}铺满屏幕</button>
              </div>
            </div>

            {actionError && <p className="display-settings-error">{actionError}</p>}

            <div className="display-settings-divider" />

            <div className="display-setting-group display-qr-group">
              <div className="display-setting-label"><span>手机扫码上传</span><span className="display-qr-sub">无需数据线</span></div>
              <UploadQrCode dark size={96} showLink={false} layout="horizontal" />
            </div>
          </section>
        </>
      )}
    </main>
  )
}
