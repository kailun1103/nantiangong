import { describe, expect, it } from 'vitest'
import { originalDownloadFilename } from './media.mapper'

// 下載原檔的檔名：副檔名必須符合實際格式，避免夾帶 HTML 的圖片以 .html 存到電腦
describe('originalDownloadFilename', () => {
  it('副檔名已符合實際格式時沿用原檔名（大小寫不拘，JPEG 可用 jpg 或 jpeg）', () => {
    expect(originalDownloadFilename('廟埕.jpg', 'image/jpeg')).toBe('廟埕.jpg')
    expect(originalDownloadFilename('IMG_0001.JPEG', 'image/jpeg')).toBe('IMG_0001.JPEG')
    expect(originalDownloadFilename('logo.PNG', 'image/png')).toBe('logo.PNG')
    expect(originalDownloadFilename('hero.webp', 'image/webp')).toBe('hero.webp')
  })

  it('副檔名不符或沒有副檔名時，補上實際格式的副檔名', () => {
    expect(originalDownloadFilename('evil.html', 'image/jpeg')).toBe('evil.html.jpg')
    expect(originalDownloadFilename('evil.svg', 'image/png')).toBe('evil.svg.png')
    expect(originalDownloadFilename('photo.png', 'image/webp')).toBe('photo.png.webp')
    expect(originalDownloadFilename('image', 'image/jpeg')).toBe('image.jpg')
    expect(originalDownloadFilename('trailing.', 'image/png')).toBe('trailing..png')
  })

  it('不認得的格式一律補 .bin，不沿用原副檔名', () => {
    expect(originalDownloadFilename('page.html', 'text/html')).toBe('page.html.bin')
  })
})
