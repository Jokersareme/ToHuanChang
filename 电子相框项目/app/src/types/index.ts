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
  kind?: 'image'
  imageUrl: string
  displayUrl: string
  backdropUrl: string
  thumbnailUrl: string
}

export interface StoredFile {
  id: string
  originalName: string
  album: string
  size: number
  mime: string
  kind: 'file'
  createdAt: string
  deletedAt: string | null
  downloadUrl: string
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

export type MusicOrder = 'sequential' | 'random' | 'single'

export interface MusicTrack {
  id: string
  title: string
  originalName: string
  size: number
  mime: string
  duration: number | null
  createdAt: string
  kind: 'music'
  streamUrl: string
}

export interface MusicState {
  order: MusicOrder
  isPlaying: boolean
  currentTrackId: string | null
  playlistIds: string[]
  volume: number
  updatedAt: string
}

export interface FrameState {
  photos: Photo[]
  trash: Photo[]
  files: StoredFile[]
  fileTrash: StoredFile[]
  musicTracks: MusicTrack[]
  music: MusicState
  albums: Album[]
  playback: PlaybackState
  runtime: RuntimeState
}

export interface NetworkInfo {
  urls: string[]
  uploadUrls: string[]
  configured?: boolean
}

export interface UploadResult {
  imported: Array<{ id: string; originalName: string; kind?: string }>
  failed: Array<{ name: string; error: string }>
}
