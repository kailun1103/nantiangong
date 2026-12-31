import { Link } from 'react-router'
import { whyVisit } from '../../data/whyVisit'

/**
 * 關於頁最上方的卷軸：進頁時展開一次，一端固定、另一端的紙卷滾開（寬螢幕往右、窄螢幕往下），全程約 4 秒，之後靜止。
 * 字本來就在紙上，隨紙攤開露出；攤開後四顆印章依序蓋下。
 * 「看服務項目」是掛在木軸上的吊牌：跟著紙卷移動，停下時晃幾下；不占版面高度（窄螢幕只多一點）。
 * 動畫全用 CSS：沒有 JavaScript 也會播完並顯示內容；「減少動態效果」時直接顯示展開的卷軸（見 index.css 的 .scroll）。
 * 卷軸是裝飾用的底圖，隨內容長短伸縮；文字都是網頁文字。
 */
export default function WhyVisitScroll() {
  const { eyebrow, title, reasons, link } = whyVisit

  return (
    <section aria-labelledby="why-visit-title" className="overflow-x-clip pt-3 pb-2 lg:pt-5 lg:pb-4">
      <div className="scroll">
        <div aria-hidden="true" className="scroll-paper" />
        <div className="scroll-content">
          <p className="font-serif font-medium tracking-[0.14em] text-vermilion lg:text-lg">{eyebrow}</p>
          <h1 id="why-visit-title" className="mt-1 text-[1.75rem] leading-[1.4] tracking-[0.08em] xl:text-[2.625rem]">
            {title.map((part) => (
              <span key={part} className="inline-block">
                {part}
              </span>
            ))}
          </h1>

          <ul className="mt-5 grid lg:mt-6 lg:grid-cols-2 lg:gap-x-10 xl:gap-x-14">
            {reasons.map((reason) => (
              <li key={reason.title} className="flex gap-4 border-t border-[#c9ab74] py-5 xl:gap-6 xl:py-6">
                <img src={reason.seal} alt="" width={288} height={288} className="scroll-seal size-13 shrink-0 xl:size-[4.75rem]" />
                <div>
                  {/* 只在標點後換行，標題不會斷在詞中間 */}
                  <h2 className="text-lg leading-[1.5] tracking-[0.06em] break-keep wrap-anywhere min-[375px]:text-xl xl:text-[1.625rem]">
                    {reason.title}
                  </h2>
                  <p className="mt-1 leading-[1.8] text-pretty text-ink-soft xl:text-lg">{reason.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        {/* 吊牌：外層跟著紙卷滾開，連結跟著紙卷中心，牌子自己晃動 */}
        <div className="scroll-tag">
          <Link to={link.to} className="scroll-tag-link">
            <span className="scroll-tag-board">{link.label}</span>
          </Link>
        </div>
        {/* 木軸疊在紙與文字上面：紙卷滾過的地方才露出文字 */}
        <div aria-hidden="true" className="scroll-rod scroll-rod-start" />
        <div aria-hidden="true" className="scroll-rod scroll-rod-end" />
      </div>
    </section>
  )
}
