export interface Photo {
  id: string
  originalName: string
  album: string
  size: number
  mime: string
  width: number
  height: number
  createdAt: string
  deletedAt: string | null
  imageUrl: string
  thumbnailUrl: string
}

export interface PlaybackState {
  selectedIds: string[]
  order: 'sequential' | 'random'
  intervalSeconds: number
  fit: 'contain' | 'cover'
  isPlaying: boolean
  currentPhotoId: string | null
  updatedAt: string
}

export interface RuntimeState {
  mode: 'standalone' | 'picframe3'
  connected: boolean | null
  lastError: string | null
  freeBytes: number | null
  totalBytes: number | null
  photoCount: number
  allowShutdown: boolean
}

export interface Album {
  name: string
  count: number
}

export interface FrameState {
  photos: Photo[]
  trash: Photo[]
  albums: Album[]
  playback: PlaybackState
  runtime: RuntimeState
}

export interface UploadResult {
  imported: Photo[]
  failed: Array<{ name: string; error: string }>
}
