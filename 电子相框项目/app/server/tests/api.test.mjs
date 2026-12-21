import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import sharp from 'sharp'
import { createApplication } from '../app.mjs'

async function imageBuffer(color) {
  return sharp({ create: { width: 80, height: 60, channels: 3, background: color } }).png().toBuffer()
}

test('照片上传、选中播放、回收站和配置校验的完整接口流程', async (context) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'photo-frame-test-'))
  const { app, playback, store } = await createApplication({ dataDir, seedSamples: false })
  const server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const base = `http://127.0.0.1:${address.port}`

  context.after(async () => {
    playback.stop()
    await new Promise((resolve) => server.close(resolve))
    await fs.rm(dataDir, { recursive: true, force: true })
  })

  async function request(route, options) {
    const response = await fetch(`${base}${route}`, options)
    const body = response.status === 204 ? null : await response.json()
    return { response, body }
  }

  let result = await request('/api/state')
  assert.equal(result.response.status, 200)
  assert.equal(result.body.photos.length, 0)
  assert.equal(result.body.runtime.mode, 'standalone')

  result = await request('/api/albums', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '接口测试' }),
  })
  assert.equal(result.response.status, 201)

  const form = new FormData()
  form.append('album', '接口测试')
  form.append('photos', new Blob([await imageBuffer('#e76f51')], { type: 'image/png' }), '第一张.png')
  form.append('photos', new Blob([await imageBuffer('#2a9d8f')], { type: 'image/png' }), '第二张.png')
  form.append('photos', new Blob([await imageBuffer('#457b9d')], { type: 'image/png' }), '第三张.png')
  form.append('photos', new Blob(['not an image'], { type: 'image/jpeg' }), '伪装图片.jpg')
  result = await request('/api/upload', { method: 'POST', body: form })
  assert.equal(result.response.status, 201)
  assert.equal(result.body.imported.length, 3)
  assert.equal(result.body.failed.length, 1)

  result = await request('/api/state')
  const photos = result.body.photos
  assert.equal(photos.length, 3)
  assert.equal(result.body.albums.find((album) => album.name === '接口测试').count, 3)
  for (const photo of photos) {
    assert.equal(photo.width, 80)
    const thumbnail = await fetch(`${base}${photo.thumbnailUrl}`)
    assert.equal(thumbnail.status, 200)
    assert.equal(thumbnail.headers.get('content-type'), 'image/jpeg')
  }

  result = await request(`/api/photos/${photos[1].id}/display`, { method: 'POST' })
  assert.equal(result.body.currentPhotoId, photos[1].id)
  assert.equal(result.body.isPlaying, false)

  const selectedIds = [photos[1].id, photos[2].id]
  result = await request('/api/playback/play', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selectedIds }),
  })
  assert.equal(result.body.isPlaying, true)
  assert.deepEqual(result.body.selectedIds, selectedIds)

  result = await request('/api/playback/command', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'next' }),
  })
  assert.equal(result.body.currentPhotoId, photos[2].id)
  result = await request('/api/playback/command', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'previous' }),
  })
  assert.equal(result.body.currentPhotoId, photos[1].id)

  result = await request('/api/playback', {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ intervalSeconds: 2 }),
  })
  assert.equal(result.response.status, 400)
  result = await request('/api/playback/command', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'pause' }),
  })
  assert.equal(result.body.isPlaying, false)

  result = await request(`/api/photos/${photos[0].id}`, { method: 'DELETE' })
  assert.equal(result.response.status, 409)
  result = await request(`/api/photos/${photos[0].id}/trash`, { method: 'POST' })
  assert.equal(result.response.status, 200)
  result = await request('/api/state')
  assert.equal(result.body.photos.length, 2)
  assert.equal(result.body.trash.length, 1)
  result = await request(`/api/photos/${photos[0].id}/restore`, { method: 'POST' })
  assert.equal(result.response.status, 200)
  result = await request(`/api/photos/${photos[0].id}/trash`, { method: 'POST' })
  assert.equal(result.response.status, 200)
  result = await request(`/api/photos/${photos[0].id}`, { method: 'DELETE' })
  assert.equal(result.response.status, 204)
  assert.equal(store.activePhotos().length, 2)

  const invalid = new FormData()
  invalid.append('album', '../越界目录')
  invalid.append('photos', new Blob([await imageBuffer('#ffffff')], { type: 'image/png' }), '测试.png')
  result = await request('/api/upload', { method: 'POST', body: invalid })
  assert.equal(result.response.status, 400)
  assert.equal(result.body.failed.length, 1)
})
