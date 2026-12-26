import express from 'express'
import multer from 'multer'
import os from 'node:os'
import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { resolveConfig } from './config.mjs'
import { PhotoStore } from './store.mjs'
import { PicframeAdapter } from './picframe.mjs'
import { PlaybackController } from './playback.mjs'
import { MusicController, isAudioFileName } from './music.mjs'
import { importDirectory, importMusicDirectory, isLoopbackAddress } from './directory-import.mjs'

const asyncRoute = (handler) => (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)

function publicPhoto(photo) {
  return {
    ...photo,
    storedName: undefined,
    trashName: undefined,
    kind: 'image',
    imageUrl: `/media/photos/${photo.id}`,
    displayUrl: `/media/display/${photo.id}`,
    backdropUrl: `/media/backdrop/${photo.id}`,
    thumbnailUrl: `/media/thumbs/${photo.id}.jpg`,
  }
}

function publicFile(item) {
  return {
    ...item,
    storedName: undefined,
    trashName: undefined,
    kind: 'file',
    downloadUrl: `/api/files/${item.id}/download`,
  }
}

function publicMusicTrack(track) {
  return {
    ...track,
    storedName: undefined,
    kind: 'music',
    streamUrl: `/media/music/${track.id}`,
  }
}

function decodeUploadName(raw) {
  let name = String(raw || '')
  try {
    const decoded = Buffer.from(name, 'latin1').toString('utf8')
    if (!decoded.includes(String.fromCharCode(0xfffd))) name = decoded
  } catch {
    // Keep original filename when not UTF-8 encoded by multipart client.
  }
  return name
}

function lanIPv4Addresses() {
  const addresses = []
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    if (!entries || /^(lo|lo0)$/i.test(name)) continue
    for (const entry of entries) {
      const family = typeof entry.family === 'string' ? entry.family : `IPv${entry.family}`
      if (family !== 'IPv4' || entry.internal || entry.address.startsWith('169.254.')) continue
      const priority = /^(wlan|wl|eth|en)/i.test(name) ? 0 : 1
      addresses.push({ address: entry.address, priority })
    }
  }
  return addresses
    .sort((a, b) => a.priority - b.priority)
    .map((entry) => entry.address)
    .filter((address, index, all) => all.indexOf(address) === index)
}

