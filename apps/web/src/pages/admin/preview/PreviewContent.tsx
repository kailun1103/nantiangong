import { PublicSiteOverrideContext } from '../../../hooks/useSiteInfo'
import type { PreviewData } from '../../../lib/public-content/preview'
import RichText from '../../../lib/rich-text/RichText'
import { hasRichTextContent } from '../../../lib/rich-text/parse'
import HomeSections from '../../../components/home/HomeSections'
import Footer from '../../../components/layout/Footer'
import Header from '../../../components/layout/Header'
import AboutView from '../../../components/ui/AboutView'
import ContactView from '../../../components/ui/ContactView'
import EventDetailView from '../../../components/ui/EventDetailView'
import ServiceDetailView from '../../../components/ui/ServiceDetailView'
import ServicesHeader from '../../../components/ui/ServicesHeader'
import SectionTitle from '../../../components/ui/SectionTitle'

function Body({ preview }: { preview: PreviewData }) {
  switch (preview.kind) {
    case 'SERVICE':
      return <ServiceDetailView service={preview.service} others={preview.others} />
    case 'EVENT':
      return <EventDetailView event={preview.event} />
    case 'HOME':
      return <HomeSections {...preview.home} />
    case 'TEMPLE':
    case 'DEITY':
    case 'PRIEST':
      return <AboutView {...preview.about} />
    case 'SITE_SETTINGS':
      return (
        <>
          <ServicesHeader banner={preview.servicesBanner} level={2} />
          <ContactView />
          <section aria-labelledby="preview-privacy" className="border-t border-line">
            <div className="wrap py-16 md:py-20">
              <SectionTitle id="preview-privacy" title="隱私權告知" description="（網站設定中的告知文字，公開於 /privacy）" />
              {hasRichTextContent(preview.privacy) ? (
                <RichText doc={preview.privacy} className="mt-8 max-w-3xl" />
              ) : (
                <p className="mt-8 text-ink-muted">未填寫；官網會顯示內建的隱私權告知全文。</p>
              )}
            </div>
          </section>
        </>
      )
  }
}

/**
 * 以官網元件（頁首、內容、頁尾）呈現草稿或指定版本。
 * 全站資料改用預覽組成的版本：網站設定或宮廟資料的草稿會反映在頁首、頁尾與聯絡資訊。
 */
export default function PreviewContent({ preview }: { preview: PreviewData }) {
  return (
    <PublicSiteOverrideContext.Provider value={preview.site}>
      {/* 後台外層的行高與字距較緊，這裡恢復官網的設定，呈現與官網一致 */}
      <div className="bg-paper leading-[1.85] tracking-[0.02em]">
        <Header />
        <main id="main" tabIndex={-1} className="outline-none">
          <Body preview={preview} />
        </main>
        <Footer />
      </div>
    </PublicSiteOverrideContext.Provider>
  )
}
