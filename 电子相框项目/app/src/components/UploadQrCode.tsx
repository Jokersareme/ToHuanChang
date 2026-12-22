import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, ExternalLink, LoaderCircle } from 'lucide-react'
import QRCode from 'qrcode'
import { api } from '@/lib/api'

interface UploadQrCodeProps {
  dark?: boolean
  size?: number
  showLink?: boolean
  layout?: 'vertical' | 'horizontal'
}

export function UploadQrCode({ dark = false, size = 180, showLink = true, layout = 'vertical' }: UploadQrCodeProps) {
  const [qr, setQr] = useState<string>('')
  const [uploadUrl, setUploadUrl] = useState<string>('')
  const [configuredUrl, setConfiguredUrl] = useState(false)
  const [error, setError] = useState<string>('')
  const [copied, setCopied] = useState(false)

  const targetUrl = useMemo(() => {
    if (!uploadUrl) return ''
    const host = window.location.hostname
    if (!configuredUrl && host && host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
      return `${window.location.protocol}//${window.location.host}/upload`
    }
    return uploadUrl
  }, [uploadUrl, configuredUrl])

  useEffect(() => {
    let cancelled = false
    api.networkInfo()
      .then((info) => {
        if (!cancelled) {
          setUploadUrl(info.uploadUrls[0] || `${window.location.origin}/upload`)
          setConfiguredUrl(Boolean(info.configured))
        }
      })
      .catch(() => {
        if (!cancelled) setUploadUrl(`${window.location.origin}/upload`)
      })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!targetUrl) return
    let cancelled = false
    QRCode.toDataURL(targetUrl, { width: size * 2, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#10212f', light: '#ffffff' } })
      .then((dataUrl) => { if (!cancelled) setQr(dataUrl) })
      .catch(() => { if (!cancelled) setError('二维码生成失败') })
    return () => { cancelled = true }
  }, [targetUrl, size])

  const copyLink = async () => {
    if (!targetUrl) return
    try {
      await navigator.clipboard.writeText(targetUrl)
    } catch {
      const input = document.createElement('textarea')
      input.value = targetUrl
      document.body.appendChild(input)
      input.select()
      document.execCommand('copy')
      input.remove()
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  const content = error ? (
    <p className="qr-hint">{error}</p>
  ) : (
    <>
      <p className="qr-url">{targetUrl || '正在获取相框局域网地址…'}</p>
      <p className="qr-hint">{layout === 'horizontal' ? '同一 Wi-Fi 下扫码，上传照片或文件' : '手机与相框连接同一 Wi-Fi，扫码即可上传照片或文件'}</p>
      <div className="qr-actions">
        <button type="button" onClick={() => void copyLink()}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? '已复制' : '复制链接'}</button>
        {showLink && targetUrl && <a href={targetUrl} target="_blank" rel="noreferrer">打开上传页<ExternalLink size={13} /></a>}
      </div>
    </>
  )

  if (layout === 'horizontal') {
    return (
      <div className={`qr-upload-block qr-horizontal ${dark ? 'qr-upload-dark' : ''}`}>
        <div className="qr-code-frame" style={{ width: size + 14, height: size + 14 }}>
          {qr ? <img src={qr} alt="手机扫码上传二维码" width={size} height={size} /> : <LoaderCircle size={22} className="animate-spin text-slate-400" />}
        </div>
        <div className="qr-side">{content}</div>
      </div>
    )
  }

  return (
    <div className={`qr-upload-block ${dark ? 'qr-upload-dark' : ''}`}>
      <div className="qr-code-frame" style={{ width: size + 20, height: size + 20 }}>
        {qr ? <img src={qr} alt="手机扫码上传二维码" width={size} height={size} /> : <LoaderCircle size={26} className="animate-spin text-slate-400" />}
      </div>
      {content}
    </div>
  )
}
