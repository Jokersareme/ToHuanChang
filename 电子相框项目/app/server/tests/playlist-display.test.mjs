import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import sharp from 'sharp'
import { createApplication } from '../app.mjs'

function makeTestWav(seconds = 0.2, frequency = 440) {
  const sampleRate = 8000
  const samples = Math.floor(sampleRate * seconds)
  const dataSize = samples * 2
  const buffer = Buffer.alloc(44 + dataSize)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < samples; i += 1) {
    const value = Math.round(Math.sin((2 * Math.PI * frequency * i) / sampleRate) * 8000)
    buffer.writeInt16LE(value, 44 + i * 2)
  }
  return buffer
}

async function startTestServer(t, overrides = {}) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'photo-frame-playlist-'))
  const { app, playback } = await createApplication({ dataDir, seedSamples: false, ...overrides })
  const server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  t.after(async () => {
    playback.stop()
    await new Promise((resolve) => server.close(resolve))
    await fs.rm(dataDir, { recursive: true, force: true })
  })
  const jsonReq = (url, method, body) => fetch(`${base}${url}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { base, dataDir, jsonReq }
}

test('音乐播放列表 playlistIds 过滤切歌、持久化与自动加入', async (t) => {
  const { base, jsonReq } = await startTestServer(t)
  const form = new FormData()
  form.append('music', new Blob([makeTestWav(0.2, 330)], { type: 'audio/wav' }), '曲一.wav')
  form.append('music', new Blob([makeTestWav(0.2, 440)], { type: 'audio/wav' }), '曲二.wav')
  form.append('music', new Blob([makeTestWav(0.2, 550)], { type: 'audio/wav' }), '曲三.wav')
  const uploadRes = await fetch(`${base}/api/music/upload`, { method: 'POST', body: form })
  assert.equal(uploadRes.status, 201)

  let state = await (await fetch(`${base}/api/state`)).json()
  const [a, b, c] = state.musicTracks.map((track) => track.id)
  assert.deepEqual(state.music.playlistIds, [a, b, c])

  const updated = await (await jsonReq('/api/music', 'PUT', { playlistIds: [b] })).json()
  assert.deepEqual(updated.playlistIds, [b])
  assert.equal(updated.currentTrackId, b)
  await jsonReq('/api/music/play', 'POST', {})
  const next1 = await (await jsonReq('/api/music/command', 'POST', { action: 'next' })).json()
  assert.equal(next1.currentTrackId, b)
  const next2 = await (await jsonReq('/api/music/command', 'POST', { action: 'next' })).json()
  assert.equal(next2.currentTrackId, b)

  // Explicitly playing a track outside the playlist adds it back to the playlist.
  const playedC = await (await jsonReq('/api/music/play', 'POST', { trackId: c })).json()
  assert.equal(playedC.currentTrackId, c)
  assert.ok(playedC.playlistIds.includes(c))

  // Invalid payload rejected; empty playlist pauses playback and refuses play.
  assert.equal((await jsonReq('/api/music', 'PUT', { playlistIds: 'not-array' })).status, 400)
  const emptied = await (await jsonReq('/api/music', 'PUT', { playlistIds: [] })).json()
  assert.equal(emptied.isPlaying, false)
  assert.equal((await jsonReq('/api/music/play', 'POST', {})).status, 400)
  assert.equal((await jsonReq('/api/music/command', 'POST', { action: 'next' })).status, 400)

  // Deleting a track removes it from playlistIds.
  await jsonReq('/api/music', 'PUT', { playlistIds: [b, c] })
  await fetch(`${base}/api/music/${b}`, { method: 'DELETE' })
  state = await (await fetch(`${base}/api/state`)).json()
  assert.deepEqual(state.music.playlistIds, [c])
})

test('全屏适配图与预模糊背景图接口生成缓存并复用', async (t) => {
  const { base, dataDir } = await startTestServer(t)
  const jpeg = await sharp({
    create: { width: 2000, height: 1000, channels: 3, background: { r: 180, g: 90, b: 40 } },
  }).jpeg().toBuffer()

  const form = new FormData()
  form.append('album', '列表测试')
  form.append('photos', new Blob([jpeg], { type: 'image/jpeg' }), '大图.jpg')
  const uploadRes = await fetch(`${base}/api/upload`, { method: 'POST', body: form })
  assert.equal(uploadRes.status, 201)

  const state = await (await fetch(`${base}/api/state`)).json()
  assert.equal(state.photos.length, 1)
  const photo = state.photos[0]
  assert.ok(photo.displayUrl)
  assert.ok(photo.backdropUrl)

  const displayRes = await fetch(`${base}${photo.displayUrl}`)
  assert.equal(displayRes.status, 200)
  assert.match(displayRes.headers.get('content-type') || '', /image\/jpeg/)
  const displayMeta = await sharp(Buffer.from(await displayRes.arrayBuffer())).metadata()
  assert.equal(displayMeta.width, 1280)
  assert.equal(displayMeta.height, 640)

  const bgRes = await fetch(`${base}${photo.backdropUrl}`)
  assert.equal(bgRes.status, 200)
  const bgMeta = await sharp(Buffer.from(await bgRes.arrayBuffer())).metadata()
  assert.equal(bgMeta.width, 96)
  assert.equal(bgMeta.height, 56)

  const cacheFiles = (await fs.readdir(path.join(dataDir, 'display_cache'))).sort()
  assert.deepEqual(cacheFiles, [`${photo.id}-bg.jpg`, `${photo.id}.jpg`])

  // Playback list selection via playback API still persists chosen photos.
  const res = await fetch(`${base}/api/playback`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ selectedIds: [photo.id] }),
  })
  assert.equal(res.status, 200)
  const saved = await res.json()
  assert.deepEqual(saved.selectedIds, [photo.id])
})
