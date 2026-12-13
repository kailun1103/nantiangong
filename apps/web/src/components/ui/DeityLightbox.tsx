import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { stepIndex, swipeStep, type LightboxDeity } from '../../lib/public-content/deityLightbox'
import { statueText } from '../../lib/public-content/format'
import { toSrcSet, type PublicImage } from '../../lib/public-content/image'
import InfoList, { type InfoItem } from './InfoList'
import { DeityDescription } from './Labels'

interface Props {
  /** 這一區可切換的神明（呼叫端已用 lightboxDeities 過濾，都有可用照片） */
  deities: readonly LightboxDeity[]
  /** 目前顯示第幾位；null 為關閉 */
  index: number | null
  /** 切換時傳新的位置，關閉時傳 null */
  onChange: (index: number | null) => void
  /** 區塊名稱（主祀神明、陪祀神明、護法將帥），顯示在名稱上方 */
  groupLabel: string
}

/** 照片區的實際寬度：電腦版約 50rem（視窗寬扣掉右側文字欄），手機與平板滿版 */
const PHOTO_SIZES = '(min-width: 1024px) 50rem, 100vw'

/** 完整照片：object-contain 不裁切，也不套用焦點與放大倍率；載入後淡入，失敗時顯示文字、不留破圖 */
function LightboxPhoto({ image, alt, roomy }: { image: PublicImage; alt: string; roomy: boolean }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <div role="img" aria-label={`${alt}（照片暫時無法顯示）`} className="placeholder absolute inset-0 flex items-center justify-center">
        {/* 壓在斜線底色上：ink-soft 最不利處約 5.8:1（ink-muted 只有約 4.1:1） */}
        <span className="text-[0.9375rem] tracking-[0.12em] text-ink-soft">照片暫時無法顯示</span>
      </div>
    )
  }
  const srcSet = toSrcSet(image)
  return (
    <img
      src={image.src}
      srcSet={srcSet || undefined}
      sizes={srcSet ? PHOTO_SIZES : undefined}
      width={image.width || undefined}
      height={image.height || undefined}
      alt={alt}
      decoding="async"
      draggable={false}
      // 手機：上方留出關閉鈕（含瀏海安全區）的高度，照片不被關閉鈕蓋住；電腦版有左右切換鈕與計數時，四周多留空間
      className={`img-fade absolute inset-0 h-full w-full object-contain px-2 pt-[calc(max(0.5rem,env(safe-area-inset-top))+3rem)] pb-2 sm:p-4 ${roomy ? 'lg:px-20 lg:py-12' : 'lg:p-8'}`}
      onLoad={(e) => {
        e.currentTarget.dataset.loaded = 'true'
      }}
      onError={() => setFailed(true)}
    />
  )
}

