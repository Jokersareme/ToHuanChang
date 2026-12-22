import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, CheckCircle2, CloudUpload, FileArchive, FileText, FileUp, ImagePlus, LoaderCircle, Monitor, Music, Plus, X } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { uploadMusic, uploadPhotos } from '@/lib/api'
import { isAudioFile, MUSIC_ACCEPT } from '@/lib/music'
import { useFrameState } from '@/hooks/useFrameState'
import { formatBytes } from '@/lib/format'
import '../App.css'

const FORBIDDEN_EXT = /\.(exe|bat|cmd|com|msi|ps1|sh|scr|dll|lnk|vbs|jar)$/i

function isImageFile(file: File) {
  return /\.(jpe?g|png|webp|gif)$/i.test(file.name) || file.type.startsWith('image/')
}

function SelectedRow({ file, disabled, onRemove }: { file: File; disabled: boolean; onRemove: () => void }) {
  const preview = useMemo(() => (isImageFile(file) ? URL.createObjectURL(file) : ''), [file])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const ext = (file.name.split('.').pop() || '文件').toUpperCase().slice(0, 5)

  return (
    <li className="mobile-file-row">
      {preview ? (
        <img src={preview} alt={file.name} className="mobile-file-thumb" />
      ) : (
        <span className="mobile-file-badge">{file.type.includes('pdf') || ext === 'PDF' ? <FileText size={20} /> : file.type.includes('zip') ? <FileArchive size={20} /> : <span>{ext}</span>}</span>
      )}
      <div className="mobile-file-info">
        <strong title={file.name}>{file.name}</strong>
        <span>{isImageFile(file) ? '照片' : isAudioFile(file) ? '音乐 · 存入音乐库' : '文件'} · {formatBytes(file.size)}</span>
      </div>
      <button type="button" aria-label={`移除 ${file.name}`} disabled={disabled} onClick={onRemove}><X size={17} /></button>
    </li>
  )
}

