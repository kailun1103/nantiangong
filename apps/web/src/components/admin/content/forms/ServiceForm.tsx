import { Link } from 'react-router'
import { emptyRichTextDoc } from '../../../../lib/rich-text-editor/allowlist'
import StatusBadge from '../../ui/StatusBadge'
import ContentMediaPicker from '../fields/ContentMediaPicker'
import { USAGE_PREVIEWS } from '../model/media'
import FormSection from '../fields/FormSection'
import RichTextField from '../fields/RichTextField'
import ServiceOfferingsField from '../fields/ServiceOfferingsField'
import ServiceScheduleField from '../fields/ServiceScheduleField'
import SeoFields from '../fields/SeoFields'
import SlugField from '../fields/SlugField'
import StringListField from '../fields/StringListField'
import TextField from '../fields/TextField'
import { fieldError, itemErrors } from '../model/issues'
import { CONTENT_LIMITS } from '../model/limits'
import type { EntryBooking, KindFormProps } from '../model/entry'
import type { ServicePayload } from '../model/payloads'

const MAX = CONTENT_LIMITS.service

/** 預約設定摘要（唯讀）：開關在「服務預約設定」調整並留紀錄，不跟著介紹草稿發布 */
function BookingSummary({ booking }: { booking: EntryBooking | null }) {
  return (
    <FormSection title="預約設定" description="是否開放線上預約、是否只限特定日期，要到「服務預約設定」另外調整；不會跟著這份介紹草稿發布。">
      {booking ? (
        <div className="flex flex-col gap-4 border border-line bg-paper px-4 py-4">
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
            <div>
              <dt className="text-sm text-ink-muted">預約代碼</dt>
              <dd className="mt-0.5 font-medium break-all">{booking.code}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">線上預約</dt>
              <dd className="mt-0.5">
                <StatusBadge tone={booking.bookingEnabled ? 'success' : 'muted'}>{booking.bookingEnabled ? '開放中' : '未開放'}</StatusBadge>
              </dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">可預約日期</dt>
              <dd className="mt-0.5">{booking.specialDateOnly ? '只限特定日期' : '一般日期'}</dd>
            </div>
          </dl>
          <p className="text-[0.9375rem] text-ink-muted">
            官網要能預約，需同時符合：服務介紹已發布、線上預約已開放，以及有可接受這項服務的時段。修改名稱或費用文字不會改變既有預約。
          </p>
          <Link to={`/admin/booking-services/${booking.serviceId}`} className="btn btn-outline btn-sm w-fit">
            到服務預約設定
          </Link>
        </div>
      ) : (
        <p className="border border-line bg-paper px-4 py-4 text-[0.9375rem] text-ink-muted">
          目前讀不到這項服務的預約設定。新服務預設不開放預約，可到
          <Link to="/admin/booking-services" className="text-vermilion underline underline-offset-4">
            服務預約設定
          </Link>
          查看。
        </p>
      )}
    </FormSection>
  )
}

