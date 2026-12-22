import 'dotenv/config'
import path from 'node:path'
import { resolveConfig } from './config.mjs'
import { PhotoStore } from './store.mjs'
import { importMusicDirectory } from './directory-import.mjs'

const sourceArgument = process.argv[2]
if (!sourceArgument) {
  console.error('用法：npm run import:music -- "本机音乐目录的绝对路径"')
  process.exit(1)
}
const source = path.resolve(sourceArgument)

const urlIndex = process.argv.indexOf('--url')
const serverUrl = urlIndex >= 0 ? process.argv[urlIndex + 1] : `http://127.0.0.1:${process.env.PORT || 7100}`
const authHeader = (process.env.APP_USER || process.env.APP_PASSWORD)
  ? `Basic ${Buffer.from(`${process.env.APP_USER || ''}:${process.env.APP_PASSWORD || ''}`).toString('base64')}`
  : null

let result
let response = null
try {
  response = await fetch(`${serverUrl}/api/music/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(authHeader ? { authorization: authHeader } : {}) },
    body: JSON.stringify({ directory: source }),
  })
} catch {
  console.warn('未检测到运行中的相框服务，改用本地直写模式（请确认没有其它进程同时使用同一数据目录）')
  const store = await new PhotoStore(resolveConfig({ seedSamples: false })).init()
  result = await importMusicDirectory(store, source)
}

if (response) {
  const contentType = response.headers.get('content-type') || ''
  const body = contentType.includes('application/json') ? await response.json() : null
  if (!body) throw new Error(`相框服务返回了非预期响应（HTTP ${response.status}），已中止`)
  result = { imported: body.imported || [], failed: body.failed || [], skippedNonAudio: body.skippedNonAudio || 0 }
  if (!response.ok && result.failed.length === 0) {
    const hint = response.status === 401 ? '（服务已启用 Basic Auth，请核对 .env 中的 APP_USER／APP_PASSWORD）' : ''
    throw new Error(`${body.error || `服务端音乐导入失败（HTTP ${response.status}）`}${hint}`)
  }
  console.log('已通过运行中的相框服务导入音乐（音乐库立即生效）')
}

for (const track of result.imported) {
  console.log(`已导入：${track.originalName || track.title}`)
}
for (const item of result.failed) {
  console.error(`已跳过：${item.file}（${item.error}）`)
}
console.log(`\n音乐导入完成：成功 ${result.imported.length}，失败 ${result.failed.length}，跳过非音频 ${result.skippedNonAudio} 个。源文件未被修改或删除。`)
if (result.failed.length) process.exitCode = 2
