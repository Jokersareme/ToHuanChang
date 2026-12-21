import 'dotenv/config'
import path from 'node:path'
import fs from 'node:fs/promises'
import { resolveConfig } from './config.mjs'
import { PhotoStore } from './store.mjs'

const sourceArgument = process.argv[2]
if (!sourceArgument) {
  console.error('用法：npm run import -- "U盘或照片目录的绝对路径" [--album 相册名]')
  process.exit(1)
}
const source = path.resolve(sourceArgument)
const albumIndex = process.argv.indexOf('--album')
const album = albumIndex >= 0 ? process.argv[albumIndex + 1] : 'U盘导入'
if (!album) throw new Error('--album 后必须填写相册名')

async function walk(directory, files = []) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name)
    if (entry.isDirectory()) await walk(fullPath, files)
    else if (entry.isFile() && /\.(jpe?g|png|webp|gif)$/i.test(entry.name)) files.push(fullPath)
    if (files.length >= 200) return files.slice(0, 200)
  }
  return files
}

const stat = await fs.stat(source)
if (!stat.isDirectory()) throw new Error('导入来源必须是目录；U 盘请先由操作系统以只读方式挂载')
const files = await walk(source)
if (!files.length) throw new Error('目录中没有支持的图片')

const store = await new PhotoStore(resolveConfig({ seedSamples: false })).init()
let imported = 0
const failed = []
for (const file of files) {
  try {
    await store.importFile(file, path.basename(file), album)
    imported += 1
    console.log(`已导入：${file}`)
  } catch (error) {
    failed.push({ file, error: error.message })
    console.error(`已跳过：${file}（${error.message}）`)
  }
}
console.log(`\n导入完成：成功 ${imported}，失败 ${failed.length}。源文件未被修改或删除。`)
if (failed.length) process.exitCode = 2
