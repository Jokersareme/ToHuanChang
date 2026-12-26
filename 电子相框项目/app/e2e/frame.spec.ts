import { test, expect } from '@playwright/test'
import path from 'node:path'
import fs from 'node:fs/promises'

const screenshots = path.resolve('验证截图')

test('桌面和移动端的照片管理、上传、播放及全屏展示', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await fs.mkdir(screenshots, { recursive: true })

  await page.goto('/')
  await expect(page.getByRole('heading', { name: '测试相册', exact: true })).toBeVisible()
  await expect(page.locator('.photo-card')).toHaveCount(10)
  await expect(page.getByText('独立预览模式', { exact: true })).toBeVisible()
  await page.screenshot({ path: path.join(screenshots, '相册管理.png'), fullPage: true })

  await page.getByRole('button', { name: '清空选择', exact: true }).click()
  await expect(page.getByRole('button', { name: /播放已选/ })).toBeDisabled()
  await page.getByRole('button', { name: '选择 01_山湖日出_横图.jpg', exact: true }).click()
  await page.getByRole('button', { name: '选择 02_海边灯塔_横图.jpg', exact: true }).click()
  await expect(page.getByRole('button', { name: '取消选择 01_山湖日出_横图.jpg', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: /播放已选/ }).click()
  await expect(page.locator('.play-toggle')).toHaveAttribute('aria-label', '暂停')

  await page.getByRole('button', { name: '展示 02_海边灯塔_横图.jpg', exact: true }).click()
  await expect(page.locator('.play-toggle')).toHaveAttribute('aria-label', '播放')
  await expect(page.locator('.now-playing strong')).toHaveText('02_海边灯塔_横图.jpg')

  await page.getByRole('button', { name: '导入照片', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(path.resolve('../素材/测试相册/01_山湖日出_横图.jpg'))
  await page.getByRole('button', { name: '导入 1 张照片', exact: true }).click()
  await expect(page.getByText('成功导入 1 张照片', { exact: true })).toBeVisible()
  await expect(page.locator('.photo-card')).toHaveCount(11)

  await page.getByRole('button', { name: '新建相册', exact: true }).click()
  await page.getByPlaceholder('例如：家庭、旅行、2026 年夏天').fill('浏览器验收')
  await page.getByRole('button', { name: '创建相册', exact: true }).click()
  await expect(page.getByRole('heading', { name: '浏览器验收', exact: true })).toBeVisible()
  await expect(page.getByText('这个相册还没有照片', { exact: true })).toBeVisible()

  await page.goto('/display')
  await expect(page.locator('.display-photo')).toBeVisible()
  await expect.poll(() => page.locator('.display-photo').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  const before = await page.locator('.display-photo').getAttribute('src')
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => page.locator('.display-photo').getAttribute('src')).not.toBe(before)
  const afterKey = await page.locator('.display-photo').getAttribute('src')
  const photoBox = await page.locator('.display-photo').boundingBox()
  expect(photoBox).not.toBeNull()
  if (photoBox) {
    await page.mouse.move(photoBox.x + photoBox.width * 0.7, photoBox.y + photoBox.height * 0.5)
    await page.mouse.down()
    await page.mouse.move(photoBox.x + photoBox.width * 0.3, photoBox.y + photoBox.height * 0.5, { steps: 5 })
    await page.mouse.up()
    await expect.poll(() => page.locator('.display-photo').getAttribute('src')).not.toBe(afterKey)
    const beforeTap = (await (await page.request.get('/api/state')).json()).playback
    await page.mouse.click(photoBox.x + photoBox.width * 0.5, photoBox.y + photoBox.height * 0.5)
    await page.waitForTimeout(600)
    const afterTap = (await (await page.request.get('/api/state')).json()).playback
    expect(afterTap.isPlaying).toBe(beforeTap.isPlaying)
    expect(afterTap.order).toBe(beforeTap.order)
    await expect(page.getByTestId('playback-mode-status')).toBeVisible()
  }
  await expect(page.locator('.display-bottom-controls')).toHaveCount(0)
  await expect(page.locator('.display-top-controls')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '上一张' })).toHaveCount(0)
  await page.waitForTimeout(1800)
  await page.mouse.click(photoBox!.x + photoBox!.width * 0.85, photoBox!.y + photoBox!.height * 0.8)
  await page.waitForTimeout(700)
  await page.screenshot({ path: path.join(screenshots, '全屏展示.png') })

  await page.getByRole('button', { name: '设置', exact: true }).click()
  const settingsPanel = page.getByRole('dialog', { name: '幻灯片设置' })
  await expect(settingsPanel).toBeVisible()
  const qrImage = settingsPanel.getByAltText('手机扫码上传二维码')
  await expect(qrImage).toBeVisible()
  await expect.poll(() => qrImage.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  await settingsPanel.locator('[data-mode="random"]').click()
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).playback).toMatchObject({ order: 'random', isPlaying: true })
  await expect(page.getByTestId('playback-mode-status')).toContainText('随机播放')
  await settingsPanel.locator('[data-mode="none"]').click()
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).playback.isPlaying).toBe(false)
  await expect(page.getByTestId('playback-mode-status')).toContainText('不播放')
  await settingsPanel.locator('[data-mode="sequential"]').click()
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).playback).toMatchObject({ order: 'sequential', isPlaying: true })
  await expect(page.getByTestId('playback-mode-status')).toContainText('顺序播放')
  await expect(settingsPanel.locator('[data-mode="sequential"]')).toHaveClass(/active/)
  await expect(settingsPanel.getByTestId('photo-list-editor')).toHaveCount(0)
  await page.screenshot({ path: path.join(screenshots, '全屏设置面板.png') })
  await page.keyboard.press('Escape')
  await expect(settingsPanel).toBeHidden()

  await page.getByTestId('playlist-fab').click()
  const playlistDialog = page.getByRole('dialog', { name: '图片和音乐列表' })
  await expect(playlistDialog).toBeVisible()
  await expect(settingsPanel).toBeHidden()
  await expect(playlistDialog.getByTestId('photo-list-editor')).toBeVisible()
  const firstPick = playlistDialog.locator('.photo-pick-item').first()
  const wasSelected = (await firstPick.getAttribute('aria-pressed')) === 'true'
  await firstPick.click()
  await expect(firstPick).toHaveAttribute('aria-pressed', String(!wasSelected))
  await firstPick.click()
  await playlistDialog.getByRole('tab', { name: /音乐列表/ }).click()
  await expect(playlistDialog.getByTestId('music-list-editor')).toBeVisible()
  await page.screenshot({ path: path.join(screenshots, '全屏列表管理窗口.png') })
  await page.keyboard.press('Escape')
  await expect(playlistDialog).toBeHidden()

  await page.mouse.move(photoBox!.x + photoBox!.width * 0.85, photoBox!.y + photoBox!.height * 0.8)
  await expect.poll(async () => Number(await page.getByTestId('display-hud').evaluate((el) => getComputedStyle(el).opacity)), { timeout: 8000 }).toBeLessThan(0.5)
  await page.screenshot({ path: path.join(screenshots, '全屏静置半透明.png') })
  const beforeWakeTap = (await (await page.request.get('/api/state')).json()).playback
  await page.mouse.click(photoBox!.x + photoBox!.width * 0.85, photoBox!.y + photoBox!.height * 0.8)
  await expect.poll(async () => Number(await page.getByTestId('display-hud').evaluate((el) => getComputedStyle(el).opacity))).toBeGreaterThan(0.98)
  expect((await (await page.request.get('/api/state')).json()).playback.isPlaying).toBe(beforeWakeTap.isPlaying)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.photo-card')).toHaveCount(11)
  await page.getByRole('button', { name: '打开导航', exact: true }).click()
  await expect(page.locator('.sidebar')).toHaveClass(/sidebar-open/)
  await expect.poll(() => page.locator('.sidebar').evaluate((element) => element.getBoundingClientRect().left)).toBeGreaterThan(-0.5)
  await page.screenshot({ path: path.join(screenshots, '移动端相册.png') })
  await page.getByRole('button', { name: '关闭导航', exact: true }).last().click()
  await expect(page.locator('.sidebar')).not.toHaveClass(/sidebar-open/)

  await page.goto('/upload')
  await expect(page.getByRole('heading', { name: '上传照片与文件' })).toBeVisible()
  await page.screenshot({ path: path.join(screenshots, '手机扫码上传页.png'), fullPage: true })
  await page.locator('input[type=file]').nth(1).setInputFiles({ name: '产品说明书.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 e2e sample') })
  await page.getByRole('button', { name: /上传到相框/ }).click()
  await expect(page.getByRole('heading', { name: '成功上传 1 项到相框' })).toBeVisible()
  await expect.poll(async () => {
    const state = await (await page.request.get('/api/state')).json()
    return { files: state.files.length, photos: state.photos.length }
  }).toEqual({ files: 1, photos: 11 })

  expect(pageErrors).toEqual([])
})

