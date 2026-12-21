import { Check, Eye, RotateCcw, Trash2 } from 'lucide-react'
import type { Photo } from '@/types'
import { formatBytes } from '@/lib/format'

interface PhotoCardProps {
  photo: Photo
  selected: boolean
  trashed?: boolean
  onSelect: () => void
  onDisplay: () => void
  onTrash: () => void
  onRestore: () => void
  onPurge: () => void
}

export function PhotoCard({ photo, selected, trashed, onSelect, onDisplay, onTrash, onRestore, onPurge }: PhotoCardProps) {
  return (
    <article className={`photo-card group ${selected && !trashed ? 'photo-card-selected' : ''}`}>
      <button className="photo-preview" onClick={onDisplay} aria-label={`展示 ${photo.originalName}`}>
        <img src={photo.thumbnailUrl} alt={photo.originalName} loading="lazy" />
        <span className="photo-hover-action"><Eye size={16} />展示此张</span>
        <span className="photo-dimensions">{photo.width} × {photo.height}</span>
      </button>
      {!trashed && (
        <button
          className={`selection-button ${selected ? 'selection-button-active' : ''}`}
          onClick={onSelect}
          aria-label={selected ? `取消选择 ${photo.originalName}` : `选择 ${photo.originalName}`}
          aria-pressed={selected}
        >
          {selected && <Check size={16} strokeWidth={3} />}
        </button>
      )}
      <div className="photo-meta">
        <div className="min-w-0">
          <h3 title={photo.originalName}>{photo.originalName}</h3>
          <p>{photo.album} · {formatBytes(photo.size)}</p>
        </div>
        {trashed ? (
          <div className="flex shrink-0 gap-1">
            <button className="icon-button" onClick={onRestore} title="恢复照片" aria-label="恢复照片"><RotateCcw size={16} /></button>
            <button className="icon-button danger" onClick={onPurge} title="永久删除" aria-label="永久删除"><Trash2 size={16} /></button>
          </div>
        ) : (
          <button className="icon-button subtle" onClick={onTrash} title="移入回收站" aria-label="移入回收站"><Trash2 size={16} /></button>
        )}
      </div>
    </article>
  )
}
