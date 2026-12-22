import { useRef, useState } from 'react'
import { CloudUpload, FileImage, LoaderCircle, X } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Progress } from '@/components/ui/progress'
import { uploadPhotos } from '@/lib/api'
import { formatBytes } from '@/lib/format'

interface UploadDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  albums: Array<{ name: string }>
  currentAlbum: string
  onUploaded: () => Promise<void>
}

export function UploadDialog({ open, onOpenChange, albums, currentAlbum, onUploaded }: UploadDialogProps) {
  const [files, setFiles] = useState<File[]>([])
  const [album, setAlbum] = useState(currentAlbum)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const isImageFile = (file: File) => /\.(jpe?g|png|webp|gif)$/i.test(file.name) || file.type.startsWith('image/')
  const allImages = files.length > 0 && files.every(isImageFile)

  const addFiles = (incoming: FileList | File[]) => {
    const list = Array.from(incoming)
    const accepted = list.filter((file) => !/\.(exe|bat|cmd|com|msi|ps1|sh|scr|dll|lnk|vbs|jar)$/i.test(file.name) && file.size > 0)
    if (accepted.length !== list.length) toast.warning('已跳过可执行脚本或空文件')
    setFiles((previous) => [...previous, ...accepted].slice(0, 200))
  }

  const close = (next: boolean) => {
    if (!uploading) onOpenChange(next)
  }

  const submit = async () => {
    if (!files.length) return toast.error('请先选择照片')
    setUploading(true)
    setProgress(0)
    try {
      const result = await uploadPhotos(files, album, setProgress)
      const message = allImages ? `成功导入 ${result.imported.length} 张照片` : `成功上传 ${result.imported.length} 项内容`
      if (result.failed.length) {
        toast.warning(`${message}，${result.failed.length} 项失败`, {
          description: result.failed.slice(0, 3).map((item) => `${item.name}：${item.error}`).join('\n'),
        })
      } else toast.success(message)
      setFiles([])
      await onUploaded()
      onOpenChange(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '上传失败')
    } finally {
      setUploading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>导入照片</DialogTitle>
          <DialogDescription>内容只保存在本地。支持 JPEG、PNG、WebP、GIF（单张最大 20MB），也支持 PDF、压缩包等非图片文件（默认单文件 200MB），单批最多 200 个。</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <label className="text-sm font-medium">导入到相册</label>
          <Select value={album} onValueChange={setAlbum} disabled={uploading}>
            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {albums.map((item) => <SelectItem key={item.name} value={item.name}>{item.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div
          className={`upload-dropzone ${dragging ? 'upload-dropzone-active' : ''}`}
          onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files) }}
        >
          <CloudUpload size={34} />
          <p className="font-medium">拖放照片或文件到这里</p>
          <p className="text-sm text-muted-foreground">非图片文件会归入相册文件列表，不会打断照片轮播</p>
          <Button type="button" variant="outline" onClick={() => inputRef.current?.click()} disabled={uploading}>选择文件</Button>
          <input ref={inputRef} className="hidden" type="file" multiple onChange={(event) => { if (event.target.files) addFiles(event.target.files); event.target.value = '' }} />
        </div>
        {files.length > 0 && (
          <div className="max-h-44 space-y-2 overflow-y-auto rounded-lg border p-3">
            {files.map((file, index) => (
              <div key={`${file.name}-${file.lastModified}-${index}`} className="flex items-center gap-3 text-sm">
                <FileImage className="shrink-0 text-muted-foreground" size={17} />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <span className="text-xs text-muted-foreground">{formatBytes(file.size)}</span>
                <button aria-label={`移除 ${file.name}`} disabled={uploading} onClick={() => setFiles((previous) => previous.filter((_, itemIndex) => itemIndex !== index))}><X size={15} /></button>
              </div>
            ))}
          </div>
        )}
        {uploading && <div className="space-y-2"><Progress value={progress} /><p className="text-center text-xs text-muted-foreground">正在上传并校验图片… {progress}%</p></div>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={uploading}>取消</Button>
          <Button onClick={submit} disabled={!files.length || uploading}>
            {uploading && <LoaderCircle className="animate-spin" />}{allImages || !files.length ? `导入 ${files.length || ''} 张照片` : `导入 ${files.length} 个文件`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