function makeWavBuffer(seconds = 30, frequency = 440) {
  const sampleRate = 8000
  const samples = Math.floor(sampleRate * seconds)
  const dataSize = samples * 2
  const buffer = Buffer.alloc(44 + dataSize)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < samples; i += 1) {
    const value = Math.round(Math.sin((2 * Math.PI * frequency * i) / sampleRate) * 6000)
    buffer.writeInt16LE(value, 44 + i * 2)
  }
  return buffer
}

test('本地音乐库管理、全屏音乐播放器与扫码音乐上传', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await fs.mkdir(screenshots, { recursive: true })

  await page.goto('/')
  await page.getByTestId('nav-music').click()
  await expect(page.getByTestId('music-library')).toBeVisible()
  await expect(page.locator('.playback-dock')).toHaveCount(0)
  await page.getByTestId('music-library-input').setInputFiles([
    { name: '晨光钢琴.wav', mimeType: 'audio/wav', buffer: makeWavBuffer(30, 440) },
    { name: '山间微风.wav', mimeType: 'audio/wav', buffer: makeWavBuffer(30, 523) },
  ])
  await expect(page.getByTestId('music-library-row')).toHaveCount(2)
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).musicTracks.length).toBe(2)

  const firstRow = page.getByTestId('music-library-row').first()
  await firstRow.getByRole('button', { name: '播放', exact: true }).click()
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).music.isPlaying).toBe(true)

  await firstRow.getByRole('button', { name: /重命名/ }).click()
  await page.getByLabel('音乐标题').fill('晨光钢琴曲')
  await page.getByLabel('音乐标题').press('Enter')
  await expect(firstRow.locator('strong')).toHaveText('晨光钢琴曲')
  await page.screenshot({ path: path.join(screenshots, '音乐库管理.png') })

  await page.setViewportSize({ width: 1024, height: 600 })
  await page.goto('/display')
  const audioLocator = page.locator('audio')
  await expect.poll(() => audioLocator.evaluate((audio: HTMLAudioElement) => !audio.paused && audio.currentTime > 0), { timeout: 8000 }).toBe(true)

  await page.getByTestId('music-fab').click()
  const musicPanel = page.getByTestId('music-panel')
  await expect(musicPanel).toBeVisible()
  await expect(musicPanel.locator('.music-now-meta strong')).toHaveText('晨光钢琴曲')
  const box = await musicPanel.boundingBox()
  expect(box).not.toBeNull()
  if (box) {
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(600)
  }
  await page.screenshot({ path: path.join(screenshots, '全屏音乐播放器.png') })

  const orderBtn = page.getByTestId('music-order-btn')
  await orderBtn.click()
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).music.order).toBe('random')
  await orderBtn.click()
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).music.order).toBe('single')
  await orderBtn.click()
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).music.order).toBe('sequential')

  const beforeTrack = (await (await page.request.get('/api/state')).json()).music.currentTrackId
  await page.getByRole('button', { name: '下一首', exact: true }).click()
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).music.currentTrackId).not.toBe(beforeTrack)
  await expect.poll(() => audioLocator.evaluate((audio: HTMLAudioElement) => !audio.paused)).toBe(true)

  await page.getByLabel('音乐音量').fill('35')
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).music.volume).toBe(35)

  await page.keyboard.press('Escape')
  await expect(musicPanel).toBeHidden()
  await expect.poll(() => audioLocator.evaluate((audio: HTMLAudioElement) => !audio.paused)).toBe(true)

  await page.getByTestId('music-fab').click()
  await page.getByTestId('music-play-btn').click()
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).music.isPlaying).toBe(false)
  await expect.poll(() => audioLocator.evaluate((audio: HTMLAudioElement) => audio.paused)).toBe(true)
  await page.keyboard.press('Escape')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/upload')
  const beforeState = await (await page.request.get('/api/state')).json()
  await page.getByTestId('mobile-music-input').setInputFiles({ name: '手机上传的旋律.wav', mimeType: 'audio/wav', buffer: makeWavBuffer(20, 587) })
  await page.getByRole('button', { name: /上传到相框/ }).click()
  await expect(page.getByRole('heading', { name: '成功上传 1 项到相框' })).toBeVisible()
  await expect.poll(async () => {
    const state = await (await page.request.get('/api/state')).json()
    return { music: state.musicTracks.length, files: state.files.length, photos: state.photos.length }
  }).toEqual({ music: beforeState.musicTracks.length + 1, files: beforeState.files.length, photos: beforeState.photos.length })

  expect(pageErrors).toEqual([])
})
