import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import sharp from 'sharp'
import { createApplication } from '../app.mjs'

test('picframe3 适配层发送暂停、显示配置、路径跳转和重新索引命令', async (context) => {
  const commands = []
  const mock = http.createServer(async (request, response) => {
    if (request.url === '/api/health') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end('{"ok":true}')
      return
    }
    if (request.url === '/api/command' && request.method === 'POST') {
      let text = ''
      for await (const chunk of request) text += chunk
      commands.push(JSON.parse(text))
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end('{"ok":true}')
      return
    }
    response.writeHead(404).end()
  })
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve))
  const address = mock.address()
  const picframeUrl = `http://127.0.0.1:${address.port}`
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'picframe-adapter-test-'))
  const { app, playback } = await createApplication({ dataDir, seedSamples: false, picframeUrl })
  const appServer = http.createServer(app)
  await new Promise((resolve) => appServer.listen(0, '127.0.0.1', resolve))
  const appAddress = appServer.address()
  const base = `http://127.0.0.1:${appAddress.port}`

  context.after(async () => {
    playback.stop()
    await new Promise((resolve) => appServer.close(resolve))
    await new Promise((resolve) => mock.close(resolve))
    await fs.rm(dataDir, { recursive: true, force: true })
  })

  await playback.start()
  assert.ok(commands.some((command) => command.action === 'pause'))
  assert.ok(commands.some((command) => command.action === 'set_config' && command.key === 'viewer.fit' && command.value === 'contain'))

  const form = new FormData()
  form.append('album', '上游测试')
  const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#447788' } }).png().toBuffer()
  form.append('photos', new Blob([png], { type: 'image/png' }), '上游图片.png')
  const upload = await fetch(`${base}/api/upload`, { method: 'POST', body: form })
  assert.equal(upload.status, 201)
  const uploaded = await upload.json()
  assert.ok(commands.some((command) => command.action === 'rescan'))

  const display = await fetch(`${base}/api/photos/${uploaded.imported[0].id}/display`, { method: 'POST' })
  assert.equal(display.status, 200)
  const jump = commands.find((command) => command.action === 'jump')
  assert.ok(jump)
  assert.ok(jump.path.includes('上游测试'))
  assert.ok(jump.path.endsWith('.png'))

  const fit = await fetch(`${base}/api/playback`, {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fit: 'cover' }),
  })
  assert.equal(fit.status, 200)
  assert.ok(commands.some((command) => command.action === 'set_config' && command.key === 'viewer.fit' && command.value === 'cover'))

  const trashed = await fetch(`${base}/api/photos/${uploaded.imported[0].id}/trash`, { method: 'POST' })
  assert.equal(trashed.status, 200)
  assert.ok(commands.filter((command) => command.action === 'rescan').length >= 2)
})