function StepButton({ delta, target, onClick }: { delta: -1 | 1; target: LightboxDeity; onClick: () => void }) {
  const label = delta === -1 ? '上一位' : '下一位'
  const Icon = delta === -1 ? ChevronLeft : ChevronRight
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label}：${target.name}`}
      // 手機：照片下方一列，圖示加文字；電腦：照片左右兩側的方形按鈕（外層 pointer-events-none，按鈕自己接收點擊）
      className="pointer-events-auto inline-flex min-h-12 items-center gap-1 px-3 tracking-[0.12em] text-ink transition-colors hover:text-vermilion lg:size-12 lg:justify-center lg:border lg:border-line lg:bg-paper/90 lg:px-0"
    >
      {delta === 1 && <span className="lg:hidden">{label}</span>}
      <Icon size={22} aria-hidden="true" />
      {delta === -1 && <span className="lg:hidden">{label}</span>}
    </button>
  )
}

/**
 * 神明照片懸浮視窗（原生 <dialog> showModal）：完整大照片、名稱與完整介紹。
 * 背景不可操作、焦點限制在視窗內；關閉鈕、Esc、點暗色背景關閉。
 * 同一區有多位時可左右切換（按鈕、鍵盤 ←／→、手機左右滑），頭尾循環。
 */
export default function DeityLightbox({ deities, index, onChange, groupLabel }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  // 開啟時的那一位：關閉後焦點回到它的觸發按鈕（中途切換過也一樣，頁面停在原本位置）
  const openerRef = useRef<string | null>(null)
  // 按下與放開都在暗色背景上才關閉（從內容拖曳選字、在背景放開時不誤關）
  const backdropPressRef = useRef(false)
  const touchRef = useRef<{ id: number; x: number; y: number; multi: boolean } | null>(null)
  const titleId = useId()
  // 切換後才朗讀「第幾位」；剛開啟時由視窗名稱朗讀，不重複
  const [switchedTo, setSwitchedTo] = useState<number | null>(null)

  const deity = index !== null ? (deities[index] ?? null) : null
  const open = deity !== null
  const slug = deity?.slug ?? null
  const count = deities.length
  const multiple = count > 1
  const prevDeity = index !== null && multiple ? deities[stepIndex(index, -1, count)] : undefined
  const nextDeity = index !== null && multiple ? deities[stepIndex(index, 1, count)] : undefined

  if (!open && switchedTo !== null) setSwitchedTo(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      if (dialog.open) return
      openerRef.current = slug
      dialog.showModal()
      closeRef.current?.focus()
      return
    }
    if (dialog.open) dialog.close()
    const opener = openerRef.current
    if (opener === null) return
    openerRef.current = null
    // Safari 點按鈕不會讓按鈕取得焦點，不能依賴開啟前的 activeElement，直接找觸發按鈕；不捲動頁面
    document.querySelector<HTMLElement>(`[data-deity-trigger="${CSS.escape(opener)}"]`)?.focus({ preventScroll: true })
  }, [open, slug])

  // 預先載入上一位、下一位的照片，切換時不必等下載
  useEffect(() => {
    if (index === null || count < 2) return
    for (const delta of [-1, 1] as const) {
      const neighbour = deities[stepIndex(index, delta, count)]
      if (!neighbour) continue
      const img = new Image()
      img.decoding = 'async'
      img.sizes = PHOTO_SIZES
      img.srcset = toSrcSet(neighbour.image)
      img.src = neighbour.image.src
    }
  }, [index, count, deities])

  const close = () => onChange(null)

  const go = (delta: -1 | 1) => {
    if (index === null || !multiple) return
    const next = stepIndex(index, delta, count)
    setSwitchedTo(next)
    onChange(next)
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLDialogElement>) => {
    // 保留 Alt+← 等瀏覽器快捷鍵
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const delta = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (delta === 0 || !multiple) return
    e.preventDefault()
    go(delta)
  }

  const handleTouchStart = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch') return
    // 第二根手指放下（雙指縮放）就不算滑動
    const touch = touchRef.current
    touchRef.current = touch ? { ...touch, multi: true } : { id: e.pointerId, x: e.clientX, y: e.clientY, multi: false }
  }

  const handleTouchEnd = (e: PointerEvent<HTMLDivElement>) => {
    const touch = touchRef.current
    if (!touch || touch.id !== e.pointerId) return
    touchRef.current = null
    // 頁面已用雙指放大時，橫向手勢是在移動畫面，不切換
    if (touch.multi || (window.visualViewport?.scale ?? 1) > 1) return
    const step = swipeStep(e.clientX - touch.x, e.clientY - touch.y)
    if (step !== 0) go(step)
  }

  const facts: InfoItem[] = []
  if (deity?.category === 'MAIN') {
    const statues = statueText(deity.statueCount)
    if (statues) facts.push({ label: '奉祀', value: statues })
    if (deity.ancestralTemple) facts.push({ label: '祖廟', value: deity.ancestralTemple })
  }

  const announcement = deity && index !== null && switchedTo === index ? `${deity.name}，第 ${index + 1} 位，共 ${count} 位` : ''

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={open ? titleId : undefined}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      // 瀏覽器自行關閉視窗時（例如連按兩次 Esc）同步狀態
      onClose={() => {
        if (index !== null) close()
      }}
      onPointerDown={(e) => {
        backdropPressRef.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        const fromBackdrop = backdropPressRef.current && e.target === e.currentTarget
        backdropPressRef.current = false
        if (fromBackdrop) close()
      }}
      onKeyDown={handleKeyDown}
      // 手機滿版；平板四周留 1rem；電腦寬 72rem 以內、高不超過視窗。內容填滿整個方框，點到的都是內容，不會誤判成背景
      className="lightbox m-auto h-dvh max-h-none w-full max-w-none overflow-hidden bg-paper p-0 text-ink sm:h-[calc(100dvh-2rem)] sm:w-[calc(100%-2rem)] sm:border sm:border-line-strong sm:shadow-[0_24px_60px_-20px_rgb(0_0_0/0.6)] lg:h-[min(52rem,calc(100dvh-2rem))] lg:w-[min(72rem,calc(100%-2rem))]"
    >
      {deity && index !== null && (
        <div className="relative h-full">
          {/* 關閉鈕在捲動區外，手機上下捲動時仍固定在右上角 */}
          <button
            ref={closeRef}
            type="button"
            onClick={close}
            className="absolute top-[max(0.5rem,env(safe-area-inset-top))] right-[max(0.5rem,env(safe-area-inset-right))] z-10 inline-flex size-11 items-center justify-center border border-line bg-paper/90 text-ink transition-colors hover:text-vermilion sm:top-3 sm:right-3"
          >
            <X size={22} aria-hidden="true" />
            <span className="sr-only">關閉</span>
          </button>

          {/* 手機與平板：照片在上、文字在下，整個視窗上下捲動；電腦：左照片、右文字欄（各自捲動） */}
          <div className="h-full overflow-y-auto overscroll-contain lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:overflow-hidden">
            <div className="relative lg:min-h-0">
              {/*
                touch-action: pan-y 讓手指上下捲動照常，左右滑交給切換；保留雙指放大看細節。
                手機的高度另加上方留給關閉鈕的空間，照片本身維持 min(60dvh,125vw) 左右的大小
              */}
              <div
                className="relative h-[calc(min(60dvh,125vw)+max(0.5rem,env(safe-area-inset-top))+2.5rem)] touch-pan-y touch-pinch-zoom bg-paper-3 sm:h-[min(60dvh,125vw)] lg:h-full"
                onPointerDown={handleTouchStart}
                onPointerUp={handleTouchEnd}
                onPointerCancel={(e) => {
                  if (touchRef.current?.id === e.pointerId) touchRef.current = null
                }}
              >
                <LightboxPhoto key={deity.slug} image={deity.image} alt={deity.image.alt || deity.name} roomy={multiple} />
              </div>

              {prevDeity && nextDeity && (
                // 手機：照片下方一列（上一位、計數、下一位）；電腦：疊在照片上，按鈕在左右兩側垂直置中、計數在下方
                <div className="flex items-center justify-between gap-2 border-b border-line px-2 py-1 lg:pointer-events-none lg:absolute lg:inset-0 lg:border-0 lg:p-4">
                  <StepButton delta={-1} target={prevDeity} onClick={() => go(-1)} />
                  <p className="text-[0.9375rem] tracking-[0.12em] text-ink-muted tabular-nums lg:absolute lg:bottom-3 lg:left-1/2 lg:-translate-x-1/2 lg:bg-paper/90 lg:px-3 lg:py-0.5 lg:text-ink-soft">
                    {`${index + 1} / ${count}`}
                  </p>
                  <StepButton delta={1} target={nextDeity} onClick={() => go(1)} />
                </div>
              )}
            </div>

            {/* 文字欄：電腦版上方留出關閉鈕的位置，捲軸從關閉鈕下方開始 */}
            <div className="lg:flex lg:min-h-0 lg:flex-col lg:border-l lg:border-line lg:pt-16">
              {/* 換一位時重新掛載，捲動位置回到最上方 */}
              <div
                key={deity.slug}
                className="pt-8 pr-[max(1.5rem,env(safe-area-inset-right))] pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))] pl-[max(1.5rem,env(safe-area-inset-left))] sm:px-8 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pt-0 lg:pb-10"
              >
                <p className="text-[0.9375rem] tracking-[0.2em] text-ink-muted">{groupLabel}</p>
                <h2 id={titleId} className="mt-2 text-[1.875rem] leading-tight tracking-[0.16em] sm:text-[2.25rem] lg:text-[2rem]">
                  {deity.name}
                </h2>
                <span aria-hidden="true" className="mt-6 mb-7 block h-0.5 w-12 bg-vermilion" />
                <DeityDescription description={deity.description} />
                {facts.length > 0 && <InfoList className="mt-8" narrow items={facts} />}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* 切換時朗讀目前是哪一位；常駐在視窗內，內容變動才會被讀出 */}
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
    </dialog>
  )
}
