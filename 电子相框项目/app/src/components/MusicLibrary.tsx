import { useRef, useState } from 'react'
import type { Dispatch, DragEvent, SetStateAction } from 'react'
import {
  Check,
  Disc3,
  Music,
  Pause,
  Pencil,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, uploadMusic } from '@/lib/api'
import { formatBytes, formatDuration } from '@/lib/format'
import { MUSIC_ACCEPT, MUSIC_ORDER_LABEL, validateMusicFiles } from '@/lib/music'
import type { FrameState, MusicOrder, MusicState, MusicTrack } from '@/types'

interface MusicLibraryProps {
  state: FrameState
  setState: Dispatch<SetStateAction<FrameState | null>>
  onRefresh: () => Promise<void>
}

export function MusicLibrary({ state, setState, onRefresh }: MusicLibraryProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [draggingOver, setDraggingOver] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [draftVolume, setDraftVolume] = useState<number | null>(null)
  const volTimer = useRef<number | null>(null)

  const changeVolume = (value: number) => {
    setDraftVolume(value)
    if (volTimer.current) window.clearTimeout(volTimer.current)
    volTimer.current = window.setTimeout(() => {
      api.updateMusic({ volume: value })
        .then((next) => { setDraftVolume(null); mergeMusic(next) })
        .catch(() => setDraftVolume(null))
    }, 220)
  }

  const tracks = state.musicTracks || []
  const music = state.music
  const currentTrack = tracks.find((track) => track.id === music?.currentTrackId) || null
  const isPlaying = Boolean(music?.isPlaying && currentTrack)
  const order: MusicOrder = music?.order || 'sequential'

  const mergeMusic = (next: MusicState) => setState((previous) => (previous ? { ...previous, music: next } : previous))

  const handleUploadFiles = async (incoming: File[]) => {
    if (!incoming.length || uploading) return
    const { accepted, rejected } = validateMusicFiles(incoming)
    if (rejected) toast.warning(`已跳过 ${rejected} 个文件（仅支持常见音频格式、非空且单首不超过 50MB）`)
    if (!accepted.length) return
    setUploading(true)
    setProgress(0)
    try {
      const result = await uploadMusic(accepted, setProgress)
      await onRefresh()
      if (result.imported.length) toast.success(`已上传 ${result.imported.length} 首音乐到本地音乐库`)
      if (result.failed.length) toast.warning(`${result.failed.length} 个音频未通过校验：${result.failed[0].error}`)
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : '音乐上传失败')
    } finally {
      setUploading(false)
      setProgress(0)
    }
  }

  const runControl = async (action: () => Promise<MusicState>) => {
    try {
      mergeMusic(await action())
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : '操作失败')
    }
  }

  const playTrack = (track: MusicTrack) => void runControl(() => api.musicPlay(track.id))

  const removeTrack = async (track: MusicTrack) => {
    if (!window.confirm(`永久删除音乐“${track.title}”？本地音频文件也会被删除，无法恢复。`)) return
    setBusyId(track.id)
    try {
      await api.deleteMusicTrack(track.id)
      await onRefresh()
      toast.success('音乐已删除')
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : '删除失败')
    } finally {
      setBusyId(null)
    }
  }

  const saveTitle = async (track: MusicTrack) => {
    const title = editingTitle.trim()
    setEditingId(null)
    if (!title || title === track.title) return
    try {
      await api.updateMusicTrack(track.id, { title })
      await onRefresh()
      toast.success('音乐标题已更新')
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : '重命名失败')
    }
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDraggingOver(false)
    void handleUploadFiles(Array.from(event.dataTransfer.files || []))
  }

  return (
    <div className="music-library-view" data-testid="music-library">
      <section className="music-hero-card">
        <div className={`music-hero-disc ${isPlaying ? 'is-spinning' : ''}`}><Disc3 size={42} strokeWidth={1.4} /></div>
        <div className="music-hero-info">
          <span className="music-hero-eyebrow">{isPlaying ? '正在播放' : '音乐播放器已就绪'}</span>
          <h2 title={currentTrack?.title}>{currentTrack?.title || '选择一首本地音乐开始播放'}</h2>
          <p>声音由相框全屏展示页（/display）输出，支持边放幻灯片边播背景音乐。</p>
          <div className="music-hero-controls">
            <button type="button" aria-label="上一首" disabled={!tracks.length} onClick={() => void runControl(() => api.musicCommand('previous'))}><SkipBack size={19} fill="currentColor" /></button>
            <button type="button" className="music-hero-play" aria-label={isPlaying ? '暂停音乐' : '播放音乐'} disabled={!tracks.length} onClick={() => void runControl(() => api.musicCommand('toggle'))}>
              {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
            </button>
            <button type="button" aria-label="下一首" disabled={!tracks.length} onClick={() => void runControl(() => api.musicCommand('next'))}><SkipForward size={19} fill="currentColor" /></button>
            <div className="music-hero-orders" role="group" aria-label="音乐播放模式">
              {(['sequential', 'random', 'single'] as MusicOrder[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  className={order === item ? 'active' : ''}
                  onClick={() => void runControl(() => api.updateMusic({ order: item }))}
                >
                  {item === 'random' ? <Shuffle size={14} /> : item === 'single' ? <Repeat1 size={14} /> : <Repeat size={14} />}
                  <span>{MUSIC_ORDER_LABEL[item]}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="music-hero-volume">
            <Volume2 size={16} />
            <input type="range" className="music-range" min={0} max={100} aria-label="音乐音量" value={draftVolume ?? music?.volume ?? 60} onChange={(event) => changeVolume(Number(event.target.value))} />
            <span>{draftVolume ?? music?.volume ?? 60}%</span>
          </div>
        </div>
      </section>

      <section
        className={`music-dropzone ${draggingOver ? 'dragging-over' : ''} ${uploading ? 'is-uploading' : ''}`}
        onDragOver={(event) => { event.preventDefault(); if (!uploading) setDraggingOver(true) }}
        onDragLeave={() => setDraggingOver(false)}
        onDrop={onDrop}
      >
        <input ref={fileInputRef} type="file" className="hidden" multiple accept={MUSIC_ACCEPT} data-testid="music-library-input" onChange={(event) => { void handleUploadFiles(Array.from(event.target.files || [])); event.target.value = '' }} />
        <div className="music-dropzone-icon"><Music size={24} /></div>
        <div className="music-dropzone-text">
          <strong>{uploading ? `正在上传音乐… ${progress}%` : '添加本地音乐'}</strong>
          <p>点击选择文件，或直接把音乐拖到这里；手机也可扫左上角二维码上传音频</p>
          <span>支持 MP3 / M4A / AAC / FLAC / WAV / OGG / OPUS · 单首上限 50MB · 存入相框本地存储</span>
        </div>
        <button type="button" disabled={uploading} onClick={() => fileInputRef.current?.click()}><Upload size={15} />选择音乐</button>
        {uploading && <div className="music-drop-progress"><div style={{ width: `${progress}%` }} /></div>}
      </section>

      <section className="music-library-card">
        <div className="music-library-card-head">
          <h3>曲库列表 <span>{tracks.length} 首</span></h3>
          <p>点曲目立即播放 · 共占 {formatBytes(tracks.reduce((sum, item) => sum + item.size, 0))}</p>
        </div>
        {tracks.length ? (
          <ul className="music-library-rows">
            {tracks.map((track, index) => {
              const active = track.id === currentTrack?.id
              return (
                <li key={track.id} className={`music-library-row ${active ? 'active' : ''}`} data-testid="music-library-row">
                  <span className="music-row-num">{active ? <Disc3 size={17} className={isPlaying ? 'animate-spin' : ''} style={isPlaying ? { animationDuration: '4s' } : undefined} /> : index + 1}</span>
                  <div className="music-row-main">
                    {editingId === track.id ? (
                      <div className="music-rename-row">
                        <input value={editingTitle} maxLength={160} autoFocus aria-label="音乐标题" onChange={(event) => setEditingTitle(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void saveTitle(track); if (event.key === 'Escape') setEditingId(null) }} />
                        <button type="button" aria-label="保存标题" onClick={() => void saveTitle(track)}><Check size={15} /></button>
                        <button type="button" aria-label="取消改名" onClick={() => setEditingId(null)}><X size={15} /></button>
                      </div>
                    ) : (
                      <>
                        <strong title={track.originalName}>{track.title}</strong>
                        <span>{track.mime.replace('audio/', '').toUpperCase()} · {formatBytes(track.size)}</span>
                      </>
                    )}
                  </div>
                  <span className="music-row-duration">{track.duration ? formatDuration(track.duration) : '--:--'}</span>
                  <div className="music-row-actions">
                    <button type="button" className={`music-row-play ${active && isPlaying ? 'is-playing' : ''}`} onClick={() => (active && isPlaying ? void runControl(() => api.musicCommand('pause')) : playTrack(track))}>
                      {active && isPlaying ? <Pause size={14} /> : <Play size={14} />}<span>{active && isPlaying ? '暂停' : '播放'}</span>
                    </button>
                    <button type="button" className="music-row-icon" aria-label={`重命名 ${track.title}`} onClick={() => { setEditingId(track.id); setEditingTitle(track.title) }}><Pencil size={15} /></button>
                    <button type="button" className="music-row-icon danger" aria-label={`删除音乐 ${track.title}`} disabled={busyId === track.id} onClick={() => void removeTrack(track)}><Trash2 size={15} /></button>
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="music-library-empty">曲库还没有音乐，从电脑或手机上传几首喜欢的歌吧。</div>
        )}
      </section>

      <p className="music-cli-tip">
        音乐文件已放在树莓派本地目录里？进入 app 目录执行 <code>npm run import:music -- "/音乐目录绝对路径"</code> 可直接批量复制入库（保留源文件）。
      </p>
    </div>
  )
}
