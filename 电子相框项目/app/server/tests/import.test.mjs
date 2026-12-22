import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import sharp from 'sharp'
import { createApplication } from '../app.mjs'
import { isLoopbackAddress } from '../directory-import.mjs'

test('目录导入由运行中的服务执行，后续播放操作不覆盖导入结果且源文件保留', async (context) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'photo-frame-import-'))
  const sourceDir = await fs.mkdtemp(path.join(os.tmpdir(), 'photo-frame-source-'))
  const { app, playback } = await createApplication({ dataDir, seedSamples: false })
  const server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`

  context.after(async () => {
    playback.stop()
    await new Promise((resolve) => server.close(resolve))
    await fs.rm(dataDir, { recursive: true, force: true })
    await fs.rm(sourceDir, { recursive: true, force: true })
  })

  await sharp({ create: { width: 120, height: 80, channels: 3, background: { r: 30, g: 140, b: 200 } } })
    .jpeg().toFile(path.join(sourceDir, 'one.jpg'))
  await sharp({ create: { width: 80, height: 120, channels: 3, background: { r: 200, g: 80, b: 30 } } })
    .png().toFile(path.join(sourceDir, 'two.png'))
  await fs.writeFile(path.join(sourceDir, 'broken.jpg'), 'not an image')
  await fs.writeFile(path.join(sourceDir, 'note.txt'), 'not an image extension')

  const bad = await fetch(`${base}/api/import`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ directory: 'relative/path', album: 'U盘测试' }),
  })
  assert.equal(bad.status, 400)

  const response = await fetch(`${base}/api/import`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ directory: sourceDir, album: 'U盘测试' }),
  })
  assert.equal(response.status, 201)
  const body = await response.json()
  assert.equal(body.imported.length, 2)
  assert.equal(body.failed.length, 1)
  assert.equal(body.skippedNonImages, 1)
  assert.equal((await fs.readdir(sourceDir)).length, 4)

  const play = await fetch(`${base}/api/playback/play`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selectedIds: body.imported.map((p) => p.id) }),
  })
  assert.equal(play.status, 200)

  const onDisk = JSON.parse(await fs.readFile(path.join(dataDir, 'db.json'), 'utf8'))
  for (const photo of body.imported) {
    assert.ok(onDisk.photos.some((item) => item.id === photo.id && item.album === 'U盘测试'))
  }
  assert.ok(onDisk.albums.includes('U盘测试'))

  const state = await (await fetch(`${base}/api/state`)).json()
  assert.equal(state.photos.length, 2)
  assert.equal(state.albums.find((a) => a.name === 'U盘测试').count, 2)
})

test('本机回环地址判定只允许本地调用', () => {
  assert.equal(isLoopbackAddress('127.0.0.1'), true)
  assert.equal(isLoopbackAddress('::ffff:127.0.0.1'), true)
  assert.equal(isLoopbackAddress('::1'), true)
  assert.equal(isLoopbackAddress('192.168.1.50'), false)
  assert.equal(isLoopbackAddress('10.0.0.8'), false)
})
