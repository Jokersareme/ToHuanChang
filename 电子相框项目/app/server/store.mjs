import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import fs from 'node:fs/promises'
import sharp from 'sharp'
import { MUSIC_TYPES, hasAudioSignature } from './music.mjs'

const FORMATS = new Map([
  ['jpeg', ['jpg', 'image/jpeg']],
  ['png', ['png', 'image/png']],
  ['webp', ['webp', 'image/webp']],
  ['gif', ['gif', 'image/gif']],
])

const FORBIDDEN_FILE_EXTENSIONS = new Set(['.exe', '.bat', '.cmd', '.com', '.msi', '.ps1', '.sh', '.scr', '.dll', '.lnk', '.vbs', '.jar'])

export function cleanAlbumName(value) {
  const name = String(value || '').trim()
  if (!name || name === '.' || name === '..' || name.length > 40 || /[\\/:*?"<>|\u0000-\u001f]/.test(name)) {
    throw Object.assign(new Error('相册名需为 1～40 个字符，且不能包含路径或系统保留字符'), { status: 400 })
  }
  return name
}

async function moveFile(source, target) {
  try {
    await fs.rename(source, target)
  } catch (error) {
    if (error.code !== 'EXDEV') throw error
    await fs.copyFile(source, target, fs.constants.COPYFILE_EXCL)
    await fs.unlink(source)
  }
}

function initialDatabase() {
  return {
    version: 1,
    albums: ['家庭', '旅行', '收藏', '测试相册'],
    photos: [],
    files: [],
    musicTracks: [],
    music: {
      order: 'sequential',
      isPlaying: false,
      currentTrackId: null,
      playlistIds: [],
      volume: 60,
      updatedAt: new Date().toISOString(),
    },
    playback: {
      selectedIds: [],
      order: 'sequential',
      intervalSeconds: 10,
      fit: 'contain',
      isPlaying: false,
      currentPhotoId: null,
      updatedAt: new Date().toISOString(),
    },
  }
}

export class PhotoStore extends EventEmitter {
  constructor(config) {
    super()
    this.config = config
    this.db = initialDatabase()
    this.writeQueue = Promise.resolve()
    this.cacheBuilds = new Map()
  }

  async init() {
    await Promise.all([
      fs.mkdir(this.config.photoRoot, { recursive: true }),
      fs.mkdir(this.config.fileRoot, { recursive: true }),
      fs.mkdir(this.config.musicDir, { recursive: true }),
      fs.mkdir(this.config.trashDir, { recursive: true }),
      fs.mkdir(this.config.thumbDir, { recursive: true }),
      fs.mkdir(this.config.displayCacheDir, { recursive: true }),
      fs.mkdir(this.config.tempDir, { recursive: true }),
    ])

    try {
      const saved = JSON.parse(await fs.readFile(this.config.dbPath, 'utf8'))
      if (saved.version !== 1 || !Array.isArray(saved.photos)) throw new Error('不支持的数据版本')
      this.db = { ...initialDatabase(), ...saved }
      this.db.files = Array.isArray(this.db.files) ? this.db.files : []
      this.db.musicTracks = Array.isArray(this.db.musicTracks) ? this.db.musicTracks : []
      this.db.music = { ...initialDatabase().music, ...(saved.music || {}) }
      if (!Array.isArray(saved.music?.playlistIds)) {
        this.db.music.playlistIds = this.db.musicTracks.map((track) => track.id)
      }
      this.db.playback = { ...initialDatabase().playback, ...saved.playback }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        const backup = `${this.config.dbPath}.broken-${Date.now()}`
        await fs.rename(this.config.dbPath, backup)
        console.error(`数据库无法读取，已备份到 ${backup}`, error)
      }
      await this.persist(false)
    }

    if (this.db.photos.length === 0 && this.config.seedSamples) await this.seedSamples()
    return this
  }

  async persist(notify = true) {
    const snapshot = JSON.stringify(this.db, null, 2)
    this.writeQueue = this.writeQueue.then(async () => {
      const temporary = `${this.config.dbPath}.tmp`
      await fs.writeFile(temporary, snapshot, 'utf8')
      await fs.rename(temporary, this.config.dbPath)
    })
    await this.writeQueue
    if (notify) this.emit('changed')
  }

  activePhotos() {
    return this.db.photos.filter((photo) => !photo.deletedAt)
  }

  deletedPhotos() {
    return this.db.photos.filter((photo) => photo.deletedAt)
  }

  getPhoto(id, includeDeleted = false) {
    const photo = this.db.photos.find((item) => item.id === id)
    if (!photo || (!includeDeleted && photo.deletedAt)) {
      throw Object.assign(new Error('照片不存在或已在回收站中'), { status: 404 })
    }
    return photo
  }

  photoPath(photo) {
    return path.join(this.config.photoRoot, photo.album, photo.storedName)
  }

  ensureDisplayImage(photo, variant = 'display') {
    const target = path.join(this.config.displayCacheDir, variant === 'backdrop' ? `${photo.id}-bg.jpg` : `${photo.id}.jpg`)
    if (this.cacheBuilds.has(target)) return this.cacheBuilds.get(target)
    const build = this.buildDisplayImage(photo, variant, target)
      .finally(() => this.cacheBuilds.delete(target))
    this.cacheBuilds.set(target, build)
    return build
  }

  async buildDisplayImage(photo, variant, target) {
    const source = photo.deletedAt
      ? path.join(this.config.trashDir, photo.trashName)
      : this.photoPath(photo)
    try {
      const [sourceStat, cacheStat] = await Promise.all([fs.stat(source), fs.stat(target)])
      if (cacheStat.mtimeMs >= sourceStat.mtimeMs) return target
    } catch {
      // Missing cache (or source) falls through to rebuild / sharp error.
    }
    const pipeline = sharp(source, { limitInputPixels: 50_000_000, animated: false }).rotate()
    if (variant === 'backdrop') {
      await pipeline
        .resize(96, 56, { fit: 'cover' })
        .blur(4)
        .modulate({ brightness: 0.55, saturation: 1.25 })
        .jpeg({ quality: 72 })
        .toFile(target)
    } else {
      await pipeline
        .resize({ width: 1280, height: 1200, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toFile(target)
    }
    return target
  }

  async createAlbum(value) {
    const name = cleanAlbumName(value)
    if (!this.db.albums.includes(name)) {
      this.db.albums.push(name)
      await fs.mkdir(path.join(this.config.photoRoot, name), { recursive: true })
      await this.persist()
    }
    return name
  }

  async importFile(sourcePath, originalName, albumName, { move = false } = {}) {
    const album = cleanAlbumName(albumName)
    const metadata = await sharp(sourcePath, { limitInputPixels: 50_000_000, animated: false }).metadata()
    const format = FORMATS.get(metadata.format)
    if (!format || !metadata.width || !metadata.height) {
      throw Object.assign(new Error('仅支持有效的 JPEG、PNG、WebP 和 GIF 图片'), { status: 415 })
    }

    const id = randomUUID()
    const [extension, mime] = format
    const storedName = `${Date.now()}-${id.slice(0, 8)}.${extension}`
    const albumDirectory = path.join(this.config.photoRoot, album)
    const target = path.join(albumDirectory, storedName)
    const thumbnail = path.join(this.config.thumbDir, `${id}.jpg`)
    await fs.mkdir(albumDirectory, { recursive: true })

    try {
      await sharp(sourcePath, { limitInputPixels: 50_000_000 })
        .rotate()
        .resize({ width: 640, height: 480, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 84 })
        .toFile(thumbnail)
      if (move) await moveFile(sourcePath, target)
      else await fs.copyFile(sourcePath, target, fs.constants.COPYFILE_EXCL)
    } catch (error) {
      await Promise.allSettled([fs.unlink(thumbnail), fs.unlink(target)])
      throw error
    }

    const stat = await fs.stat(target)
    const photo = {
      id,
      originalName: String(originalName || storedName).slice(0, 240),
      storedName,
      album,
      size: stat.size,
      mime,
      width: metadata.width,
      height: metadata.height,
      createdAt: new Date().toISOString(),
      deletedAt: null,
      trashName: null,
    }
    this.db.photos.push(photo)
    if (!this.db.albums.includes(album)) this.db.albums.push(album)
    await this.persist()
    return photo
  }

  async trashPhoto(id) {
    const photo = this.getPhoto(id)
    const trashName = `${photo.id}-${photo.storedName}`
    await moveFile(this.photoPath(photo), path.join(this.config.trashDir, trashName))
    photo.deletedAt = new Date().toISOString()
    photo.trashName = trashName
    const playback = this.db.playback
    playback.selectedIds = playback.selectedIds.filter((photoId) => photoId !== id)
    if (playback.currentPhotoId === id) {
      playback.currentPhotoId = null
      playback.isPlaying = false
    }
    await this.persist()
    return photo
  }

  async restorePhoto(id) {
    const photo = this.getPhoto(id, true)
    if (!photo.deletedAt || !photo.trashName) throw Object.assign(new Error('照片不在回收站中'), { status: 409 })
    const albumDirectory = path.join(this.config.photoRoot, photo.album)
    await fs.mkdir(albumDirectory, { recursive: true })
    let target = path.join(albumDirectory, photo.storedName)
    try {
      await fs.access(target)
      photo.storedName = `${Date.now()}-${randomUUID().slice(0, 8)}${path.extname(photo.storedName)}`
      target = path.join(albumDirectory, photo.storedName)
    } catch {
      // Original destination is available.
    }
    await moveFile(path.join(this.config.trashDir, photo.trashName), target)
    photo.deletedAt = null
    photo.trashName = null
    await this.persist()
    return photo
  }

  async purgePhoto(id) {
    const photo = this.getPhoto(id, true)
    if (!photo.deletedAt || !photo.trashName) throw Object.assign(new Error('只能永久删除回收站中的照片'), { status: 409 })
    await fs.unlink(path.join(this.config.trashDir, photo.trashName))
    await fs.unlink(path.join(this.config.thumbDir, `${id}.jpg`)).catch(() => {})
    await fs.unlink(path.join(this.config.displayCacheDir, `${id}.jpg`)).catch(() => {})
    await fs.unlink(path.join(this.config.displayCacheDir, `${id}-bg.jpg`)).catch(() => {})
    this.db.photos = this.db.photos.filter((item) => item.id !== id)
    await this.persist()
  }

  filePath(item) {
    return path.join(this.config.fileRoot, item.album, item.storedName)
  }

  activeFiles() {
    return this.db.files.filter((item) => !item.deletedAt)
  }

  deletedFiles() {
    return this.db.files.filter((item) => item.deletedAt)
  }

  getFile(id, includeDeleted = false) {
    const item = this.db.files.find((entry) => entry.id === id)
    if (!item || (!includeDeleted && item.deletedAt)) {
      throw Object.assign(new Error('文件不存在或已在回收站中'), { status: 404 })
    }
    return item
  }

  async importBinaryFile(sourcePath, originalName, albumName, { move = false, mime = 'application/octet-stream', maxBytes = 200 * 1024 * 1024 } = {}) {
    const album = cleanAlbumName(albumName)
    const label = String(originalName || '文件').slice(0, 240)
    if (FORBIDDEN_FILE_EXTENSIONS.has(path.extname(label).toLowerCase())) {
      throw Object.assign(new Error('出于安全原因不支持上传可执行或脚本文件'), { status: 415 })
    }
    const stat = await fs.stat(sourcePath)
    if (!stat.size) throw Object.assign(new Error('空文件已跳过'), { status: 400 })
    if (stat.size > maxBytes) {
      throw Object.assign(new Error(`文件超过单文件 ${Math.round(maxBytes / 1024 / 1024)}MB 上限`), { status: 413 })
    }

    const rawExt = path.extname(label).toLowerCase()
    const extension = /^\.[a-z0-9]{1,10}$/.test(rawExt) ? rawExt : '.bin'
    const id = randomUUID()
    const storedName = `${Date.now()}-${id.slice(0, 8)}${extension}`
    const target = path.join(this.config.fileRoot, album, storedName)
    await fs.mkdir(path.dirname(target), { recursive: true })
    try {
      if (move) await moveFile(sourcePath, target)
      else await fs.copyFile(sourcePath, target, fs.constants.COPYFILE_EXCL)
    } catch (error) {
      await fs.unlink(target).catch(() => {})
      throw error
    }

    const item = {
      id,
      originalName: label,
      storedName,
      album,
      size: stat.size,
      mime: String(mime || 'application/octet-stream').slice(0, 120),
      kind: 'file',
      createdAt: new Date().toISOString(),
      deletedAt: null,
      trashName: null,
    }
    this.db.files.push(item)
    if (!this.db.albums.includes(album)) this.db.albums.push(album)
    await this.persist()
    return item
  }

  async trashFile(id) {
    const item = this.getFile(id)
    const trashName = `${item.id}-${item.storedName}`
    await moveFile(this.filePath(item), path.join(this.config.trashDir, trashName))
    item.deletedAt = new Date().toISOString()
    item.trashName = trashName
    await this.persist()
    return item
  }

  async restoreFile(id) {
    const item = this.getFile(id, true)
    if (!item.deletedAt || !item.trashName) throw Object.assign(new Error('文件不在回收站中'), { status: 409 })
    const albumDirectory = path.join(this.config.fileRoot, item.album)
    await fs.mkdir(albumDirectory, { recursive: true })
    let target = path.join(albumDirectory, item.storedName)
    try {
      await fs.access(target)
      item.storedName = `${Date.now()}-${randomUUID().slice(0, 8)}${path.extname(item.storedName)}`
      target = path.join(albumDirectory, item.storedName)
    } catch {
      // Original destination is available.
    }
    await moveFile(path.join(this.config.trashDir, item.trashName), target)
    item.deletedAt = null
    item.trashName = null
    await this.persist()
    return item
  }

  async purgeFile(id) {
    const item = this.getFile(id, true)
    if (!item.deletedAt || !item.trashName) throw Object.assign(new Error('只能永久删除回收站中的文件'), { status: 409 })
    await fs.unlink(path.join(this.config.trashDir, item.trashName))
    this.db.files = this.db.files.filter((entry) => entry.id !== id)
    await this.persist()
  }

  musicTrackPath(track) {
    return path.join(this.config.musicDir, track.storedName)
  }

  getMusicTrack(id) {
    const track = this.db.musicTracks.find((entry) => entry.id === id)
    if (!track) throw Object.assign(new Error('音乐不存在'), { status: 404 })
    return track
  }

  async importMusicTrack(sourcePath, originalName, { move = false } = {}) {
    const label = String(originalName || '音乐').slice(0, 240)
    const ext = path.extname(label).toLowerCase()
    const mimeType = MUSIC_TYPES.get(ext)
    if (!mimeType) {
      throw Object.assign(new Error('仅支持 MP3、M4A、AAC、FLAC、WAV、OGG、OPUS 音频文件'), { status: 415 })
    }
    const stat = await fs.stat(sourcePath)
    if (!stat.size) throw Object.assign(new Error('空音频文件已跳过'), { status: 400 })
    const maxMb = this.config.maxMusicMb || 50
    if (stat.size > maxMb * 1024 * 1024) {
      throw Object.assign(new Error(`音乐超过单文件 ${maxMb}MB 上限`), { status: 413 })
    }

    const handle = await fs.open(sourcePath, 'r')
    let head
    try {
      const buffer = Buffer.alloc(32)
      const { bytesRead } = await handle.read(buffer, 0, 32, 0)
      head = buffer.subarray(0, bytesRead)
    } finally {
      await handle.close()
    }
    if (!hasAudioSignature(head, ext)) {
      throw Object.assign(new Error('文件内容与音频格式不符或文件已损坏'), { status: 415 })
    }

    const id = randomUUID()
    const storedName = `${Date.now()}-${id.slice(0, 8)}${ext}`
    const target = path.join(this.config.musicDir, storedName)
    await fs.mkdir(this.config.musicDir, { recursive: true })
    try {
      if (move) await moveFile(sourcePath, target)
      else await fs.copyFile(sourcePath, target, fs.constants.COPYFILE_EXCL)
    } catch (error) {
      await fs.unlink(target).catch(() => {})
      throw error
    }

    const title = (path.basename(label, ext) || label).trim().slice(0, 160) || '未命名音乐'
    const track = {
      id,
      title,
      originalName: label,
      storedName,
      size: stat.size,
      mime: mimeType,
      duration: null,
      createdAt: new Date().toISOString(),
    }
    this.db.musicTracks.push(track)
    if (!Array.isArray(this.db.music.playlistIds)) this.db.music.playlistIds = []
    if (!this.db.music.playlistIds.includes(id)) this.db.music.playlistIds.push(id)
    if (!this.db.music.currentTrackId) this.db.music.currentTrackId = id
    await this.persist()
    return track
  }

  async updateMusicTrack(id, patch = {}) {
    const track = this.getMusicTrack(id)
    if (patch.title !== undefined) {
      const title = String(patch.title || '').trim()
      if (!title || title.length > 160) throw Object.assign(new Error('音乐标题须为 1～160 个字符'), { status: 400 })
      track.title = title
    }
    if (patch.duration !== undefined) {
      const duration = patch.duration === null ? null : Number(patch.duration)
      if (duration !== null && (!Number.isFinite(duration) || duration <= 0 || duration > 86400)) {
        throw Object.assign(new Error('音乐时长无效'), { status: 400 })
      }
      track.duration = duration === null ? null : Math.round(duration * 10) / 10
    }
    await this.persist()
    return track
  }

  async deleteMusicTrack(id) {
    const track = this.getMusicTrack(id)
    const oldIndex = this.db.musicTracks.findIndex((entry) => entry.id === id)
    await fs.unlink(this.musicTrackPath(track)).catch((error) => {
      if (error.code !== 'ENOENT') throw error
    })
    this.db.musicTracks = this.db.musicTracks.filter((entry) => entry.id !== id)
    const music = this.db.music
    if (Array.isArray(music.playlistIds)) music.playlistIds = music.playlistIds.filter((trackId) => trackId !== id)
    if (music.currentTrackId === id) {
      if (!this.db.musicTracks.length) {
        music.currentTrackId = null
        music.isPlaying = false
      } else {
        music.currentTrackId = this.db.musicTracks[Math.min(oldIndex, this.db.musicTracks.length - 1)].id
      }
    }
    music.updatedAt = new Date().toISOString()
    await this.persist()
    return music
  }

  async seedSamples() {
    let files = []
    try {
      files = await fs.readdir(this.config.samplesDir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of files.filter((item) => item.isFile() && /\.(jpe?g|png)$/i.test(item.name)).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))) {
      await this.importFile(path.join(this.config.samplesDir, entry.name), entry.name, '测试相册')
    }
    const sampleIds = this.activePhotos().filter((photo) => photo.album === '测试相册').map((photo) => photo.id)
    this.db.playback.selectedIds = sampleIds.slice(0, 5)
    this.db.playback.currentPhotoId = sampleIds[0] || null
    await this.persist()
  }
}
