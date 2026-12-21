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
    await page.mouse.click(photoBox.x + photoBox.width * 0.5, photoBox.y + photoBox.height * 0.5)
    await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  }
  await page.screenshot({ path: path.join(screenshots, '全屏展示.png') })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.photo-card')).toHaveCount(11)
  await page.getByRole('button', { name: '打开导航', exact: true }).click()
  await expect(page.locator('.sidebar')).toHaveClass(/sidebar-open/)
  await expect.poll(() => page.locator('.sidebar').evaluate((element) => element.getBoundingClientRect().left)).toBeGreaterThan(-0.5)
  await page.screenshot({ path: path.join(screenshots, '移动端相册.png') })
  await page.getByRole('button', { name: '关闭导航', exact: true }).last().click()
  await expect(page.locator('.sidebar')).not.toHaveClass(/sidebar-open/)

  expect(pageErrors).toEqual([])
})