export async function createApplication(overrides = {}) {
  const config = resolveConfig(overrides)
  const store = await new PhotoStore(config).init()
  const adapter = new PicframeAdapter(config, (photo) => store.photoPath(photo))
  const playback = new PlaybackController(store, adapter)
  const music = new MusicController(store)
  await music.start()
  store.on('changed', () => playback.schedule())
  const app = express()

  app.disable('x-powered-by')
  app.use(express.json({ limit: '1mb' }))

  if (config.appUser || config.appPassword) {
    app.use((request, response, next) => {
      const expected = `Basic ${Buffer.from(`${config.appUser}:${config.appPassword}`).toString('base64')}`
      if (request.headers.authorization !== expected) {
        response.set('WWW-Authenticate', 'Basic realm="Local Photo Frame"')
        return response.status(401).json({ error: '需要访问账号和密码' })
      }
      next()
    })
  }

  const maxFileMb = Number(process.env.MAX_FILE_UPLOAD_MB || 200)
  const upload = multer({
    dest: config.tempDir,
    limits: { fileSize: maxFileMb * 1024 * 1024, files: 200 },
  })

  async function diskInfo() {
    try {
      const stat = await fs.statfs(config.dataDir)
      return { freeBytes: stat.bavail * stat.bsize, totalBytes: stat.blocks * stat.bsize }
    } catch {
      return { freeBytes: null, totalBytes: null }
    }
  }

  async function statePayload() {
    const active = store.activePhotos()
    const activeFiles = store.activeFiles()
    const albums = store.db.albums.map((name) => ({
      name,
      count: active.filter((photo) => photo.album === name).length + activeFiles.filter((item) => item.album === name).length,
    }))
    return {
      photos: active.map(publicPhoto),
      trash: store.deletedPhotos().map(publicPhoto),
      files: activeFiles.map(publicFile),
      fileTrash: store.deletedFiles().map(publicFile),
      musicTracks: store.db.musicTracks.map(publicMusicTrack),
      music: store.db.music,
      albums,
      playback: store.db.playback,
      runtime: {
        ...(await adapter.health()),
        ...(await diskInfo()),
        photoCount: active.length,
        allowShutdown: process.env.ALLOW_SHUTDOWN === 'true' && process.platform === 'linux',
      },
    }
  }

  app.get('/api/state', asyncRoute(async (_request, response) => {
    response.json(await statePayload())
  }))

  app.get('/api/health', asyncRoute(async (_request, response) => {
    response.json({ ok: true, runtime: (await statePayload()).runtime })
  }))

  app.get('/api/events', asyncRoute(async (request, response) => {
    response.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    })
    const send = async () => response.write(`event: state\ndata: ${JSON.stringify(await statePayload())}\n\n`)
    await send()
    const heartbeat = setInterval(() => response.write(': heartbeat\n\n'), 20_000)
    store.on('changed', send)
    request.on('close', () => {
      clearInterval(heartbeat)
      store.off('changed', send)
    })
  }))

  app.get('/media/photos/:id', asyncRoute(async (request, response) => {
    const photo = store.getPhoto(request.params.id, true)
    const file = photo.deletedAt
      ? path.join(config.trashDir, photo.trashName)
      : store.photoPath(photo)
    response.sendFile(file)
  }))

  app.get('/media/display/:id', asyncRoute(async (request, response) => {
    const photo = store.getPhoto(request.params.id, true)
    const file = await store.ensureDisplayImage(photo, 'display')
    response.sendFile(file, { maxAge: '1h' })
  }))

  app.get('/media/backdrop/:id', asyncRoute(async (request, response) => {
    const photo = store.getPhoto(request.params.id, true)
    const file = await store.ensureDisplayImage(photo, 'backdrop')
    response.sendFile(file, { maxAge: '1h' })
  }))

  app.get('/media/thumbs/:file', asyncRoute(async (request, response) => {
    if (!/^[0-9a-f-]{36}\.jpg$/.test(request.params.file)) return response.status(400).end()
    response.sendFile(path.join(config.thumbDir, request.params.file))
  }))

  app.get('/media/music/:id', asyncRoute(async (request, response) => {
    const track = store.getMusicTrack(request.params.id)
    response.sendFile(store.musicTrackPath(track), { headers: { 'Content-Type': track.mime, 'Accept-Ranges': 'bytes' } })
  }))

  app.post('/api/albums', asyncRoute(async (request, response) => {
    const name = await store.createAlbum(request.body.name)
    response.status(201).json({ name })
  }))

  app.post('/api/upload', upload.array('photos', 200), asyncRoute(async (request, response) => {
    const files = request.files || []
    if (!files.length) throw Object.assign(new Error('没有收到文件'), { status: 400 })
    const imported = []
    const failed = []
    const album = request.body.album || '收藏'
    for (const file of files) {
      const originalName = decodeUploadName(file.originalname)
      try {
        const isImage = /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(originalName) || String(file.mimetype || '').startsWith('image/')
        if (isImage) {
          if (file.size > config.maxUploadMb * 1024 * 1024) {
            throw Object.assign(new Error(`图片超过单张 ${config.maxUploadMb}MB 上限`), { status: 413 })
          }
          imported.push(publicPhoto(await store.importFile(file.path, originalName, album, { move: true })))
        } else if (isAudioFileName(originalName)) {
          imported.push(publicMusicTrack(await store.importMusicTrack(file.path, originalName, { move: true })))
        } else {
          imported.push(publicFile(await store.importBinaryFile(file.path, originalName, album, {
            move: true,
            mime: file.mimetype || 'application/octet-stream',
            maxBytes: maxFileMb * 1024 * 1024,
          })))
        }
      } catch (error) {
        await fs.unlink(file.path).catch(() => {})
        failed.push({ name: originalName, error: error.message })
      }
    }
    if (imported.length && adapter.mode === 'picframe3') {
      try {
        await adapter.rescan()
      } catch (error) {
        failed.push({ name: 'picframe3 索引', error: `照片已入库，但重新扫描失败：${error.message}` })
      }
    }
    response.status(imported.length ? 201 : 400).json({ imported, failed })
  }))

  app.post('/api/import', asyncRoute(async (request, response) => {
    if (!isLoopbackAddress(request.socket.remoteAddress)) {
      throw Object.assign(new Error('目录导入接口仅允许本机调用'), { status: 403 })
    }
    const { directory, album } = request.body || {}
    const result = await importDirectory(store, directory, album || 'U盘导入')
    if (result.imported.length && adapter.mode === 'picframe3') {
      try {
        await adapter.rescan()
      } catch (error) {
        result.failed.push({ file: 'picframe3 索引', error: `照片已入库，但重新扫描失败：${error.message}` })
      }
    }
    response.status(result.imported.length ? 201 : 400).json({
      imported: result.imported.map(publicPhoto),
      failed: result.failed,
      skippedNonImages: result.skippedNonImages,
    })
  }))

  app.post('/api/photos/:id/display', asyncRoute(async (request, response) => {
    response.json(await playback.show(request.params.id))
  }))

  app.post('/api/photos/:id/trash', asyncRoute(async (request, response) => {
    const photo = await store.trashPhoto(request.params.id)
    if (!store.db.playback.isPlaying) await adapter.pause()
    if (adapter.mode === 'picframe3') await adapter.rescan()
    response.json(publicPhoto(photo))
  }))

  app.post('/api/photos/:id/restore', asyncRoute(async (request, response) => {
    const photo = await store.restorePhoto(request.params.id)
    if (adapter.mode === 'picframe3') await adapter.rescan()
    response.json(publicPhoto(photo))
  }))

  app.delete('/api/photos/:id', asyncRoute(async (request, response) => {
    await store.purgePhoto(request.params.id)
    if (adapter.mode === 'picframe3') await adapter.rescan()
    response.status(204).end()
  }))

  app.get('/api/files/:id/download', asyncRoute(async (request, response) => {
    const item = store.getFile(request.params.id, true)
    response.download(item.deletedAt ? path.join(config.trashDir, item.trashName) : store.filePath(item), item.originalName)
  }))

  app.post('/api/files/:id/trash', asyncRoute(async (request, response) => {
    response.json(publicFile(await store.trashFile(request.params.id)))
  }))

  app.post('/api/files/:id/restore', asyncRoute(async (request, response) => {
    response.json(publicFile(await store.restoreFile(request.params.id)))
  }))

  app.delete('/api/files/:id', asyncRoute(async (request, response) => {
    await store.purgeFile(request.params.id)
    response.status(204).end()
  }))

  app.get('/api/network-info', (request, response) => {
    const hostHeader = request.headers.host || ''
    const match = hostHeader.match(/:(\d+)$/)
    const port = match ? Number(match[1]) : Number(process.env.PORT || 7100)
    const ips = lanIPv4Addresses()
    const autoUrls = ips.map((ip) => `http://${ip}:${port}`)
    const autoUploadUrls = ips.map((ip) => `http://${ip}:${port}/upload`)
    const configuredUpload = config.uploadUrl || (config.publicUrl ? `${config.publicUrl}/upload` : '')
    response.json({
      urls: config.publicUrl ? [...new Set([config.publicUrl, ...autoUrls])] : autoUrls,
      uploadUrls: configuredUpload ? [...new Set([configuredUpload, ...autoUploadUrls])] : autoUploadUrls,
      configured: Boolean(config.publicUrl || config.uploadUrl),
    })
  })

  app.put('/api/playback', asyncRoute(async (request, response) => {
    response.json(await playback.update(request.body))
  }))

  app.post('/api/playback/play', asyncRoute(async (request, response) => {
    response.json(await playback.play(request.body.selectedIds))
  }))

  app.post('/api/playback/command', asyncRoute(async (request, response) => {
    response.json(await playback.command(request.body.action))
  }))

  app.post('/api/music/upload', upload.array('music', 100), asyncRoute(async (request, response) => {
    const files = request.files || []
    if (!files.length) throw Object.assign(new Error('没有收到音乐文件'), { status: 400 })
    const imported = []
    const failed = []
    for (const file of files) {
      const originalName = decodeUploadName(file.originalname)
      try {
        imported.push(publicMusicTrack(await store.importMusicTrack(file.path, originalName, { move: true })))
      } catch (error) {
        await fs.unlink(file.path).catch(() => {})
        failed.push({ name: originalName, error: error.message })
      }
    }
    response.status(imported.length ? 201 : 400).json({ imported, failed })
  }))

  app.post('/api/music/import', asyncRoute(async (request, response) => {
    if (!isLoopbackAddress(request.socket.remoteAddress)) {
      throw Object.assign(new Error('目录导入接口仅允许本机调用'), { status: 403 })
    }
    const result = await importMusicDirectory(store, request.body?.directory)
    response.status(result.imported.length ? 201 : 400).json({
      imported: result.imported.map(publicMusicTrack),
      failed: result.failed,
      skippedNonAudio: result.skippedNonAudio,
    })
  }))

  app.post('/api/music/play', asyncRoute(async (request, response) => {
    response.json(await music.play(request.body?.trackId))
  }))

  app.post('/api/music/command', asyncRoute(async (request, response) => {
    response.json(await music.command(request.body?.action))
  }))

  app.put('/api/music', asyncRoute(async (request, response) => {
    response.json(await music.update(request.body || {}))
  }))

  app.patch('/api/music/:id', asyncRoute(async (request, response) => {
    response.json(publicMusicTrack(await store.updateMusicTrack(request.params.id, request.body || {})))
  }))

  app.delete('/api/music/:id', asyncRoute(async (request, response) => {
    await store.deleteMusicTrack(request.params.id)
    response.status(204).end()
  }))

  app.post('/api/sync', asyncRoute(async (_request, response) => {
    response.json(await adapter.rescan())
  }))

  app.post('/api/shutdown', asyncRoute(async (request, response) => {
    if (process.env.ALLOW_SHUTDOWN !== 'true' || process.platform !== 'linux') {
      throw Object.assign(new Error('网页关机未启用；如需使用，请在树莓派上明确设置 ALLOW_SHUTDOWN=true'), { status: 403 })
    }
    if (request.body.confirm !== '关闭电子相框') throw Object.assign(new Error('关机确认文字不正确'), { status: 400 })
    response.json({ ok: true, message: '系统正在安全关机' })
    setTimeout(() => {
      const child = spawn('systemctl', ['poweroff'], { stdio: 'ignore' })
      child.on('error', (error) => console.error('安全关机失败：', error))
    }, 500)
  }))

  app.use('/api', (_request, response) => response.status(404).json({ error: '接口不存在' }))

  app.use((error, _request, response, _next) => {
    const status = error.status || (error instanceof multer.MulterError ? 400 : 500)
    if (status >= 500) console.error(error)
    response.status(status).json({ error: error.message || '服务器处理失败' })
  })

  return { app, config, store, adapter, playback, music }
}
