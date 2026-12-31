import sealDailyLife from '../assets/about-seal-daily-life.webp'
import sealSincerity from '../assets/about-seal-sincerity.webp'
import sealTradition from '../assets/about-seal-tradition.webp'
import sealUnderstanding from '../assets/about-seal-understanding.webp'

/** 關於頁卷軸的文案。這一段由宮方定稿後寫在程式裡，後台不能改；印章上的字是圖片 */
export const whyVisit = {
  eyebrow: '為什麼找禾光道室',
  /** 標題分兩段：手機各占一行，寬螢幕接成一行 */
  title: ['如果您是這樣，', '很適合來禾光道室'],
  reasons: [
    { seal: sealTradition, title: '想辦儀式，也在意規矩', text: '我們尊重經典與傳承，科儀按部就班。' },
    { seal: sealUnderstanding, title: '事情不順，卻找不到原因', text: '先一起了解問題所在，再談處理方向。' },
    { seal: sealSincerity, title: '怕被嚇，也怕被推銷', text: '我們不用恐懼說服您，要不要辦，由您決定。' },
    { seal: sealDailyLife, title: '想求心安，也想把日子過好', text: '把道教智慧帶進日常，慢慢安定下來。' },
  ],
  /** 掛在卷軸上的吊牌 */
  link: { to: '/services', label: '看服務項目' },
} as const
