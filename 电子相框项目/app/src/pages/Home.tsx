import { useMemo, useState } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Images,
  LoaderCircle,
  Menu,
  Monitor,
  Music,
  Pause,
  Play,
  Plus,
  QrCode,
  Search,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import '../App.css'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PhotoCard } from '@/components/PhotoCard'
import { FileCard } from '@/components/FileCard'
import { UploadQrCode } from '@/components/UploadQrCode'
import { UploadDialog } from '@/components/UploadDialog'
import { MusicLibrary } from '@/components/MusicLibrary'
import { api } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { useFrameState } from '@/hooks/useFrameState'
import type { PlaybackState, Photo } from '@/types'

const ALL_PHOTOS = '全部照片'
const TRASH = '回收站'
const MUSIC_LIBRARY = '音乐库'

export default function Home() {
  const { state, setState, refresh, error, live } = useFrameState()
  const [selectedAlbum, setSelectedAlbum] = useState('测试相册')
  const [search, setSearch] = useState('')
  const [uploadOpen, setUploadOpen] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  const [albumOpen, setAlbumOpen] = useState(false)
  const [newAlbum, setNewAlbum] = useState('')
  const [navigationOpen, setNavigationOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const photos = useMemo(() => {
    if (!state) return []
    const source = selectedAlbum === TRASH
      ? state.trash
      : state.photos.filter((photo) => selectedAlbum === ALL_PHOTOS || photo.album === selectedAlbum)
    const query = search.trim().toLocaleLowerCase('zh-CN')
    return source
      .filter((photo) => !query || `${photo.originalName} ${photo.album}`.toLocaleLowerCase('zh-CN').includes(query))
      .sort((a, b) => a.originalName.localeCompare(b.originalName, 'zh-CN', { numeric: true }))
  }, [state, selectedAlbum, search])

  const files = useMemo(() => {
    if (!state) return []
    const allFiles = state.files || []
    const allFileTrash = state.fileTrash || []
    const source = selectedAlbum === TRASH
      ? allFileTrash
      : allFiles.filter((item) => selectedAlbum === ALL_PHOTOS || item.album === selectedAlbum)
    const query = search.trim().toLocaleLowerCase('zh-CN')
    return source
      .filter((item) => !query || `${item.originalName} ${item.album}`.toLocaleLowerCase('zh-CN').includes(query))
      .sort((a, b) => a.originalName.localeCompare(b.originalName, 'zh-CN', { numeric: true }))
  }, [state, selectedAlbum, search])

  const updatePlayback = (playback: PlaybackState) => {
    setState((previous) => previous ? { ...previous, playback } : previous)
  }

  const run = async (action: () => Promise<void>, success?: string) => {
    setBusy(true)
    try {
      await action()
      if (success) toast.success(success)
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  const command = (action: 'next' | 'previous' | 'pause' | 'resume' | 'toggle') =>
    run(async () => updatePlayback(await api.command(action)))

  const selectPhoto = (photo: Photo) => run(async () => {
    const selected = state?.playback.selectedIds || []
    const selectedIds = selected.includes(photo.id) ? selected.filter((id) => id !== photo.id) : [...selected, photo.id]
    updatePlayback(await api.updatePlayback({ selectedIds }))
  })

  const selectVisible = () => run(async () => {
    const selected = state?.playback.selectedIds || []
    const visibleIds = photos.map((photo) => photo.id)
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.includes(id))
    const selectedIds = allSelected
      ? selected.filter((id) => !visibleIds.includes(id))
      : [...new Set([...selected, ...visibleIds])]
    updatePlayback(await api.updatePlayback({ selectedIds }))
  })

  const createAlbum = () => run(async () => {
    await api.createAlbum(newAlbum)
    await refresh()
    setSelectedAlbum(newAlbum.trim())
    setNewAlbum('')
    setAlbumOpen(false)
  }, '相册已创建')

  if (!state) {
    return (
      <main className="loading-screen">
        <div className="loading-mark"><Images size={30} /></div>
        {error ? (
          <><h1>无法连接相框服务</h1><p>{error}</p><Button onClick={() => void refresh()}>重新连接</Button></>
        ) : (
          <><LoaderCircle className="animate-spin text-sky-600" /><p>正在打开本地相册…</p></>
        )}
      </main>
    )
  }

  const selectedIds = state.playback.selectedIds
  const currentPhoto = state.photos.find((photo) => photo.id === state.playback.currentPhotoId)
  const allVisibleSelected = photos.length > 0 && photos.every((photo) => selectedIds.includes(photo.id))
  const modeConnected = state.runtime.mode === 'standalone' || state.runtime.connected

  return (
    <div className="app-shell">
      {navigationOpen && <button className="navigation-backdrop" aria-label="关闭导航" onClick={() => setNavigationOpen(false)} />}
      <aside className={`sidebar ${navigationOpen ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><Images size={23} /></div>
          <div><strong>本地电子相框</strong><span>PHOTO FRAME</span></div>
          <button className="ml-auto lg:hidden" onClick={() => setNavigationOpen(false)} aria-label="关闭导航"><X size={20} /></button>
        </div>

        <Button className="sidebar-upload" onClick={() => setUploadOpen(true)}><Upload size={17} />导入照片</Button>

        <nav className="album-navigation" aria-label="相册导航">
          <p className="navigation-label">照片库</p>
          <button className={selectedAlbum === ALL_PHOTOS ? 'active' : ''} onClick={() => { setSelectedAlbum(ALL_PHOTOS); setNavigationOpen(false) }}>
            <Images size={17} /><span>{ALL_PHOTOS}</span><em>{state.photos.length}</em>
          </button>
          {state.albums.map((album) => (
            <button key={album.name} className={selectedAlbum === album.name ? 'active' : ''} onClick={() => { setSelectedAlbum(album.name); setNavigationOpen(false) }}>
              <ImageIcon size={17} /><span>{album.name}</span><em>{album.count}</em>
            </button>
          ))}
          <button className="new-album-button" onClick={() => setAlbumOpen(true)}><Plus size={16} /><span>新建相册</span></button>
        </nav>

        <nav className="album-navigation mt-4" aria-label="系统导航">
          <p className="navigation-label">管理</p>
          <button className={selectedAlbum === MUSIC_LIBRARY ? 'active' : ''} onClick={() => { setSelectedAlbum(MUSIC_LIBRARY); setNavigationOpen(false) }} data-testid="nav-music">
            <Music size={17} /><span>{MUSIC_LIBRARY}</span><em>{state.musicTracks?.length || 0}</em>
          </button>
          <button className={selectedAlbum === TRASH ? 'active' : ''} onClick={() => { setSelectedAlbum(TRASH); setNavigationOpen(false) }}>
            <Trash2 size={17} /><span>{TRASH}</span><em>{state.trash.length + (state.fileTrash?.length || 0)}</em>
          </button>
        </nav>

        <div className="sidebar-status">
          <div className="status-line"><HardDrive size={16} /><span>本地可用空间</span></div>
          <strong>{formatBytes(state.runtime.freeBytes)}</strong>
          <div className={`connection-pill ${modeConnected ? '' : 'offline'}`} title={state.runtime.lastError || ''}>
            {modeConnected ? <Wifi size={14} /> : <WifiOff size={14} />}
            {state.runtime.mode === 'standalone' ? '独立预览模式' : state.runtime.connected ? 'picframe3 已连接' : 'picframe3 连接失败'}
          </div>
          <p><span className={`live-dot ${live ? 'online' : ''}`} />{live ? '状态实时同步' : '正在使用轮询同步'}</p>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <button className="mobile-menu" onClick={() => setNavigationOpen(true)} aria-label="打开导航"><Menu size={22} /></button>
          <div className="topbar-title">
            <h1>{selectedAlbum}</h1>
            <p>{selectedAlbum === MUSIC_LIBRARY ? `共 ${state.musicTracks.length} 首本地音乐 · 支持网页上传与扫码上传` : selectedAlbum === TRASH ? '内容仍可恢复，永久删除前请再次确认' : files.length ? `共 ${photos.length} 张照片、${files.length} 个文件 · 已选择 ${selectedIds.length} 张` : `共 ${photos.length} 张照片 · 已选择 ${selectedIds.length} 张`}</p>
          </div>
          <div className="topbar-actions">
            <Button variant="outline" onClick={() => setQrOpen(true)}><QrCode size={16} /><span className="hidden md:inline">扫码上传</span></Button>
            {selectedAlbum !== MUSIC_LIBRARY && <Button variant="outline" onClick={() => setUploadOpen(true)}><Upload size={16} /><span className="hidden sm:inline">导入</span></Button>}
            <a href="/display" target="_blank" rel="noreferrer" className="button-primary"><Monitor size={17} /><span>打开全屏相框</span></a>
          </div>
        </header>

        <main className="content-area">
          {selectedAlbum === MUSIC_LIBRARY ? (
            <MusicLibrary state={state} setState={setState} onRefresh={refresh} />
          ) : (
          <>
          <section className="library-toolbar">
            <div className="search-box"><Search size={17} /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索当前照片库" aria-label="搜索照片" />{search && <button onClick={() => setSearch('')} aria-label="清空搜索"><X size={15} /></button>}</div>
            {selectedAlbum !== TRASH && (
              <div className="toolbar-buttons">
                <Button variant="ghost" onClick={selectVisible} disabled={!photos.length || busy}>{allVisibleSelected ? <X size={16} /> : <Check size={16} />}{allVisibleSelected ? '取消全选' : '全选当前'}</Button>
                <Button variant="ghost" onClick={() => run(async () => updatePlayback(await api.updatePlayback({ selectedIds: [] })))} disabled={!selectedIds.length}>清空选择</Button>
              </div>
            )}
          </section>

          {photos.length || files.length ? (
            <>
              {photos.length > 0 && (
                <section className="photo-grid" aria-label={`${selectedAlbum}照片列表`}>
                  {photos.map((photo) => (
                    <PhotoCard
                      key={photo.id}
                      photo={photo}
                      selected={selectedIds.includes(photo.id)}
                      trashed={selectedAlbum === TRASH}
                      onSelect={() => void selectPhoto(photo)}
                      onDisplay={() => void run(async () => updatePlayback(await api.display(photo.id)), `正在展示：${photo.originalName}`)}
                      onTrash={() => void run(async () => { await api.trash(photo.id); await refresh() }, '已移入回收站')}
                      onRestore={() => void run(async () => { await api.restore(photo.id); await refresh() }, '照片已恢复')}
                      onPurge={() => {
                        if (window.confirm(`永久删除“${photo.originalName}”？此操作无法撤销。`)) {
                          void run(async () => { await api.purge(photo.id); await refresh() }, '照片已永久删除')
                        }
                      }}
                    />
                  ))}
                </section>
              )}
              {files.length > 0 && (
                <section className={`file-grid ${photos.length ? 'mt-6' : ''}`} aria-label={`${selectedAlbum}文件列表`}>
                  {files.map((item) => (
                    <FileCard
                      key={item.id}
                      item={item}
                      trashed={selectedAlbum === TRASH}
                      onTrash={() => void run(async () => { await api.trashFile(item.id); await refresh() }, '文件已移入回收站')}
                      onRestore={() => void run(async () => { await api.restoreFile(item.id); await refresh() }, '文件已恢复')}
                      onPurge={() => {
                        if (window.confirm(`永久删除文件“${item.originalName}”？此操作无法撤销。`)) {
                          void run(async () => { await api.purgeFile(item.id); await refresh() }, '文件已永久删除')
                        }
                      }}
                    />
                  ))}
                </section>
              )}
            </>
          ) : (
            <section className="empty-library">
              <div><FolderPlus size={30} /></div>
              <h2>{search ? '没有匹配的照片' : selectedAlbum === TRASH ? '回收站是空的' : '这个相册还没有照片'}</h2>
              <p>{search ? '换一个关键词，或清空搜索后再试。' : selectedAlbum === TRASH ? '删除的照片会先保存在这里，不会立即永久删除。' : '导入几张照片，就能开始单张展示或幻灯片播放。'}</p>
              {!search && selectedAlbum !== TRASH && <Button onClick={() => setUploadOpen(true)}><Upload size={16} />导入第一张照片</Button>}
            </section>
          )}
          </>
          )}
        </main>

        {selectedAlbum !== TRASH && selectedAlbum !== MUSIC_LIBRARY && (
          <footer className="playback-dock">
            <div className="now-playing">
              <div className="now-playing-thumb">{currentPhoto ? <img src={currentPhoto.thumbnailUrl} alt="" /> : <ImageIcon size={20} />}</div>
              <div><span>当前画面</span><strong title={currentPhoto?.originalName}>{currentPhoto?.originalName || '尚未选择照片'}</strong></div>
            </div>
            <div className="playback-controls">
              <button onClick={() => void command('previous')} aria-label="上一张" disabled={!state.photos.length}><ChevronLeft size={22} /></button>
              <button className="play-toggle" onClick={() => void command('toggle')} aria-label={state.playback.isPlaying ? '暂停' : '播放'} disabled={!selectedIds.length && !state.playback.isPlaying}>
                {state.playback.isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
              </button>
              <button onClick={() => void command('next')} aria-label="下一张" disabled={!state.photos.length}><ChevronRight size={22} /></button>
            </div>
            <div className="playback-settings">
              <Select value={String(state.playback.intervalSeconds)} onValueChange={(value) => void run(async () => updatePlayback(await api.updatePlayback({ intervalSeconds: Number(value) })))}>
                <SelectTrigger className="w-[92px]" aria-label="播放间隔"><SelectValue /></SelectTrigger>
                <SelectContent>{[5, 10, 30, 60].map((seconds) => <SelectItem key={seconds} value={String(seconds)}>{seconds} 秒</SelectItem>)}</SelectContent>
              </Select>
              <Select value={state.playback.order} onValueChange={(value: 'sequential' | 'random') => void run(async () => updatePlayback(await api.updatePlayback({ order: value })))}>
                <SelectTrigger className="w-[104px]" aria-label="播放顺序"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="sequential">顺序播放</SelectItem><SelectItem value="random">随机播放</SelectItem></SelectContent>
              </Select>
              <Select value={state.playback.fit} onValueChange={(value: 'contain' | 'cover') => void run(async () => updatePlayback(await api.updatePlayback({ fit: value })))}>
                <SelectTrigger className="w-[104px]" aria-label="照片适配"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="contain">完整适应</SelectItem><SelectItem value="cover">填充屏幕</SelectItem></SelectContent>
              </Select>
            </div>
            <Button className="play-selected" disabled={!selectedIds.length || busy} onClick={() => void run(async () => updatePlayback(await api.play(selectedIds)), `开始播放 ${selectedIds.length} 张已选照片`)}>
              <Play size={17} fill="currentColor" />播放已选<span>{selectedIds.length}</span>
            </Button>
          </footer>
        )}
      </div>

      <UploadDialog
        key={`${selectedAlbum}-${uploadOpen}`}
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        albums={state.albums}
        currentAlbum={selectedAlbum === ALL_PHOTOS || selectedAlbum === TRASH || selectedAlbum === MUSIC_LIBRARY ? '收藏' : selectedAlbum}
        onUploaded={refresh}
      />

      <Dialog open={qrOpen} onOpenChange={setQrOpen}>
        <DialogContent className="sm:max-w-sm qr-dialog-content">
          <DialogHeader><DialogTitle>手机扫码上传</DialogTitle><DialogDescription>无需数据线或第三方网盘，照片和文件存进相册，音频自动进音乐库。</DialogDescription></DialogHeader>
          <UploadQrCode size={210} />
        </DialogContent>
      </Dialog>

      <Dialog open={albumOpen} onOpenChange={setAlbumOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>新建相册</DialogTitle><DialogDescription>相册对应本地照片目录，不会移动其他相册中的原图。</DialogDescription></DialogHeader>
          <Input autoFocus value={newAlbum} maxLength={40} placeholder="例如：家庭、旅行、2026 年夏天" onChange={(event) => setNewAlbum(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && newAlbum.trim()) createAlbum() }} />
          <DialogFooter><Button variant="outline" onClick={() => setAlbumOpen(false)}>取消</Button><Button onClick={createAlbum} disabled={!newAlbum.trim() || busy}>创建相册</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
