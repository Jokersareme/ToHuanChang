import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function resolveConfig(overrides = {}) {
  const dataDir = path.resolve(overrides.dataDir || process.env.DATA_DIR || path.join(APP_ROOT, 'data'))
  const photoRoot = path.resolve(overrides.photoRoot || process.env.PHOTO_STORAGE_DIR || path.join(dataDir, 'photos'))

  return {
    dataDir,
    photoRoot,
    fileRoot: path.join(dataDir, 'files'),
    musicDir: path.resolve(overrides.musicDir || process.env.MUSIC_STORAGE_DIR || path.join(dataDir, 'music')),
    trashDir: path.join(dataDir, 'trash'),
    thumbDir: path.join(dataDir, 'thumbs'),
    displayCacheDir: path.join(dataDir, 'display_cache'),
    tempDir: path.join(dataDir, 'tmp'),
    dbPath: path.join(dataDir, 'db.json'),
    seedSamples: overrides.seedSamples ?? process.env.SEED_SAMPLES !== '0',
    samplesDir: path.resolve(APP_ROOT, '../素材/测试相册'),
    picframeUrl: (overrides.picframeUrl ?? process.env.PICFRAME_URL ?? '').replace(/\/+$/, ''),
    publicUrl: (overrides.publicUrl ?? process.env.FRAME_PUBLIC_URL ?? '').replace(/\/+$/, ''),
    uploadUrl: (overrides.uploadUrl ?? process.env.FRAME_UPLOAD_URL ?? '').replace(/\/+$/, ''),
    picframeUser: process.env.PICFRAME_USER || '',
    picframePassword: process.env.PICFRAME_PASSWORD || '',
    appUser: process.env.APP_USER || '',
    appPassword: process.env.APP_PASSWORD || '',
    maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 20),
    maxMusicMb: Number(process.env.MAX_MUSIC_UPLOAD_MB || 50),
  }
}
