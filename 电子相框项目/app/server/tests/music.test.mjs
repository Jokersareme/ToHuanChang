import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import { createApplication } from '../app.mjs'

export function makeTestWav(seconds = 0.5, frequency = 440) {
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
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'photo-frame-music-'))
  const { app, playback } = await createApplication({ dataDir, seedSamples: false, ...overrides })
  const server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  t.after(async () => {
    playback.stop()
    await new Promise((resolve) => server.close(resolve))
    await fs.rm(dataDir, { recursive: true, force: true })
  })
  const jsonPost = (url, method, body) => fetch(`${base}${url}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { base, dataDir, jsonPost }
}

test('本地音乐上传校验、存储隔离、Range 流式播放、播放控制与删除', async (t) => {
  const { base, dataDir, jsonPost } = await startTestServer(t)
  const wavA = makeTestWav(0.4, 440)
  const wavB = makeTestWav(0.4, 660)

  const form = new FormData()
  form.append('music', new Blob([wavA], { type: 'audio/wav' }), '清晨钢琴.wav')
  form.append('music', new Blob([wavB], { type: 'audio/wav' }), '海风小调.wav')
  form.append('music', new Blob([Buffer.from('definitely not an mp3 stream header at all')], { type: 'audio/mpeg' }), '伪装.mp3')
  form.append('music', new Blob(['plain text'], { type: 'text/plain' }), '说明.txt')

  const uploadRes = await fetch(`${base}/api/music/upload`, { method: 'POST', body: form })
  assert.equal(uploadRes.status, 201)
  const uploaded = await uploadRes.json()
  assert.equal(uploaded.imported.length, 2)
  assert.equal(uploaded.failed.length, 2)
  assert.ok(uploaded.failed.some((item) => item.name === '伪装.mp3'))

  const musicFiles = await fs.readdir(path.join(dataDir, 'music'))
  assert.equal(musicFiles.length, 2)
  assert.ok(musicFiles.every((name) => name.endsWith('.wav') && !name.includes('清晨')))

  let state = await (await fetch(`${base}/api/state`)).json()
  assert.equal(state.musicTracks.length, 2)
  assert.equal(state.musicTracks[0].title, '清晨钢琴')
  assert.equal(state.musicTracks[0].kind, 'music')
  assert.equal(state.music.isPlaying, false)
  assert.equal(state.music.currentTrackId, state.musicTracks[0].id)
  assert.equal(state.music.volume, 60)
  assert.equal(state.files.length, 0)
  assert.equal(state.photos.length, 0)

  const streamUrl = `${base}${state.musicTracks[0].streamUrl}`
  const rangeRes = await fetch(streamUrl, { headers: { Range: 'bytes=0-43' } })
  assert.equal(rangeRes.status, 206)
  assert.ok(rangeRes.headers.get('content-range').startsWith('bytes 0-43/'))
  const partial = Buffer.from(await rangeRes.arrayBuffer())
  assert.equal(partial.length, 44)
  assert.equal(partial.subarray(0, 4).toString(), 'RIFF')

  const played = await (await jsonPost('/api/music/play', 'POST', {})).json()
  assert.equal(played.isPlaying, true)
  const idA = played.currentTrackId

  const nextState = await (await jsonPost('/api/music/command', 'POST', { action: 'next' })).json()
  assert.equal(nextState.currentTrackId, state.musicTracks[1].id)
  const wrapped = await (await jsonPost('/api/music/command', 'POST', { action: 'next' })).json()
  assert.equal(wrapped.currentTrackId, idA)
  const prevWrapped = await (await jsonPost('/api/music/command', 'POST', { action: 'previous' })).json()
  assert.equal(prevWrapped.currentTrackId, state.musicTracks[1].id)

  const updated = await (await jsonPost('/api/music', 'PUT', { order: 'single', volume: 85 })).json()
  assert.equal(updated.order, 'single')
  assert.equal(updated.volume, 85)
  assert.equal((await jsonPost('/api/music', 'PUT', { volume: 101 })).status, 400)
  assert.equal((await jsonPost('/api/music', 'PUT', { order: 'invalid' })).status, 400)
  assert.equal((await jsonPost('/api/music/play', 'POST', { trackId: 'nonexistent-id' })).status, 404)
  assert.equal((await jsonPost('/api/music/play', 'POST', { trackId: idA })).status, 200)

  const patched = await (await jsonPost(`/api/music/${idA}`, 'PATCH', { title: '改名后的曲子', duration: 12.34 })).json()
  assert.equal(patched.title, '改名后的曲子')
  assert.equal(patched.duration, 12.3)

  const delRes = await fetch(`${base}/api/music/${idA}`, { method: 'DELETE' })
  assert.equal(delRes.status, 204)
  const filesAfterDelete = await fs.readdir(path.join(dataDir, 'music'))
  assert.equal(filesAfterDelete.length, 1)

  for (let i = 0; i < 3; i += 1) {
    state = await (await fetch(`${base}/api/state`)).json()
    if (!state.musicTracks.length) break
    const r = await fetch(`${base}/api/music/${state.musicTracks[0].id}`, { method: 'DELETE' })
    assert.equal(r.status, 204)
  }
  state = await (await fetch(`${base}/api/state`)).json()
  assert.equal(state.musicTracks.length, 0)
  assert.equal(state.music.isPlaying, false)
  assert.equal(state.music.currentTrackId, null)
  assert.equal((await jsonPost('/api/music/play', 'POST', {})).status, 400)
})

test('通用上传接口与目录导入中的音频自动归入音乐库且不修改源文件', async (t) => {
  const { base, jsonPost } = await startTestServer(t)
  const wav = makeTestWav(0.3, 523)

  const genericForm = new FormData()
  genericForm.append('album', '手机上传')
  genericForm.append('photos', new Blob([wav], { type: 'audio/wav' }), '扫码上传的音乐.wav')
  genericForm.append('photos', new Blob(['hello file'], { type: 'text/plain' }), '普通文件.txt')
  const genericRes = await fetch(`${base}/api/upload`, { method: 'POST', body: genericForm })
  assert.equal(genericRes.status, 201)
  const genericBody = await genericRes.json()
  assert.equal(genericBody.imported.filter((item) => item.kind === 'music').length, 1)

  let state = await (await fetch(`${base}/api/state`)).json()
  assert.equal(state.musicTracks.length, 1)
  assert.equal(state.files.length, 1)
  assert.equal(state.photos.length, 0)

  const sourceDir = await fs.mkdtemp(path.join(os.tmpdir(), 'music-src-'))
  t.after(async () => { await fs.rm(sourceDir, { recursive: true, force: true }) })
  await fs.mkdir(path.join(sourceDir, '古典'))
  await fs.writeFile(path.join(sourceDir, '古典', '曲目一.wav'), wav)
  await fs.writeFile(path.join(sourceDir, '曲目二.wav'), wav)
  await fs.writeFile(path.join(sourceDir, '歌词.txt'), 'not audio')

  const importRes = await jsonPost('/api/music/import', 'POST', { directory: sourceDir })
  assert.equal(importRes.status, 201)
  const importBody = await importRes.json()
  assert.equal(importBody.imported.length, 2)
  assert.equal(importBody.skippedNonAudio, 1)

  assert.equal((await jsonPost('/api/music/import', 'POST', { directory: 'relative/path' })).status, 400)

  state = await (await fetch(`${base}/api/state`)).json()
  assert.equal(state.musicTracks.length, 3)
  assert.equal(state.files.length, 1)
  const titles = state.musicTracks.map((track) => track.title)
  assert.ok(titles.includes('曲目一') && titles.includes('曲目二'))
  await fs.access(path.join(sourceDir, '曲目二.wav'))
  await fs.access(path.join(sourceDir, '古典', '曲目一.wav'))
})
