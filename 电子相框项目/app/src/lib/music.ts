import type { MusicOrder } from '@/types'

export const MUSIC_ACCEPT = '.mp3,.m4a,.aac,.flac,.wav,.ogg,.oga,.opus'
export const MUSIC_MAX_MB = 50

const MUSIC_EXT_RE = /\.(mp3|m4a|aac|flac|wav|ogg|oga|opus)$/i

export function isAudioFile(file: File) {
  return MUSIC_EXT_RE.test(file.name)
}

export const MUSIC_ORDER_LABEL: Record<MusicOrder, string> = {
  sequential: '列表循环',
  random: '随机播放',
  single: '单曲循环',
}

export function nextMusicOrder(order: MusicOrder): MusicOrder {
  return order === 'sequential' ? 'random' : order === 'random' ? 'single' : 'sequential'
}

export function validateMusicFiles(incoming: File[]): { accepted: File[]; rejected: number } {
  const accepted: File[] = []
  let rejected = 0
  for (const file of incoming) {
    if (!isAudioFile(file) || file.size === 0 || file.size > MUSIC_MAX_MB * 1024 * 1024) rejected += 1
    else accepted.push(file)
  }
  return { accepted: accepted.slice(0, 100), rejected }
}
