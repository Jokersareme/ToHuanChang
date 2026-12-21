export class PlaybackController {
  constructor(store, adapter) {
    this.store = store
    this.adapter = adapter
    this.timer = null
  }

  get state() {
    return this.store.db.playback
  }

  validSelection(ids) {
    const active = new Set(this.store.activePhotos().map((photo) => photo.id))
    return [...new Set(ids)].filter((id) => typeof id === 'string' && active.has(id))
  }

  async start() {
    await this.adapter.pause()
    await this.adapter.setFit(this.state.fit)
    if (this.state.isPlaying && this.state.currentPhotoId) {
      try {
        await this.adapter.jump(this.store.getPhoto(this.state.currentPhotoId))
      } catch {
        this.state.isPlaying = false
        await this.store.persist()
      }
    }
    this.schedule()
  }

  stop() {
    clearTimeout(this.timer)
    this.timer = null
  }

  schedule() {
    this.stop()
    if (!this.state.isPlaying || this.validSelection(this.state.selectedIds).length === 0) return
    this.timer = setTimeout(() => {
      this.next().catch((error) => console.error('自动切换照片失败：', error))
    }, this.state.intervalSeconds * 1000)
    this.timer.unref()
  }

  async show(id) {
    const photo = this.store.getPhoto(id)
    this.state.currentPhotoId = photo.id
    this.state.isPlaying = false
    this.state.updatedAt = new Date().toISOString()
    await this.store.persist()
    await this.adapter.pause()
    await this.adapter.jump(photo)
    this.schedule()
    return this.state
  }

  async play(ids) {
    if (ids !== undefined) {
      if (!Array.isArray(ids)) throw Object.assign(new Error('selectedIds 必须是数组'), { status: 400 })
      this.state.selectedIds = this.validSelection(ids)
    }
    const selection = this.validSelection(this.state.selectedIds)
    if (selection.length === 0) throw Object.assign(new Error('请至少选择一张照片'), { status: 400 })
    this.state.selectedIds = selection
    if (!selection.includes(this.state.currentPhotoId)) this.state.currentPhotoId = selection[0]
    this.state.isPlaying = true
    this.state.updatedAt = new Date().toISOString()
    await this.store.persist()
    await this.adapter.pause()
    await this.adapter.jump(this.store.getPhoto(this.state.currentPhotoId))
    this.schedule()
    return this.state
  }

  async pause() {
    this.state.isPlaying = false
    this.state.updatedAt = new Date().toISOString()
    await this.store.persist()
    await this.adapter.pause()
    this.schedule()
    return this.state
  }

  async next(direction = 1) {
    const selected = this.validSelection(this.state.selectedIds)
    const pool = selected.length ? selected : this.store.activePhotos().map((photo) => photo.id)
    if (!pool.length) throw Object.assign(new Error('相册中还没有可播放的照片'), { status: 400 })

    let nextId
    if (this.state.order === 'random' && direction === 1 && pool.length > 1) {
      const alternatives = pool.filter((id) => id !== this.state.currentPhotoId)
      nextId = alternatives[Math.floor(Math.random() * alternatives.length)]
    } else {
      const currentIndex = pool.indexOf(this.state.currentPhotoId)
      const base = currentIndex === -1 ? (direction === 1 ? -1 : 0) : currentIndex
      nextId = pool[(base + direction + pool.length) % pool.length]
    }

    this.state.currentPhotoId = nextId
    this.state.updatedAt = new Date().toISOString()
    await this.store.persist()
    await this.adapter.jump(this.store.getPhoto(nextId))
    this.schedule()
    return this.state
  }

  async command(action) {
    if (action === 'next') return this.next(1)
    if (action === 'previous') return this.next(-1)
    if (action === 'pause') return this.pause()
    if (action === 'resume') return this.play()
    if (action === 'toggle') return this.state.isPlaying ? this.pause() : this.play()
    throw Object.assign(new Error('不支持的播放命令'), { status: 400 })
  }

  async update(patch) {
    if (patch.order !== undefined) {
      if (!['sequential', 'random'].includes(patch.order)) throw Object.assign(new Error('播放顺序无效'), { status: 400 })
      this.state.order = patch.order
    }
    if (patch.intervalSeconds !== undefined) {
      const value = Number(patch.intervalSeconds)
      if (!Number.isInteger(value) || value < 3 || value > 3600) {
        throw Object.assign(new Error('播放间隔须为 3～3600 秒的整数'), { status: 400 })
      }
      this.state.intervalSeconds = value
    }
    if (patch.fit !== undefined) {
      if (!['contain', 'cover'].includes(patch.fit)) throw Object.assign(new Error('显示方式无效'), { status: 400 })
      this.state.fit = patch.fit
    }
    if (patch.selectedIds !== undefined) {
      if (!Array.isArray(patch.selectedIds)) throw Object.assign(new Error('selectedIds 必须是数组'), { status: 400 })
      this.state.selectedIds = this.validSelection(patch.selectedIds)
      if (this.state.isPlaying && !this.state.selectedIds.includes(this.state.currentPhotoId)) {
        if (!this.state.selectedIds.length) this.state.isPlaying = false
        else {
          this.state.currentPhotoId = this.state.selectedIds[0]
          await this.adapter.jump(this.store.getPhoto(this.state.currentPhotoId))
        }
      }
    }
    this.state.updatedAt = new Date().toISOString()
    await this.store.persist()
    if (patch.fit !== undefined) await this.adapter.setFit(this.state.fit)
    this.schedule()
    return this.state
  }
}
