import 'dotenv/config'
import http from 'node:http'
import path from 'node:path'
import express from 'express'
import { createApplication } from './app.mjs'
import { APP_ROOT } from './config.mjs'

function argument(name, fallback) {
  const exact = process.argv.indexOf(`--${name}`)
  if (exact !== -1 && process.argv[exact + 1] && !process.argv[exact + 1].startsWith('--')) return process.argv[exact + 1]
  const inline = process.argv.find((value) => value.startsWith(`--${name}=`))
  return inline ? inline.slice(name.length + 3) : fallback
}

const port = Number(argument('port', process.env.PORT || 7100))
const host = argument('host', process.env.HOST || '0.0.0.0')
const production = process.argv.includes('--production') || process.env.NODE_ENV === 'production'
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口必须是 1～65535 的整数')

const { app, playback } = await createApplication()
const server = http.createServer(app)
let vite

if (production) {
  const dist = path.join(APP_ROOT, 'dist')
  app.use(express.static(dist, { maxAge: '1h' }))
  app.get('*', (_request, response) => response.sendFile(path.join(dist, 'index.html')))
} else {
  const { createServer } = await import('vite')
  vite = await createServer({
    root: APP_ROOT,
    server: { middlewareMode: true, hmr: { server } },
    appType: 'spa',
  })
  app.use(vite.middlewares)
}

await playback.start()
server.listen(port, host, () => {
  console.log(`\n本地电子相框已启动：http://localhost:${port}/`)
  console.log(`全屏展示页：http://localhost:${port}/display`)
  console.log(`运行模式：${production ? '生产' : '开发'}；照片与配置保存在 ${path.join(APP_ROOT, 'data')}\n`)
})

async function shutdown() {
  playback.stop()
  server.close()
  if (vite) await vite.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
