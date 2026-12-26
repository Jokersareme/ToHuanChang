import path from 'node:path'

export const MUSIC_TYPES = new Map([
  ['.mp3', 'audio/mpeg'],
  ['.m4a', 'audio/mp4'],
  ['.aac', 'audio/aac'],
  ['.flac', 'audio/flac'],
  ['.wav', 'audio/wav'],
  ['.ogg', 'audio/ogg'],
  ['.oga', 'audio/ogg'],
  ['.opus', 'audio/opus'],
])

export const MUSIC_EXTENSION_RE = /\.(mp3|m4a|aac|flac|wav|ogg|oga|opus)$/i

export function isAudioFileName(name) {
  return MUSIC_EXTENSION_RE.test(String(name || ''))
}

export function hasAudioSignature(buffer, extension) {
  if (!buffer || buffer.length < 12) return false
  const ascii = (start, end) => buffer.subarray(start, end).toString('latin1')
  switch (extension) {
    case '.mp3':
      return ascii(0, 3) === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
    case '.wav':
      return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE'
    case '.flac':
      return ascii(0, 4) === 'fLaC'
    case '.ogg':
    case '.oga':
    case '.opus':
      return ascii(0, 4) === 'OggS'
    case '.m4a':
      return ascii(4, 8) === 'ftyp'
    case '.aac':
      return ascii(4, 8) === 'ftyp' || (buffer[0] === 0xff && (buffer[1] & 0xf6) === 0xf0)
    default:
      return false
  }
}

export class MusicController {
  constructor(store) {
    this.store = store
  }

  get state() {
    return this.store.db.music
  }

  touch() {
    this.state.updatedAt = new Date().toISOString()
  }

  validPlaylist(ids) {
    const active = new Set(this.store.db.musicTracks.map((track) => track.id))
    return [...new Set(ids)].filter((id) => typeof id === 'string' && active.has(id))
  }

  poolTracks() {
    const playlist = new Set(this.state.playlistIds)
    return this.store.db.musicTracks.filter((track) => playlist.has(track.id))
  }

  sanitize() {
    const tracks = this.store.db.musicTracks
    if (!Array.isArray(this.state.playlistIds)) {
      this.state.playlistIds = tracks.map((track) => track.id)
    }
    const validPlaylist = this.validPlaylist(this.state.playlistIds)
    const changedPlaylist = validPlaylist.length !== this.state.playlistIds.length
      || validPlaylist.some((id, index) => id !== this.state.playlistIds[index])
    this.state.playlistIds = validPlaylist

    if (!tracks.length) {
      const changed = changedPlaylist || this.state.isPlaying !== false || this.state.currentTrackId !== null
      this.state.isPlaying = false
      this.state.currentTrackId = null
      return changed
    }

    const pool = this.poolTracks()
    if (!pool.length) {
      const changed = changedPlaylist || this.state.isPlaying !== false
      this.state.isPlaying = false
      if (!tracks.some((track) => track.id === this.state.currentTrackId)) {
        this.state.currentTrackId = tracks[0].id
        return true
      }
      return changed
    }

    if (!pool.some((track) => track.id === this.state.currentTrackId)) {
      this.state.currentTrackId = pool[0].id
      return true
    }
    return changedPlaylist
  }

  async start() {
    if (this.sanitize()) {
      this.touch()
      await this.store.persist()
    }
    return this.state
  }

  async play(trackId) {
    if (trackId !== undefined && trackId !== null) {
      if (typeof trackId !== 'string') throw Object.assign(new Error('trackId 必须是字符串'), { status: 400 })
      this.store.getMusicTrack(trackId)
      if (!this.state.playlistIds.includes(trackId)) this.state.playlistIds.push(trackId)
      this.state.currentTrackId = trackId
    }
    if (this.store.db.musicTracks.length === 0) {
      throw Object.assign(new Error('音乐库为空，请先上传本地音乐'), { status: 400 })
    }
    this.sanitize()
    if (!this.poolTracks().length) {
      throw Object.assign(new Error('播放列表为空，请先勾选要播放的音乐'), { status: 400 })
    }
    this.state.isPlaying = true
    this.touch()
    await this.store.persist()
    return this.state
  }

  async pause() {
    this.state.isPlaying = false
    this.touch()
    await this.store.persist()
    return this.state
  }

  async next(direction = 1) {
    const tracks = this.poolTracks()
    if (!tracks.length) throw Object.assign(new Error('音乐库为空，请先上传本地音乐'), { status: 400 })

    let nextId
    if (this.state.order === 'random' && direction === 1 && tracks.length > 1) {
      const alternatives = tracks.map((track) => track.id).filter((id) => id !== this.state.currentTrackId)
      nextId = alternatives[Math.floor(Math.random() * alternatives.length)]
    } else {
      const currentIndex = tracks.findIndex((track) => track.id === this.state.currentTrackId)
      const base = currentIndex === -1 ? (direction === 1 ? -1 : 0) : currentIndex
      nextId = tracks[(base + direction + tracks.length) % tracks.length].id
    }

    this.state.currentTrackId = nextId
    this.touch()
    await this.store.persist()
    return this.state
  }

  async command(action) {
    if (action === 'next') return this.next(1)
    if (action === 'previous') return this.next(-1)
    if (action === 'pause') return this.pause()
    if (action === 'resume') return this.play()
    if (action === 'toggle') return this.state.isPlaying ? this.pause() : this.play()
    throw Object.assign(new Error('不支持的音乐播放命令'), { status: 400 })
  }

  async update(patch) {
    if (patch.order !== undefined) {
      if (!['sequential', 'random', 'single'].includes(patch.order)) {
        throw Object.assign(new Error('音乐播放顺序无效'), { status: 400 })
      }
      this.state.order = patch.order
    }
    if (patch.volume !== undefined) {
      const volume = Number(patch.volume)
      if (!Number.isInteger(volume) || volume < 0 || volume > 100) {
        throw Object.assign(new Error('音量须为 0～100 的整数'), { status: 400 })
      }
      this.state.volume = volume
    }
    if (patch.playlistIds !== undefined) {
      if (!Array.isArray(patch.playlistIds)) throw Object.assign(new Error('playlistIds 必须是数组'), { status: 400 })
      this.state.playlistIds = this.validPlaylist(patch.playlistIds)
    }
    if (patch.currentTrackId !== undefined && patch.currentTrackId !== null) {
      this.store.getMusicTrack(patch.currentTrackId)
      this.state.currentTrackId = patch.currentTrackId
    }
    this.sanitize()
    this.touch()
    await this.store.persist()
    return this.state
  }
}
