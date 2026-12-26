import { useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { Check, Image as ImageIcon, LoaderCircle, Music2, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react'
import { api } from '@/lib/api'
import { formatDuration } from '@/lib/format'
import type { FrameState } from '@/types'

const ALL_ALBUMS = '__all__'

interface PlaylistDialogProps {
  onClose: () => void
  state: FrameState | null
  setState: Dispatch<SetStateAction<FrameState | null>>
  onWake: () => void
  showToast: (text: string, playing?: boolean) => void
}

// Rendered conditionally by Display: mounts fresh with current selections each time it opens.
export function PlaylistDialog({ onClose, state, setState, onWake, showToast }: PlaylistDialogProps) {
  const [listTab, setListTab] = useState<'photos' | 'music'>('photos')
  const [albumFilter, setAlbumFilter] = useState<string>(ALL_ALBUMS)
  const [draftPhotoIds, setDraftPhotoIds] = useState<string[]>(() => {
    const allIds = state?.photos.map((item) => item.id) ?? []
    const selectedIds = state?.playback.selectedIds.length ? state.playback.selectedIds : allIds
    return selectedIds.filter((id) => allIds.includes(id))
  })
  const [draftTrackIds, setDraftTrackIds] = useState<string[]>(() => {
    const tracks = state?.musicTracks ?? []
    const playlistIds = state?.music.playlistIds?.length ? state.music.playlistIds : tracks.map((item) => item.id)
    return playlistIds.filter((id) => tracks.some((track) => track.id === id))
  })
  const [applying, setApplying] = useState(false)
  const [actionError, setActionError] = useState('')

  const photos = state?.photos ?? []
  const tracks = state?.musicTracks ?? []
  const photoCountByAlbum = new Map<string, number>()
  for (const item of photos) photoCountByAlbum.set(item.album, (photoCountByAlbum.get(item.album) || 0) + 1)
  const albumNames = state?.albums.map((item) => item.name).filter((name) => photoCountByAlbum.has(name)) ?? []
  const filteredPhotos = albumFilter === ALL_ALBUMS ? photos : photos.filter((item) => item.album === albumFilter)
  const draftPhotoSet = new Set(draftPhotoIds)
  const draftTrackSet = new Set(draftTrackIds)
  const currentTrack = tracks.find((track) => track.id === state?.music.currentTrackId)

  const applyPhotoList = async (startPlaying: boolean) => {
    onWake()
    if (applying) return
    if (!draftPhotoIds.length) {
      setActionError('请至少勾选 1 张要展示的照片')
      return
    }
    setApplying(true)
    setActionError('')
    try {
      const playback = startPlaying
        ? await api.play(draftPhotoIds)
        : await api.updatePlayback({ selectedIds: draftPhotoIds })
      setState((previous) => previous ? { ...previous, playback } : previous)
      showToast(`展示图片已更新（${playback.selectedIds.length} 张）`, startPlaying ? true : undefined)
      onClose()
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setApplying(false)
    }
  }

  const applyMusicList = async (startPlaying: boolean) => {
    onWake()
    if (applying) return
    if (startPlaying && !draftTrackIds.length) {
      setActionError('请至少勾选 1 首音乐再播放')
      return
    }
    setApplying(true)
    setActionError('')
    try {
      const music = await api.updateMusic({ playlistIds: draftTrackIds })
      const nextMusic = startPlaying && draftTrackIds.length ? await api.musicPlay() : music
      setState((previous) => previous ? { ...previous, music: nextMusic } : previous)
      showToast(`音乐列表已更新（${nextMusic.playlistIds.length} 首）`, startPlaying && draftTrackIds.length ? true : undefined)
      onClose()
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setApplying(false)
    }
  }

  const musicControl = async (action: 'next' | 'previous' | 'toggle') => {
    onWake()
    try {
      const music = await api.musicCommand(action)
      setState((previous) => previous ? { ...previous, music } : previous)
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  return (
    <>
      <div className="display-settings-scrim playlist-dialog-scrim" onClick={() => { onWake(); onClose() }} />
      <section className="playlist-dialog" role="dialog" aria-modal="true" aria-label="图片和音乐列表" data-testid="playlist-dialog" onPointerDown={onWake}>
        <header className="playlist-dialog-header">
          <div>
            <span className="display-settings-eyebrow">PLAYBACK LISTS</span>
            <h2>图片与音乐列表</h2>
          </div>
          <button type="button" className="playlist-close-btn" aria-label="关闭列表窗口" onClick={onClose}><X size={20} /></button>
        </header>

        <div className="playlist-tabs" role="tablist" aria-label="列表类型">
          <button
            type="button"
            role="tab"
            aria-selected={listTab === 'photos'}
            className={listTab === 'photos' ? 'active' : ''}
            onClick={() => { setListTab('photos'); setActionError('') }}
          >
            <ImageIcon size={18} /><span>图片列表</span><em>已选 {draftPhotoIds.length}/{photos.length}</em>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listTab === 'music'}
            className={listTab === 'music' ? 'active' : ''}
            onClick={() => { setListTab('music'); setActionError('') }}
          >
            <Music2 size={18} /><span>音乐列表</span><em>已选 {draftTrackIds.length}/{tracks.length}</em>
          </button>
        </div>

        {listTab === 'photos' ? (
          <div className="playlist-pane" data-testid="photo-list-editor">
            <div className="playlist-toolbar-row">
              <div className="picker-chip-row" aria-label="按相册筛选">
                <button type="button" className={albumFilter === ALL_ALBUMS ? 'active' : ''} onClick={() => setAlbumFilter(ALL_ALBUMS)}>全部 ({photos.length})</button>
                {albumNames.map((name) => (
                  <button key={name} type="button" className={albumFilter === name ? 'active' : ''} onClick={() => setAlbumFilter(name)}>{name} ({photoCountByAlbum.get(name)})</button>
                ))}
              </div>
              <div className="picker-toolbar">
                <button type="button" disabled={!filteredPhotos.length} onClick={() => setDraftPhotoIds((prev) => [...new Set([...prev, ...filteredPhotos.map((item) => item.id)])])}>全选当前</button>
                <button type="button" disabled={!draftPhotoIds.length} onClick={() => setDraftPhotoIds([])}>清空勾选</button>
                <button type="button" onClick={() => { setAlbumFilter(ALL_ALBUMS); setDraftPhotoIds(photos.map((item) => item.id)) }}>全选所有照片</button>
              </div>
            </div>
            <div className="playlist-scroll-area">
              {filteredPhotos.length ? (
                <div className="photo-picker-grid" aria-label="图片选择列表">
                  {filteredPhotos.map((item) => {
                    const checked = draftPhotoSet.has(item.id)
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`photo-pick-item ${checked ? 'selected' : ''}`}
                        aria-pressed={checked}
                        data-photo-id={item.id}
                        onClick={() => setDraftPhotoIds((prev) => checked ? prev.filter((id) => id !== item.id) : [...prev, item.id])}
                      >
                        <img src={item.thumbnailUrl} alt={item.originalName} loading="lazy" draggable={false} />
                        <span className="photo-pick-badge">{checked && <Check size={12} strokeWidth={3} />}</span>
                        <span className="photo-pick-name">{item.originalName}</span>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <p className="picker-empty">当前相册还没有照片</p>
              )}
            </div>
            <div className="playlist-footer">
              <span className="playlist-footer-hint">{actionError || `已勾选 ${draftPhotoIds.length} 张照片，幻灯片只从这里播放`}</span>
              <div className="picker-actions">
                <button type="button" className="picker-secondary-btn" disabled={applying} onClick={() => void applyPhotoList(false)}>仅保存列表</button>
                <button type="button" className="picker-primary-btn" disabled={applying} onClick={() => void applyPhotoList(true)}>
                  {applying && <LoaderCircle size={14} className="animate-spin" />}保存并播放 ({draftPhotoIds.length})
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="playlist-pane" data-testid="music-list-editor">
            <div className="playlist-toolbar-row">
              <div className="music-mini-transport" role="group" aria-label="列表内音乐播放控制">
                <button type="button" disabled={!tracks.length} onClick={() => void musicControl('previous')} aria-label="列表内上一首"><SkipBack size={16} />上一首</button>
                <button type="button" disabled={!tracks.length} onClick={() => void musicControl('toggle')} aria-label="列表内播放暂停">
                  {state?.music.isPlaying ? <Pause size={16} /> : <Play size={16} />}{state?.music.isPlaying ? '暂停' : '播放'}
                </button>
                <button type="button" disabled={!tracks.length} onClick={() => void musicControl('next')} aria-label="列表内下一首"><SkipForward size={16} />下一首</button>
              </div>
              <div className="picker-toolbar">
                <button type="button" disabled={!tracks.length} onClick={() => setDraftTrackIds(tracks.map((track) => track.id))}>全选音乐</button>
                <button type="button" disabled={!draftTrackIds.length} onClick={() => setDraftTrackIds([])}>清空勾选</button>
              </div>
            </div>
            <div className="playlist-scroll-area">
              <p className="playlist-now-playing">
                正在播放：<strong>{currentTrack?.title || '无'}</strong>
                {state?.music.currentTrackId && !draftTrackSet.has(state.music.currentTrackId) ? '（当前曲不在新列表中，切歌后将按新列表播放）' : ''}
              </p>
              {tracks.length ? (
                <ul className="settings-track-list" aria-label="音乐列表勾选">
                  {tracks.map((track) => {
                    const checked = draftTrackSet.has(track.id)
                    return (
                      <li key={track.id}>
                        <button
                          type="button"
                          className={`settings-track-row ${checked ? 'selected' : ''}`}
                          aria-pressed={checked}
                          data-track-id={track.id}
                          onClick={() => setDraftTrackIds((prev) => checked ? prev.filter((id) => id !== track.id) : [...prev, track.id])}
                        >
                          <span className={`track-check-box ${checked ? 'checked' : ''}`}>{checked && <Check size={12} strokeWidth={3} />}</span>
                          <span className="settings-track-title">{track.title}</span>
                          {state?.music.currentTrackId === track.id && <span className="track-playing-tag">{state.music.isPlaying ? '播放中' : '当前曲'}</span>}
                          <span className="settings-track-duration">{track.duration ? formatDuration(track.duration) : ''}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="picker-empty">音乐库为空，可在左上角音乐按钮面板上传本地音乐</p>
              )}
            </div>
            <div className="playlist-footer">
              <span className="playlist-footer-hint">{actionError || `已勾选 ${draftTrackIds.length} 首音乐，自动切歌只从这里循环`}</span>
              <div className="picker-actions">
                <button type="button" className="picker-secondary-btn" disabled={applying} onClick={() => void applyMusicList(false)}>保存音乐列表</button>
                <button type="button" className="picker-primary-btn" disabled={applying} onClick={() => void applyMusicList(true)}>保存并播放 ({draftTrackIds.length})</button>
              </div>
            </div>
          </div>
        )}
      </section>
    </>
  )
}
