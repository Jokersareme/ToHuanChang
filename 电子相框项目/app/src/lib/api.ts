import type { FrameState, MusicState, MusicTrack, NetworkInfo, PlaybackState, UploadResult } from '@/types'

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options)
  const body = response.status === 204 ? null : await response.json()
  if (!response.ok) throw new Error(body?.error || `请求失败（${response.status}）`)
  return body as T
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
})

export const api = {
  state: () => request<FrameState>('/api/state'),
  networkInfo: () => request<NetworkInfo>('/api/network-info'),
  trashFile: (id: string) => request(`/api/files/${id}/trash`, { method: 'POST' }),
  restoreFile: (id: string) => request(`/api/files/${id}/restore`, { method: 'POST' }),
  purgeFile: (id: string) => request(`/api/files/${id}`, { method: 'DELETE' }),
  display: (id: string) => request<PlaybackState>(`/api/photos/${id}/display`, { method: 'POST' }),
  trash: (id: string) => request(`/api/photos/${id}/trash`, { method: 'POST' }),
  restore: (id: string) => request(`/api/photos/${id}/restore`, { method: 'POST' }),
  purge: (id: string) => request(`/api/photos/${id}`, { method: 'DELETE' }),
  createAlbum: (name: string) => request('/api/albums', json('POST', { name })),
  updatePlayback: (patch: Partial<PlaybackState>) => request<PlaybackState>('/api/playback', json('PUT', patch)),
  play: (selectedIds?: string[]) => request<PlaybackState>('/api/playback/play', json('POST', { selectedIds })),
  command: (action: 'next' | 'previous' | 'pause' | 'resume' | 'toggle') =>
    request<PlaybackState>('/api/playback/command', json('POST', { action })),
  musicPlay: (trackId?: string) => request<MusicState>('/api/music/play', json('POST', { trackId })),
  musicCommand: (action: 'next' | 'previous' | 'pause' | 'resume' | 'toggle') =>
    request<MusicState>('/api/music/command', json('POST', { action })),
  updateMusic: (patch: Partial<MusicState>) => request<MusicState>('/api/music', json('PUT', patch)),
  updateMusicTrack: (id: string, patch: { title?: string; duration?: number }) =>
    request<MusicTrack>(`/api/music/${id}`, json('PATCH', patch)),
  deleteMusicTrack: (id: string) => request(`/api/music/${id}`, { method: 'DELETE' }),
}

export function uploadMusic(files: File[], onProgress: (percent: number) => void): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const data = new FormData()
    files.forEach((file) => data.append('music', file, file.name))
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/music/upload')
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100))
    })
    xhr.addEventListener('load', () => {
      try {
        const body = JSON.parse(xhr.responseText)
        if (xhr.status >= 200 && xhr.status < 300) resolve(body)
        else reject(new Error(body.error || body.failed?.map((item: { error: string }) => item.error).join('；') || '音乐上传失败'))
      } catch {
        reject(new Error('服务器返回了无法识别的音乐上传结果'))
      }
    })
    xhr.addEventListener('error', () => reject(new Error('音乐上传连接中断，请检查网络后重试')))
    xhr.send(data)
  })
}

export function uploadPhotos(
  files: File[],
  album: string,
  onProgress: (percent: number) => void,
): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const data = new FormData()
    data.append('album', album)
    files.forEach((file) => data.append('photos', file, file.name))
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/upload')
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100))
    })
    xhr.addEventListener('load', () => {
      try {
        const body = JSON.parse(xhr.responseText)
        if (xhr.status >= 200 && xhr.status < 300) resolve(body)
        else reject(new Error(body.error || body.failed?.map((item: { error: string }) => item.error).join('；') || '上传失败'))
      } catch {
        reject(new Error('服务器返回了无法识别的上传结果'))
      }
    })
    xhr.addEventListener('error', () => reject(new Error('上传连接中断，请检查网络后重试')))
    xhr.send(data)
  })
}
