import { Download, FileArchive, FileAudio, FileText, FileVideo, RotateCcw, Trash2 } from 'lucide-react'
import type { StoredFile } from '@/types'
import { formatBytes } from '@/lib/format'

interface FileCardProps {
  item: StoredFile
  trashed?: boolean
  onTrash: () => void
  onRestore: () => void
  onPurge: () => void
}

export function FileCard({ item, trashed, onTrash, onRestore, onPurge }: FileCardProps) {
  const ext = (item.originalName.split('.').pop() || '').toLowerCase()
  const kind = item.mime.includes('pdf') || ext === 'pdf' ? 'pdf'
    : item.mime.startsWith('video/') || ['mp4', 'mov', 'mkv', 'avi'].includes(ext) ? 'video'
    : item.mime.startsWith('audio/') || ['mp3', 'wav', 'flac'].includes(ext) ? 'audio'
    : ['zip', 'rar', '7z', 'tar', 'gz'].includes(ext) ? 'archive'
    : ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md'].includes(ext) ? 'doc' : 'other'

  const Icon = kind === 'archive' ? FileArchive : kind === 'video' ? FileVideo : kind === 'audio' ? FileAudio : FileText

  return (
    <article className={`file-card group ${trashed ? 'file-card-trashed' : ''}`} data-kind={kind}>
      <div className="file-card-visual">
        <div className="file-type-badge"><Icon size={30} strokeWidth={1.7} /><span>{(ext || 'FILE').toUpperCase().slice(0, 5)}</span></div>
        {!trashed && <a className="file-download-pill" href={item.downloadUrl} download={item.originalName} aria-label={`下载 ${item.originalName}`}><Download size={14} />下载文件</a>}
      </div>
      <div className="photo-meta">
        <div className="min-w-0">
          <h3 title={item.originalName}>{item.originalName}</h3>
          <p>{item.album} · {formatBytes(item.size)}</p>
        </div>
        {trashed ? (
          <div className="flex shrink-0 gap-1">
            <button className="icon-button" onClick={onRestore} title="恢复文件" aria-label="恢复文件"><RotateCcw size={16} /></button>
            <button className="icon-button danger" onClick={onPurge} title="永久删除" aria-label="永久删除文件"><Trash2 size={16} /></button>
          </div>
        ) : (
          <button className="icon-button subtle" onClick={onTrash} title="移入回收站" aria-label={`移除文件 ${item.originalName}`}><Trash2 size={16} /></button>
        )}
      </div>
    </article>
  )
}
