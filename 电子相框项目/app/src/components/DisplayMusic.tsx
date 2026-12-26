import { useEffect, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import {
  Disc3,
  ListMusic,
  LoaderCircle,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { api, uploadMusic } from '@/lib/api'
import { formatBytes, formatDuration } from '@/lib/format'
import { MUSIC_ACCEPT, MUSIC_ORDER_LABEL, nextMusicOrder, validateMusicFiles } from '@/lib/music'
import type { FrameState, MusicOrder, MusicState } from '@/types'

interface DisplayMusicProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  state: FrameState | null
  setState: Dispatch<SetStateAction<FrameState | null>>
  onWake: () => void
  showToast: (text: string, playing?: boolean) => void
}

export function DisplayMusic({ open, onOpenChange, state, setState, onWake, showToast }: DisplayMusicProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const volTimer = useRef<number | null>(null)
  const reportedDurations = useRef(new Set<string>())
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [draftVolume, setDraftVolume] = useState<number | null>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [autoplayBlocked, setAutoplayBlocked] = useState(false)

  const tracks = state?.musicTracks || []
  const music = state?.music
  const currentTrack = tracks.find((track) => track.id === music?.currentTrackId) || null
  const order: MusicOrder = music?.order || 'sequential'
  const isPlaying = Boolean(music?.isPlaying && currentTrack)
  const volume = music?.volume ?? 60
  const shownVolume = draftVolume ?? volume
  const streamUrl = currentTrack?.streamUrl || ''

  const mergeMusic = (next: MusicState) => {
    setState((previous) => (previous ? { ...previous, music: next } : previous))
  }

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    audio.volume = Math.min(1, Math.max(0, volume / 100))
    if (isPlaying && streamUrl) {
      const promise = audio.play()
      if (promise) {
        promise.then(() => setAutoplayBlocked(false)).catch((reason: unknown) => {
          if (reason instanceof DOMException && reason.name === 'NotAllowedError') setAutoplayBlocked(true)
        })
      }
    } else {
      audio.pause()
    }
  }, [isPlaying, volume, streamUrl])

  useEffect(() => () => {
    if (volTimer.current) window.clearTimeout(volTimer.current)
  }, [])

  const runCommand = async (action: 'next' | 'previous' | 'pause' | 'resume' | 'toggle') => {
    onWake()
    try {
      mergeMusic(await api.musicCommand(action))
    } catch (reason) {
      showToast(reason instanceof Error ? reason.message : '音乐控制失败')
    }
  }

  const playTrack = async (trackId: string) => {
    onWake()
    try {
      mergeMusic(await api.musicPlay(trackId))
    } catch (reason) {
      showToast(reason instanceof Error ? reason.message : '无法播放该音乐')
    }
  }

  const cycleOrder = async () => {
    onWake()
    try {
      const next = nextMusicOrder(order)
      mergeMusic(await api.updateMusic({ order: next }))
      showToast(`音乐模式：${MUSIC_ORDER_LABEL[next]}`)
    } catch (reason) {
      showToast(reason instanceof Error ? reason.message : '切换模式失败')
    }
  }

  const changeVolume = (value: number) => {
    onWake()
    setDraftVolume(value)
    if (audioRef.current) audioRef.current.volume = value / 100
    if (volTimer.current) window.clearTimeout(volTimer.current)
    volTimer.current = window.setTimeout(() => {
      api.updateMusic({ volume: value })
        .then(mergeMusic)
        .catch(() => showToast('音量保存失败'))
        .finally(() => setDraftVolume(null))
    }, 220)
  }

  const handleEnded = () => {
    if (order === 'single' && audioRef.current) {
      audioRef.current.currentTime = 0
      void audioRef.current.play().catch(() => {})
      return
    }
    void runCommand('next')
  }

  const handleLoadedMetadata = () => {
    const audio = audioRef.current
    if (!audio) return
    const d = Number.isFinite(audio.duration) ? audio.duration : 0
    setDuration(d)
    if (currentTrack && d > 0 && !currentTrack.duration && !reportedDurations.current.has(currentTrack.id)) {
      reportedDurations.current.add(currentTrack.id)
      api.updateMusicTrack(currentTrack.id, { duration: Math.round(d * 10) / 10 }).catch(() => {})
    }
  }

  const handlePickMusic = async (fileList: FileList | null) => {
    if (!fileList?.length || uploading) return
    const { accepted, rejected } = validateMusicFiles(Array.from(fileList))
    if (rejected) showToast(`已跳过 ${rejected} 个非音频、空文件或超 50MB 文件`)
    if (!accepted.length) return
    setUploading(true)
    setUploadProgress(0)
    try {
      const result = await uploadMusic(accepted, setUploadProgress)
      if (result.imported.length) showToast(`已添加 ${result.imported.length} 首音乐到音乐库`)
      if (result.failed.length) showToast(`${result.failed.length} 个音频未通过校验`)
    } catch (reason) {
      showToast(reason instanceof Error ? reason.message : '音乐上传失败')
    } finally {
      setUploading(false)
      setUploadProgress(0)
    }
  }

  const OrderIcon = order === 'random' ? Shuffle : order === 'single' ? Repeat1 : Repeat
  const orderLabel = MUSIC_ORDER_LABEL[order]

  return (
    <>
      <button
        type="button"
        className={`display-settings-fab display-music-fab ${open ? 'music-fab-open' : ''} ${isPlaying ? 'music-fab-playing' : ''}`}
        aria-label="音乐播放器"
        aria-expanded={open}
        data-testid="music-fab"
        onClick={() => { onWake(); onOpenChange(!open) }}
      >
        <Music2 size={20} strokeWidth={1.9} />
        {isPlaying && !open && <span className="music-fab-dot" aria-hidden="true" />}
      </button>

      <audio
        ref={audioRef}
        style={{ display: 'none' }}
        src={streamUrl || undefined}
        preload="auto"
        onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
        onLoadStart={() => { setPosition(0); setDuration(0) }}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={handleEnded}
        onError={() => { if (currentTrack) showToast('音频解码失败，请检查文件格式是否受支持') }}
      />

      {open && (
        <>
          <div className="display-settings-scrim" onClick={() => { onWake(); onOpenChange(false) }} />
          <section
            className="display-music-panel"
            role="dialog"
            aria-label="音乐播放器面板"
            data-testid="music-panel"
            onPointerDown={onWake}
          >
            <header className="display-settings-header music-panel-header">
              <div>
                <span className="display-settings-eyebrow">LOCAL MUSIC</span>
                <h2>音乐播放器</h2>
              </div>
              <button type="button" className="display-panel-close" aria-label="关闭音乐播放器" onClick={() => onOpenChange(false)}><X size={18} /></button>
            </header>

            <div className="music-now-card">
              <div className={`music-disc ${isPlaying ? 'is-spinning' : ''}`}>
                <Disc3 size={28} strokeWidth={1.5} />
              </div>
              <div className="music-now-meta">
                <strong title={currentTrack?.title}>{currentTrack?.title || '暂无音乐'}</strong>
                <span>{currentTrack ? `${currentTrack.originalName.split('.').pop()?.toUpperCase()} · 播放列表 ${music?.playlistIds?.length ?? tracks.length}/${tracks.length} 首` : '上传本地音乐后开始播放'}</span>
              </div>
              {isPlaying && (
                <span className="music-eq" aria-label="正在播放" title="正在播放"><i /><i /><i /></span>
              )}
            </div>

            <div className="music-progress-block">
              <input
                type="range"
                className="music-range music-progress-range"
                aria-label="播放进度"
                min={0}
                max={duration > 0 ? duration : 1}
                step={0.1}
                value={duration > 0 ? Math.min(position, duration) : 0}
                disabled={!currentTrack || duration <= 0}
                onChange={(event) => {
                  const next = Number(event.target.value)
                  if (audioRef.current) audioRef.current.currentTime = next
                  setPosition(next)
                }}
              />
              <div className="music-time-row">
                <span data-testid="music-position">{formatDuration(position)}</span>
                <span>{formatDuration(currentTrack?.duration && duration === 0 ? currentTrack.duration : duration)}</span>
              </div>
            </div>

            <div className="music-transport" role="group" aria-label="音乐播放控制">
              <button type="button" className={`music-icon-btn music-order-btn ${order !== 'sequential' ? 'active' : ''}`} title={`音乐模式：${orderLabel}（点击切换）`} aria-label={`音乐模式 ${orderLabel}`} data-testid="music-order-btn" onClick={() => void cycleOrder()}>
                <OrderIcon size={18} />
              </button>
              <button type="button" className="music-icon-btn" aria-label="上一首" disabled={!tracks.length} onClick={() => void runCommand('previous')}>
                <SkipBack size={21} fill="currentColor" />
              </button>
              <button
                type="button"
                className="music-play-btn"
                aria-label={isPlaying ? '暂停音乐' : '播放音乐'}
                data-testid="music-play-btn"
                disabled={!tracks.length}
                onClick={() => void runCommand('toggle')}
              >
                {isPlaying ? <Pause size={23} fill="currentColor" /> : <Play size={23} fill="currentColor" className="music-play-icon-offset" />}
              </button>
              <button type="button" className="music-icon-btn" aria-label="下一首" disabled={!tracks.length} onClick={() => void runCommand('next')}>
                <SkipForward size={21} fill="currentColor" />
              </button>
              <button type="button" className="music-icon-btn" aria-label={shownVolume === 0 ? '取消静音' : '静音'} onClick={() => changeVolume(shownVolume === 0 ? 60 : 0)}>
                {shownVolume === 0 ? <VolumeX size={19} /> : <Volume2 size={19} />}
              </button>
            </div>

            <div className="music-volume-row">
              <span>{orderLabel}</span>
              <input
                type="range"
                className="music-range"
                aria-label="音乐音量"
                min={0}
                max={100}
                value={shownVolume}
                onChange={(event) => changeVolume(Number(event.target.value))}
              />
              <em>{shownVolume}%</em>
            </div>

            {autoplayBlocked && (
              <button type="button" className="music-autoplay-banner" onClick={() => { onWake(); if (audioRef.current) void audioRef.current.play().then(() => setAutoplayBlocked(false)).catch(() => {}) }}>
                浏览器限制了自动播放，点击开启声音
              </button>
            )}

            {uploading && (
              <div className="music-upload-progress">
                <div><div style={{ width: `${uploadProgress}%` }} /></div>
                <span>正在上传音乐… {uploadProgress}%</span>
              </div>
            )}

            <div className="music-library-head">
              <span><ListMusic size={14} />本地曲库 <em>{tracks.length}</em></span>
              <button type="button" className="music-add-btn" disabled={uploading} onClick={() => { onWake(); fileInputRef.current?.click() }}>
                {uploading ? <LoaderCircle size={13} className="animate-spin" /> : <Upload size={13} />}<span>添加音乐</span>
              </button>
              <input ref={fileInputRef} className="hidden" type="file" multiple accept={MUSIC_ACCEPT} data-testid="music-upload-input" onChange={(event) => { void handlePickMusic(event.target.files); event.target.value = '' }} />
            </div>

            {tracks.length ? (
              <ul className="music-track-list" aria-label="音乐列表">
                {tracks.map((track, index) => {
                  const active = track.id === currentTrack?.id
                  return (
                    <li key={track.id}>
                      <button type="button" className={`music-track-row ${active ? 'active' : ''}`} onClick={() => void playTrack(track.id)} title={track.originalName}>
                        <span className="music-track-index">{active && isPlaying ? <span className="music-eq mini"><i /><i /><i /></span> : String(index + 1).padStart(2, '0')}</span>
                        <span className="music-track-title">{track.title}</span>
                        <span className="music-track-duration">{track.duration ? formatDuration(track.duration) : formatBytes(track.size)}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <div className="music-empty-hint">曲库还是空的，点上方“添加音乐”选择 MP3 / FLAC / WAV 等本地音频。</div>
            )}
          </section>
        </>
      )}
    </>
  )
}
