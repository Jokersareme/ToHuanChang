export class PicframeAdapter {
  constructor(config, photoPath) {
    this.config = config
    this.photoPath = photoPath
    this.lastError = null
    this.lastChecked = 0
    this.cachedHealth = null
  }

  get mode() {
    return this.config.picframeUrl ? 'picframe3' : 'standalone'
  }

  async request(route, options = {}) {
    if (!this.config.picframeUrl) return null
    const headers = { ...(options.headers || {}) }
    if (options.body) headers['content-type'] = 'application/json'
    if (this.config.picframeUser) {
      headers.authorization = `Basic ${Buffer.from(`${this.config.picframeUser}:${this.config.picframePassword}`).toString('base64')}`
    }
    try {
      const response = await fetch(`${this.config.picframeUrl}${route}`, {
        ...options,
        headers,
        signal: AbortSignal.timeout(8000),
      })
      const text = await response.text()
      if (!response.ok) throw new Error(`picframe3 返回 ${response.status}：${text.slice(0, 180)}`)
      this.lastError = null
      return text ? JSON.parse(text) : null
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
      throw error
    }
  }

  async health(force = false) {
    if (this.mode === 'standalone') {
      return { mode: this.mode, connected: null, lastError: null }
    }
    if (!force && this.cachedHealth && Date.now() - this.lastChecked < 10_000) return this.cachedHealth
    try {
      await this.request('/api/health')
      this.cachedHealth = { mode: this.mode, connected: true, lastError: null }
    } catch {
      this.cachedHealth = { mode: this.mode, connected: false, lastError: this.lastError }
    }
    this.lastChecked = Date.now()
    return this.cachedHealth
  }

  async command(action, payload = {}) {
    if (this.mode === 'standalone') return null
    const result = await this.request('/api/command', {
      method: 'POST',
      body: JSON.stringify({ action, ...payload }),
    })
    this.lastChecked = 0
    return result
  }

  async pause() {
    try {
      await this.command('pause')
    } catch (error) {
      console.warn('无法暂停 picframe3 原生播放：', error.message)
    }
  }

  async jump(photo) {
    if (!photo || this.mode === 'standalone') return
    try {
      await this.command('jump', { path: this.photoPath(photo) })
    } catch (error) {
      console.warn('无法让 picframe3 展示目标照片：', error.message)
    }
  }

  async setFit(fit) {
    if (this.mode === 'standalone') return
    try {
      await this.command('set_config', { key: 'viewer.fit', value: fit })
    } catch (error) {
      console.warn('无法同步 picframe3 显示方式：', error.message)
    }
  }

  async rescan() {
    if (this.mode === 'standalone') return { imported: true }
    await this.command('rescan')
    return { imported: true }
  }
}
