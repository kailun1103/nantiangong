// 預覽站由瀏覽器產生縮圖，避免在 Worker 內解碼數千萬像素的原圖。
// 400／960 供後台縮圖與預覽，1600／2400 讓寬螢幕的滿版照片不被放大而模糊。
// 迴圈最後一輪是最大的一張，表單的 width／height 即為其尺寸。
const PREVIEW_SIZES = [400, 960, 1600, 2400] as const

export async function addPreviewSizes(form: FormData, file: File, signal?: AbortSignal) {
  const image = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  try {
    const ctx = canvas.getContext('2d')
    if (!ctx || image.width * image.height > 64000000) throw new Error('無法處理圖片，請先縮小再上傳')
    form.set('filename', file.name)
    for (const size of PREVIEW_SIZES) {
      signal?.throwIfAborted()
      const ratio = Math.min(1, size / Math.max(image.width, image.height))
      canvas.width = Math.max(1, Math.round(image.width * ratio))
      canvas.height = Math.max(1, Math.round(image.height * ratio))
      // 改變畫布尺寸會重設繪圖設定，每輪都要重新指定高品質縮放，大幅縮小時才不會出現鋸齒
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      let blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.82))
      if (blob && blob.type !== 'image/webp') {
        blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82))
      }
      if (!blob) throw new Error('縮圖產生失敗，請改用較小的照片')
      form.set('width', String(canvas.width))
      form.set('height', String(canvas.height))
      form.set('w' + size, blob, 'w' + size)
    }
  } finally {
    image.close()
    canvas.width = canvas.height = 0
  }
}
