import fs from 'node:fs/promises'
import path from 'node:path'
import { cleanAlbumName } from './store.mjs'
import { isAudioFileName } from './music.mjs'

const IMAGE_EXTENSION = /\.(jpe?g|png|webp|gif)$/i

export async function collectDirectoryEntries(source, limit = 200) {
  const files = []
  let skippedNonImages = 0
  async function walk(directory) {
    const entries = await fs.readdir(directory, { withFileTypes: true })
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (files.length >= limit) return
      const fullPath = path.join(directory, entry.name)
      if (entry.isDirectory()) await walk(fullPath)
      else if (entry.isFile() && IMAGE_EXTENSION.test(entry.name)) files.push(fullPath)
      else if (entry.isFile()) skippedNonImages += 1
    }
  }
  await walk(source)
  return { files, skippedNonImages }
}

export async function importDirectory(store, directory, albumName = 'U盘导入') {
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) {
    throw Object.assign(new Error('导入目录必须是绝对路径'), { status: 400 })
  }
  const source = path.resolve(directory)
  const stat = await fs.stat(source).catch(() => null)
  if (!stat || !stat.isDirectory()) {
    throw Object.assign(new Error('导入来源必须是存在的目录；U 盘请先挂载'), { status: 400 })
  }
  const album = cleanAlbumName(albumName)
  const { files, skippedNonImages } = await collectDirectoryEntries(source)
  const imported = []
  const failed = []
  for (const file of files) {
    try {
      const photo = await store.importFile(file, path.basename(file), album, { move: false })
      imported.push(photo)
    } catch (error) {
      failed.push({ file, error: error.message })
    }
  }
  return { imported, failed, skippedNonImages }
}

export async function importMusicDirectory(store, directory, limit = 200) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) {
    throw Object.assign(new Error('导入目录必须是绝对路径'), { status: 400 })
  }
  const source = path.resolve(directory)
  const stat = await fs.stat(source).catch(() => null)
  if (!stat || !stat.isDirectory()) {
    throw Object.assign(new Error('导入来源必须是存在的音乐目录'), { status: 400 })
  }
  const files = []
  let skippedNonAudio = 0
  async function walk(current) {
    const entries = await fs.readdir(current, { withFileTypes: true })
    entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
    for (const entry of entries) {
      if (files.length >= limit) return
      const fullPath = path.join(current, entry.name)
      if (entry.isDirectory()) await walk(fullPath)
      else if (entry.isFile() && isAudioFileName(entry.name)) files.push(fullPath)
      else if (entry.isFile()) skippedNonAudio += 1
    }
  }
  await walk(source)

  const imported = []
  const failed = []
  for (const file of files) {
    try {
      imported.push(await store.importMusicTrack(file, path.basename(file), { move: false }))
    } catch (error) {
      failed.push({ file, error: error.message })
    }
  }
  return { imported, failed, skippedNonAudio }
}

export function isLoopbackAddress(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}