export default function UploadPage() {
  const { state, refresh } = useFrameState()
  const [album, setAlbum] = useState('手机上传')
  const [newAlbum, setNewAlbum] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<{ imported: number; failed: Array<{ name: string; error: string }> } | null>(null)

  const albumOptions = useMemo(() => {
    const base = ['手机上传', ...(state?.albums.map((item) => item.name) || [])]
    return [...new Set(base)]
  }, [state?.albums])

  const targetAlbum = album === '__new__' ? newAlbum.trim() : album
  const totalSize = files.reduce((sum, file) => sum + file.size, 0)

  const addFiles = (incoming: FileList | null, imagesOnly: boolean) => {
    if (!incoming?.length) return
    const list = Array.from(incoming)
    const rejected = list.filter((file) => FORBIDDEN_EXT.test(file.name) || (imagesOnly && !isImageFile(file)) || file.size === 0)
    const accepted = list.filter((file) => !rejected.includes(file))
    if (rejected.length) toast.warning(`已跳过 ${rejected.length} 个不可上传的文件（可执行脚本、空文件或格式不符）`)
    setResult(null)
    setFiles((previous) => [...previous, ...accepted].slice(0, 200))
  }

  const submit = async () => {
    if (!files.length || uploading) return
    const audioFiles = files.filter(isAudioFile)
    const nonAudioFiles = files.filter((file) => !isAudioFile(file))
    if (nonAudioFiles.length && !targetAlbum) return toast.error('请填写相册名称')
    setUploading(true)
    setProgress(0)
    try {
      let importedCount = 0
      const failed: Array<{ name: string; error: string }> = []
      if (audioFiles.length) {
        const musicResponse = await uploadMusic(audioFiles, (percent) => setProgress(Math.round(percent * (nonAudioFiles.length ? 0.5 : 1))))
        importedCount += musicResponse.imported.length
        failed.push(...musicResponse.failed)
      }
      if (nonAudioFiles.length) {
        const response = await uploadPhotos(nonAudioFiles, targetAlbum, (percent) => setProgress(nonAudioFiles.length && audioFiles.length ? 50 + Math.round(percent / 2) : percent))
        importedCount += response.imported.length
        failed.push(...response.failed)
      }
      setResult({ imported: importedCount, failed })
      setFiles([])
      await refresh()
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : '上传失败，请检查与相框的网络连接')
    } finally {
      setUploading(false)
    }
  }

  return (
    <main className="mobile-upload-page">
      <div className="mobile-upload-wrap">
        <header className="mobile-upload-header">
          <Link to="/" className="mobile-back-link"><ArrowLeft size={18} />相册管理</Link>
          <span className="mobile-live-pill"><span className={`live-dot ${state ? 'online' : ''}`} />{state ? '已连接相框' : '连接中…'}</span>
        </header>

        <section className="mobile-upload-hero">
          <span className="mobile-eyebrow">LOCAL PHOTO FRAME</span>
          <h1>上传照片与文件</h1>
          <p>直接存入相框本地存储，不经过任何云端服务器</p>
        </section>

        <section className="mobile-upload-card">
          <label className="mobile-card-label" htmlFor="mobile-album-select">保存到相册</label>
          <select id="mobile-album-select" className="mobile-native-select" value={album} disabled={uploading} onChange={(event) => setAlbum(event.target.value)}>
            {albumOptions.map((name) => <option key={name} value={name}>{name}</option>)}
            <option value="__new__">＋ 新建相册…</option>
          </select>
          {album === '__new__' && (
            <input className="mobile-text-input" value={newAlbum} maxLength={40} placeholder="输入新相册名称，例如：家人精选" onChange={(event) => setNewAlbum(event.target.value)} />
          )}
        </section>

        {result && (
          <section className={`mobile-result-card ${result.failed.length ? 'has-failures' : ''}`}>
            <CheckCircle2 size={28} />
            <div>
              <h2>{result.failed.length ? `已入库 ${result.imported} 项，${result.failed.length} 项未通过` : `成功上传 ${result.imported} 项到相框`}</h2>
              <p>{result.imported > 0 ? '相框管理页和全屏页已实时同步。非图片文件保存在相册的文件列表中。' : '所有文件均未通过校验，请查看下方原因。'}</p>
              {result.failed.map((item) => <p key={item.name} className="mobile-fail-line">• {item.name}：{item.error}</p>)}
            </div>
          </section>
        )}

        <section className="mobile-upload-card">
          <div className="mobile-pick-grid">
            <label className={`mobile-pick-button ${uploading ? 'disabled' : ''}`}>
              <ImagePlus size={24} />
              <span>选择照片</span>
              <small>JPG / PNG / WebP / GIF</small>
              <input className="hidden" type="file" multiple accept=".jpg,.jpeg,.png,.webp,.gif,image/jpeg,image/png,image/webp,image/gif" disabled={uploading} onChange={(event) => { addFiles(event.target.files, true); event.target.value = '' }} />
            </label>
            <label className={`mobile-pick-button secondary ${uploading ? 'disabled' : ''}`}>
              <FileUp size={24} />
              <span>选择其他文件</span>
              <small>PDF / 文档 / 压缩包等</small>
              <input className="hidden" type="file" multiple disabled={uploading} onChange={(event) => { addFiles(event.target.files, false); event.target.value = '' }} />
            </label>
          </div>
          <label className={`mobile-pick-button secondary music-pick-wide ${uploading ? 'disabled' : ''}`}>
            <Music size={20} />
            <span>选择本地音乐</span>
            <small>MP3 / FLAC / WAV / M4A 等 · 自动存入音乐库，不占相册</small>
            <input className="hidden" type="file" multiple accept={MUSIC_ACCEPT} data-testid="mobile-music-input" disabled={uploading} onChange={(event) => { addFiles(event.target.files, false); event.target.value = '' }} />
          </label>

          {files.length > 0 && (
            <div className="mobile-selected-block">
              <div className="mobile-selected-head"><span>已选 {files.length} 项（共 {formatBytes(totalSize)}）</span><button type="button" disabled={uploading} onClick={() => setFiles([])}>清空</button></div>
              <ul className="mobile-file-list">
                {files.map((file, index) => (
                  <SelectedRow key={`${file.name}-${file.lastModified}-${index}`} file={file} disabled={uploading} onRemove={() => setFiles((previous) => previous.filter((_, i) => i !== index))} />
                ))}
              </ul>
            </div>
          )}

          {uploading && (
            <div className="mobile-progress-block">
              <div className="mobile-progress-track"><div className="mobile-progress-bar" style={{ width: `${progress}%` }} /></div>
              <p>{progress < 100 ? `正在传输到相框… ${progress}%` : '正在校验文件并生成缩略图…'}</p>
            </div>
          )}

          <button type="button" className="mobile-submit-button" disabled={!files.length || !targetAlbum || uploading} onClick={() => void submit()}>
            {uploading ? <><LoaderCircle size={19} className="animate-spin" />正在上传…</> : <><CloudUpload size={20} />上传到相框{files.length ? `（${files.length}）` : ''}</>}
          </button>
        </section>

        <footer className="mobile-upload-tips">
          <p><strong>说明：</strong>照片单张上限 20MB，其他文件单文件上限默认 200MB；单批最多 200 个。可执行文件（.exe/.bat/.sh 等）出于安全原因不支持上传。</p>
          <Link to="/display" className="mobile-open-display"><Monitor size={16} />打开相框全屏展示</Link>
          {state && <p className="mobile-count-note"><Plus size={12} />当前相框共有 {state.photos.length} 张照片、{state.files.length} 个文件</p>}
        </footer>
      </div>
    </main>
  )
}
