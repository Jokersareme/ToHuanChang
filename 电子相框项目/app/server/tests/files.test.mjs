import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import sharp from 'sharp'
import { createApplication } from '../app.mjs'

test('上传图片与其他文件分流存储、不进播放池、可下载并支持回收恢复，且网络信息可生成上传链接', async (context) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'photo-frame-files-'))
  const { app, playback } = await createApplication({ dataDir, seedSamples: false })
  const server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`

  context.after(async () => {
    playback.stop()
    await new Promise((resolve) => server.close(resolve))
    await fs.rm(dataDir, { recursive: true, force: true })
  })

  const jpg = await sharp({ create: { width: 320, height: 240, channels: 3, background: { r: 50, g: 120, b: 180 } } }).jpeg().toBuffer()
  const form = new FormData()
  form.append('album', '资料相册')
  form.append('photos', new Blob([jpg], { type: 'image/jpeg' }), '横图一张.jpg')
  form.append('photos', new Blob(['%PDF-1.4 test pdf content'], { type: 'application/pdf' }), '说明书.pdf')
  form.append('photos', new Blob(['PK fake zip bytes'], { type: 'application/zip' }), '资料包.zip')
  form.append('photos', new Blob(['echo hi'], { type: 'application/x-sh' }), '恶意脚本.sh')
  form.append('photos', new Blob(['MZ fake exe'], { type: 'application/vnd.microsoft.portable-executable' }), '程序.exe')

  const uploadResponse = await fetch(`${base}/api/upload`, { method: 'POST', body: form })
  assert.equal(uploadResponse.status, 201)
  const uploadBody = await uploadResponse.json()
  assert.equal(uploadBody.imported.length, 3)
  assert.equal(uploadBody.failed.length, 2)
  const failedNames = uploadBody.failed.map((item) => item.name)
  assert.ok(failedNames.includes('恶意脚本.sh') && failedNames.includes('程序.exe'))

  const state = await (await fetch(`${base}/api/state`)).json()
  assert.equal(state.photos.length, 1)
  assert.equal(state.files.length, 2)
  assert.equal(state.albums.find((a) => a.name === '资料相册').count, 3)
  assert.ok(state.files.every((item) => item.kind === 'file' && item.downloadUrl))

  const play = await fetch(`${base}/api/playback/play`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selectedIds: state.files.map((f) => f.id).concat([state.photos[0].id]) }),
  }).then((r) => r.json())
  assert.deepEqual(play.selectedIds, [state.photos[0].id])

  const pdf = state.files.find((item) => item.originalName === '说明书.pdf')
  const download = await fetch(`${base}${pdf.downloadUrl}`)
  assert.equal(download.status, 200)
  assert.equal(await download.text(), '%PDF-1.4 test pdf content')

  await fetch(`${base}/api/files/${pdf.id}/trash`, { method: 'POST' })
  let after = await (await fetch(`${base}/api/state`)).json()
  assert.equal(after.files.length, 1)
  assert.equal(after.fileTrash.length, 1)
  assert.equal(after.albums.find((a) => a.name === '资料相册').count, 2)

  await fetch(`${base}/api/files/${pdf.id}/restore`, { method: 'POST' })
  after = await (await fetch(`${base}/api/state`)).json()
  assert.equal(after.files.length, 2)

  await fetch(`${base}/api/files/${pdf.id}/trash`, { method: 'POST' })
  const purge = await fetch(`${base}/api/files/${pdf.id}`, { method: 'DELETE' })
  assert.equal(purge.status, 204)

  const net = await (await fetch(`${base}/api/network-info`)).json()
  assert.ok(Array.isArray(net.uploadUrls))
  assert.equal(net.configured, false)
  for (const url of net.uploadUrls) {
    assert.ok(url.startsWith('http://') && url.endsWith(`/upload`) && url.includes(`:${server.address().port}/`))
  }
})

test('设置 FRAME_PUBLIC_URL 或 FRAME_UPLOAD_URL 环境配置后二维码地址优先使用环境变量', async (context) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'photo-frame-netenv-'))
  const { app, playback } = await createApplication({ dataDir, seedSamples: false, publicUrl: 'http://192.168.50.60:7200' })
  const server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  context.after(async () => {
    playback.stop()
    await new Promise((resolve) => server.close(resolve))
    await fs.rm(dataDir, { recursive: true, force: true })
  })
  const net = await (await fetch(`${base}/api/network-info`)).json()
  assert.equal(net.configured, true)
  assert.equal(net.uploadUrls[0], 'http://192.168.50.60:7200/upload')
  assert.equal(net.urls[0], 'http://192.168.50.60:7200')
})