/** 服務介紹：名稱、代表字、一句說明、長文、適用情況、準備事項、時間與費用文字、照片 */
export default function ServiceForm({ value, onChange, errors, entry, readOnly }: KindFormProps<ServicePayload>) {
  const payload = value.payload
  const set = <K extends keyof ServicePayload>(key: K, next: ServicePayload[K]) => onChange({ ...value, payload: { ...payload, [key]: next } })

  return (
    <div className="flex flex-col gap-10">
      <FormSection title="基本資料">
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_10rem]">
          <TextField
            label="服務名稱"
            required
            value={payload.name}
            onChange={(name) => set('name', name)}
            max={MAX.name}
            error={fieldError(errors, 'name')}
            readOnly={readOnly}
          />
          <TextField
            label="代表字"
            required
            value={payload.mark}
            onChange={(mark) => set('mark', mark)}
            max={MAX.mark}
            description="1–2 個字，列表與服務頁的大字符號。"
            error={fieldError(errors, 'mark')}
            readOnly={readOnly}
          />
        </div>
        <SlugField
          value={value.slug}
          onChange={(slug) => onChange({ ...value, slug })}
          locked={!entry.slugEditable}
          pathPrefix="/services/"
          example="buyun-jigai"
          error={errors.slug}
          readOnly={readOnly}
        />
        <TextField
          label="一句說明"
          required
          rows={2}
          value={payload.tagline}
          onChange={(tagline) => set('tagline', tagline)}
          max={MAX.tagline}
          description="服務列表、首頁與分享時顯示的簡短介紹。"
          error={fieldError(errors, 'tagline')}
          readOnly={readOnly}
        />
      </FormSection>

      <FormSection title="服務介紹">
        <RichTextField
          label="服務介紹"
          value={payload.intro ?? emptyRichTextDoc()}
          onChange={(intro) => set('intro', intro)}
          error={fieldError(errors, 'intro')}
          readOnly={readOnly}
          description="服務頁的完整說明，例如辦理流程與注意事項。可使用標題、清單、連結與媒體庫圖片。"
        />
      </FormSection>

      <FormSection title="節日與日期表" description="有固定日期的服務使用，例如麒麟日、鳳凰日。已過的日期在官網會自動變淡。">
        <ServiceScheduleField value={payload.schedule} onChange={(schedule) => set('schedule', schedule)} errors={errors} readOnly={readOnly} />
      </FormSection>

      <FormSection title="項目格子" description="同一頁有好幾種法事時使用，一格一種，例如天赦日的其他補財庫法事、專項吉事。沒填名稱的格子官網不會顯示，可以先放著慢慢填。">
        <ServiceOfferingsField value={payload.offerings} onChange={(offerings) => set('offerings', offerings)} errors={errors} readOnly={readOnly} />
      </FormSection>

      <FormSection title="適用情況與準備事項">
        <StringListField
          label="適用情況"
          itemLabel="適用情況"
          description="每項一句，官網依順序以清單顯示。"
          items={payload.suitableFor}
          onChange={(suitableFor) => set('suitableFor', suitableFor)}
          maxItems={MAX.listItems}
          maxItemLength={MAX.listItem}
          error={errors.suitableFor}
          itemErrors={itemErrors(errors, 'suitableFor')}
          readOnly={readOnly}
        />
        <StringListField
          label="準備事項"
          itemLabel="準備事項"
          description="申請人需要事先準備的資料或物品，每項一句。"
          items={payload.preparation}
          onChange={(preparation) => set('preparation', preparation)}
          maxItems={MAX.listItems}
          maxItemLength={MAX.listItem}
          error={errors.preparation}
          itemErrors={itemErrors(errors, 'preparation')}
          readOnly={readOnly}
        />
      </FormSection>

      <FormSection title="時間與費用">
        <div className="grid gap-6 md:grid-cols-2">
          <TextField
            label="所需時間"
            value={payload.duration}
            onChange={(duration) => set('duration', duration)}
            max={MAX.duration}
            description="未填表示尚未確認，官網顯示洽詢提示。"
            error={fieldError(errors, 'duration')}
            readOnly={readOnly}
          />
          <TextField
            label="費用說明"
            value={payload.fee}
            onChange={(fee) => set('fee', fee)}
            max={MAX.fee}
            description="只是介紹文字，不會產生線上付款。未填表示尚未確認。"
            error={fieldError(errors, 'fee')}
            readOnly={readOnly}
          />
        </div>
      </FormSection>

      <FormSection title="照片">
        <ContentMediaPicker
          label="服務照片"
          value={payload.image}
          onChange={(image) => set('image', image)}
          error={fieldError(errors, 'image')}
          description="服務頁與列表使用的照片；可調整焦點避免重要部分被裁切。"
          aspect="cover"
          previews={USAGE_PREVIEWS.service}
          readOnly={readOnly}
        />
      </FormSection>

      <BookingSummary booking={entry.booking} />

      <SeoFields
        value={payload.seo}
        onChange={(seo) => set('seo', seo)}
        errors={errors}
        fallbackTitle={payload.name}
        fallbackDescription={payload.tagline}
        readOnly={readOnly}
      />
    </div>
  )
}
