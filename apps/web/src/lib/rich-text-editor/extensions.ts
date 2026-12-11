import { Node, mergeAttributes, type Extensions } from '@tiptap/core'
import { Placeholder } from '@tiptap/extensions'
import StarterKit from '@tiptap/starter-kit'
import { RICH_TEXT_LIMITS, isAllowedHref, isMediaId, mediaPreviewUrl, type MediaImageAttrs } from './allowlist'

/*
 * 後台長文編輯器的 Tiptap 設定：
 * - StarterKit 只留 allowlist 內的節點與標記（段落、h2／h3、清單、換行、粗體、斜體、連結）與復原／重做；
 * - 連結只接受 isAllowedHref 通過的網址（貼上或自動連結也一樣），編輯中點擊不開啟；
 * - 圖片使用自訂 mediaImage 節點，只存媒體庫 id 與文字，不接受任意 src（不用 extension-image）。
 */

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    mediaImage: {
      /** 在游標位置插入媒體庫圖片 */
      insertMediaImage: (attrs: MediaImageAttrs) => ReturnType
    }
  }
}

function readString(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

/** 媒體庫圖片節點；編輯器內以 /media/{id}/w960 預覽，畫面由後台的 node view 提供 */
export const MediaImage = Node.create({
  name: 'mediaImage',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      mediaId: { default: null, rendered: false },
      alt: { default: '', rendered: false },
      caption: { default: null, rendered: false },
    }
  },

  parseHTML() {
    // 只接受本編輯器自己複製出去的圖片（帶有效的媒體 id），一般 <img> 貼上時會被忽略
    return [
      {
        tag: 'figure[data-media-image]',
        getAttrs: (element) => {
          const mediaId = element.getAttribute('data-media-id')
          if (!isMediaId(mediaId)) return false
          const img = element.querySelector('img')
          const caption = element.querySelector('figcaption')?.textContent?.trim() ?? ''
          return {
            mediaId,
            alt: readString(img?.getAttribute('alt') ?? '', RICH_TEXT_LIMITS.maxAltLength),
            caption: caption ? caption.slice(0, RICH_TEXT_LIMITS.maxCaptionLength) : null,
          }
        },
      },
    ]
  },

  renderHTML({ node, HTMLAttributes }) {
    const mediaId = isMediaId(node.attrs.mediaId) ? node.attrs.mediaId : ''
    const alt = readString(node.attrs.alt, RICH_TEXT_LIMITS.maxAltLength)
    const caption = readString(node.attrs.caption, RICH_TEXT_LIMITS.maxCaptionLength)
    const figure = mergeAttributes(HTMLAttributes, { 'data-media-image': '', 'data-media-id': mediaId })
    const img = ['img', { src: mediaId ? mediaPreviewUrl(mediaId) : '', alt }] as const
    return caption ? ['figure', figure, img, ['figcaption', {}, caption]] : ['figure', figure, img]
  },

  addCommands() {
    return {
      insertMediaImage:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: { mediaId: attrs.mediaId, alt: attrs.alt, caption: attrs.caption || null },
          }),
    }
  },
})

export interface RichTextExtensionOptions {
  /** 加上 node view 的 mediaImage 版本 */
  mediaImage?: typeof MediaImage
  /**
   * 是否提供標題。關閉時 schema 不含 heading：打「## 」或貼上 <h2> 都會變成一般段落；
   * 舊內容的標題要先以 headingsToParagraphs 轉換，否則 Tiptap 會因不認得的節點而清空內容。
   */
  headings?: boolean
  /** 編輯器空白時的提示文字 */
  placeholder?: string
}

/** 編輯器使用的全部 extension */
export function createRichTextExtensions({ mediaImage = MediaImage, headings = true, placeholder }: RichTextExtensionOptions = {}): Extensions {
  return [
    StarterKit.configure({
      blockquote: false,
      code: false,
      codeBlock: false,
      horizontalRule: false,
      strike: false,
      underline: false,
      heading: headings ? { levels: [2, 3] } : false,
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        defaultProtocol: 'https',
        protocols: ['mailto', 'tel'],
        isAllowedUri: (url) => isAllowedHref(url),
        shouldAutoLink: (url) => isAllowedHref(url),
        HTMLAttributes: { target: null, rel: 'noopener noreferrer nofollow' },
      },
    }),
    mediaImage,
    // 只在整份文件空白時顯示（樣式見 RichTextEditor 的 is-editor-empty）
    ...(placeholder ? [Placeholder.configure({ placeholder })] : []),
  ]
}
