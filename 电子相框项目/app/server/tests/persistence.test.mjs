import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import sharp from 'sharp'
import { resolveConfig } from '../config.mjs'
import { PhotoStore } from '../store.mjs'
import { PlaybackController } from '../playback.mjs'

test('重启后保留选集、当前照片并恢复播放', async (context) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'photo-frame-restart-'))
  const config = resolveConfig({ dataDir, seedSamples: false })
  const source = path.join(dataDir, 'source.png')
  await sharp({ create: { width: 30, height: 20, channels: 3, background: '#336699' } }).png().toFile(source)
  const calls = []
  const adapter = {
    pause: async () => calls.push(['pause']),
    setFit: async (fit) => calls.push(['fit', fit]),
    jump: async (photo) => calls.push(['jump', photo.id]),
  }

  const first = await new PhotoStore(config).init()
  const photo = await first.importFile(source, '重启测试.png', '重启相册')
  const firstPlayback = new PlaybackController(first, adapter)
  await firstPlayback.play([photo.id])
  firstPlayback.stop()

  const second = await new PhotoStore(config).init()
  assert.equal(second.db.playback.currentPhotoId, photo.id)
  assert.deepEqual(second.db.playback.selectedIds, [photo.id])
  assert.equal(second.db.playback.isPlaying, true)
  const secondPlayback = new PlaybackController(second, adapter)
  await secondPlayback.start()
  assert.ok(calls.some(([action, id]) => action === 'jump' && id === photo.id))
  secondPlayback.stop()

  context.after(async () => {
    firstPlayback.stop()
    secondPlayback.stop()
    await fs.rm(dataDir, { recursive: true, force: true })
  })
})
