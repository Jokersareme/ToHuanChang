import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import fs from 'node:fs/promises'
import sharp from 'sharp'

const FORMATS = new Map([
  ['jpeg', ['jpg', 'image/jpeg']],
  ['png', ['png', 'image/png']],
  ['webp', ['webp', 'image/webp']],
  ['gif', ['gif', 'image/gif']],
])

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
  }

  async init() {
    await Promise.all([
      fs.mkdir(this.config.photoRoot, { recursive: true }),
      fs.mkdir(this.config.trashDir, { recursive: true }),
      fs.mkdir(this.config.thumbDir, { recursive: true }),
      fs.mkdir(this.config.tempDir, { recursive: true }),
    ])

    try {
      const saved = JSON.parse(await fs.readFile(this.config.dbPath, 'utf8'))
      if (saved.version !== 1 || !Array.isArray(saved.photos)) throw new Error('不支持的数据版本')
      this.db = { ...initialDatabase(), ...saved }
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
    this.db.photos = this.db.photos.filter((item) => item.id !== id)
    await this.persist()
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
