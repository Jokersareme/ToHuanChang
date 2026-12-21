import express from 'express'
import multer from 'multer'
import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { resolveConfig } from './config.mjs'
import { PhotoStore } from './store.mjs'
import { PicframeAdapter } from './picframe.mjs'
import { PlaybackController } from './playback.mjs'

const asyncRoute = (handler) => (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)

function publicPhoto(photo) {
  return {
    ...photo,
    storedName: undefined,
    trashName: undefined,
    imageUrl: `/media/photos/${photo.id}`,
    thumbnailUrl: `/media/thumbs/${photo.id}.jpg`,
  }
}

export async function createApplication(overrides = {}) {
  const config = resolveConfig(overrides)
  const store = await new PhotoStore(config).init()
  const adapter = new PicframeAdapter(config, (photo) => store.photoPath(photo))
  const playback = new PlaybackController(store, adapter)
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

  const upload = multer({
    dest: config.tempDir,
    limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 200 },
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
    const albums = store.db.albums.map((name) => ({
      name,
      count: active.filter((photo) => photo.album === name).length,
    }))
    return {
      photos: active.map(publicPhoto),
      trash: store.deletedPhotos().map(publicPhoto),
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

  app.get('/media/thumbs/:file', asyncRoute(async (request, response) => {
    if (!/^[0-9a-f-]{36}\.jpg$/.test(request.params.file)) return response.status(400).end()
    response.sendFile(path.join(config.thumbDir, request.params.file))
  }))

  app.post('/api/albums', asyncRoute(async (request, response) => {
    const name = await store.createAlbum(request.body.name)
    response.status(201).json({ name })
  }))

  app.post('/api/upload', upload.array('photos', 200), asyncRoute(async (request, response) => {
    const files = request.files || []
    if (!files.length) throw Object.assign(new Error('没有收到照片'), { status: 400 })
    const imported = []
    const failed = []
    for (const file of files) {
      let originalName = file.originalname
      try {
        const decoded = Buffer.from(originalName, 'latin1').toString('utf8')
        if (!decoded.includes('�')) originalName = decoded
      } catch {
        // Keep the original filename if it is not UTF-8.
      }
      try {
        imported.push(publicPhoto(await store.importFile(file.path, originalName, request.body.album || '收藏', { move: true })))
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

  app.put('/api/playback', asyncRoute(async (request, response) => {
    response.json(await playback.update(request.body))
  }))

  app.post('/api/playback/play', asyncRoute(async (request, response) => {
    response.json(await playback.play(request.body.selectedIds))
  }))

  app.post('/api/playback/command', asyncRoute(async (request, response) => {
    response.json(await playback.command(request.body.action))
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

  return { app, config, store, adapter, playback }
}
