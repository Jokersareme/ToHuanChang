import 'dotenv/config'
import path from 'node:path'
import { resolveConfig } from './config.mjs'
import { PhotoStore } from './store.mjs'
import { importDirectory } from './directory-import.mjs'

const sourceArgument = process.argv[2]
if (!sourceArgument) {
  console.error('用法：npm run import -- "U盘或照片目录的绝对路径" [--album 相册名]')
  process.exit(1)
}
const source = path.resolve(sourceArgument)
const albumIndex = process.argv.indexOf('--album')
const album = albumIndex >= 0 ? process.argv[albumIndex + 1] : 'U盘导入'
if (!album) throw new Error('--album 后必须填写相册名')

const urlIndex = process.argv.indexOf('--url')
const serverUrl = urlIndex >= 0 ? process.argv[urlIndex + 1] : `http://127.0.0.1:${process.env.PORT || 7100}`
const authHeader = (process.env.APP_USER || process.env.APP_PASSWORD)
  ? `Basic ${Buffer.from(`${process.env.APP_USER || ''}:${process.env.APP_PASSWORD || ''}`).toString('base64')}`
  : null

async function importOffline() {
  console.warn('未检测到运行中的相框服务，改用本地直写模式（请确认没有其它进程同时使用同一数据目录）')
  const store = await new PhotoStore(resolveConfig({ seedSamples: false })).init()
  return importDirectory(store, source, album)
}

let result
let response = null
try {
  response = await fetch(`${serverUrl}/api/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(authHeader ? { authorization: authHeader } : {}) },
    body: JSON.stringify({ directory: source, album }),
  })
} catch {
  result = await importOffline()
}

if (response) {
  const contentType = response.headers.get('content-type') || ''
  const body = contentType.includes('application/json') ? await response.json() : null
  if (!body) throw new Error(`相框服务返回了非预期响应（HTTP ${response.status}），已中止；请勿在旧版进程运行时改用离线导入`)
  result = { imported: body.imported || [], failed: body.failed || [], skippedNonImages: body.skippedNonImages || 0 }
  if (!response.ok && result.failed.length === 0) {
    const hint = response.status === 401 ? '（服务已启用 Basic Auth，请核对 .env 中的 APP_USER／APP_PASSWORD）' : ''
    throw new Error(`${body.error || `服务端导入失败（HTTP ${response.status}）`}${hint}`)
  }
  console.log('已通过运行中的相框服务导入（相册与播放状态立即生效）')
}

for (const photo of result.imported) {
  console.log(`已导入：${photo.originalName || photo.album}`)
}
for (const item of result.failed) {
  console.error(`已跳过：${item.file}（${item.error}）`)
}
console.log(`\n导入完成：成功 ${result.imported.length}，失败 ${result.failed.length}，跳过非图片 ${result.skippedNonImages} 个。源文件未被修改或删除。`)
if (result.failed.length) process.exitCode = 2
