import { useMemo } from 'react'
import QRCode from 'qrcode'

interface Props {
  url: string
  className?: string
}

/** 由官方 LINE 網址即時產生 QR Code（SVG），網址更改後會自動更新 */
export default function LineQrCode({ url, className = '' }: Props) {
  const { size, path } = useMemo(() => {
    const qr = QRCode.create(url, { errorCorrectionLevel: 'M' })
    const n = qr.modules.size
    let d = ''
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.modules.get(r, c)) d += `M${c + 4},${r + 4}h1v1h-1z`
      }
    }
    return { size: n + 8, path: d }
  }, [url])

  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="官方 LINE QR Code" shapeRendering="crispEdges" className={className}>
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#2b2b2b" />
    </svg>
  )
}
