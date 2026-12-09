import { FALLBACK } from '../../data/site'
import { useSiteInfo } from '../../hooks/useSiteInfo'
import Address from '../ui/Address'
import ContactActions from '../ui/ContactActions'
import InfoList from '../ui/InfoList'
import SectionTitle from '../ui/SectionTitle'

export default function ContactBlock() {
  const contact = useSiteInfo()
  return (
    <section aria-labelledby="home-contact">
      <div className="wrap py-20 md:py-28">
        <SectionTitle id="home-contact" title="聯絡交通" />
        <div className="mt-10 grid gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-7">
            <Address className="text-[clamp(1.75rem,4.6vw,3rem)]" />
            <InfoList
              className="mt-10"
              items={[
                ...(contact.mrt ? [{ label: '捷運', value: contact.mrt }] : []),
                {
                  label: '電話',
                  value: (
                    <a href={contact.phoneHref} className="underline decoration-gold underline-offset-4 hover:text-vermilion">
                      {contact.phoneDisplay}
                    </a>
                  ),
                },
                { label: '開放時間', value: contact.openingHours ?? <span className="text-ink-muted">{FALLBACK.visit}</span> },
              ]}
            />
          </div>
          <ContactActions className="lg:col-span-4 lg:col-start-9 lg:self-end" />
        </div>
      </div>
    </section>
  )
}
