import { useState } from 'react'
import { Link } from 'react-router'
import { emptyRichTextDoc } from '../../../../lib/rich-text-editor/allowlist'
import ActionLinkField from '../fields/ActionLinkField'
import ContentMediaPicker from '../fields/ContentMediaPicker'
import { USAGE_PREVIEWS } from '../model/media'
import FormSection from '../fields/FormSection'
import RichTextField from '../fields/RichTextField'
import SeoFields from '../fields/SeoFields'
import SlugField from '../fields/SlugField'
import TextField from '../fields/TextField'
import TimeField from '../../ui/TimeField'
import { fieldError } from '../model/issues'
import { CONTENT_LIMITS } from '../model/limits'
import type { KindFormProps } from '../model/entry'
import type { EventPayload } from '../model/payloads'

const MAX = CONTENT_LIMITS.event
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

/** 時間欄位的前端提示：結束需有開始且晚於開始 */
function timeProblem(payload: EventPayload): { start?: string; end?: string } {
  const { startTime, endTime } = payload
  if (startTime && !TIME_PATTERN.test(startTime)) return { start: '請輸入 HH:mm 格式的時間' }
  if (endTime && !TIME_PATTERN.test(endTime)) return { end: '請輸入 HH:mm 格式的時間' }
  if (endTime && !startTime) return { end: '填寫結束時間時，請一併填寫開始時間' }
  if (startTime && endTime && endTime <= startTime) return { end: '結束時間必須晚於開始時間' }
  return {}
}

/** 法會活動：日期、時間、地點、摘要、活動說明、報名與封面 */
export default function EventForm({ value, onChange, errors, entry, readOnly }: KindFormProps<EventPayload>) {
  const payload = value.payload
  const set = <K extends keyof EventPayload>(key: K, next: EventPayload[K]) => onChange({ ...value, payload: { ...payload, [key]: next } })
  const time = timeProblem(payload)
  // 整日活動＝開始與結束都沒填；取消勾選後在填時間前仍顯示時間欄位
  const [wantsTimes, setWantsTimes] = useState(false)
  const allDay = !payload.startTime && !payload.endTime && !wantsTimes

  function setAllDay(checked: boolean) {
    setWantsTimes(!checked)
    if (checked) onChange({ ...value, payload: { ...payload, startTime: null, endTime: null } })
  }

  return (
    <div className="flex flex-col gap-10">
      <FormSection title="基本資料">
        <TextField
          label="標題"
          required
          value={payload.title}
          onChange={(title) => set('title', title)}
          max={MAX.title}
          error={fieldError(errors, 'title')}
          readOnly={readOnly}
        />
        <SlugField
          value={value.slug}
          onChange={(slug) => onChange({ ...value, slug })}
          locked={!entry.slugEditable}
          pathPrefix="/events/"
          error={errors.slug}
          readOnly={readOnly}
        />
        <div className="grid gap-6 md:grid-cols-3">
          <TextField
            label="日期"
            required
            type="date"
            value={payload.date ?? ''}
            onChange={(date) => set('date', date || null)}
            error={fieldError(errors, 'date')}
            description="台北時間的活動日期。"
            readOnly={readOnly}
          />
          {!allDay && (
            <>
              <TimeField
                label="開始時間"
                value={payload.startTime ?? ''}
                onChange={(startTime) => set('startTime', startTime || null)}
                error={fieldError(errors, 'startTime') ?? time.start}
                description="可直接輸入，例如 0930。"
                readOnly={readOnly}
              />
              <TimeField
                label="結束時間"
                value={payload.endTime ?? ''}
                onChange={(endTime) => set('endTime', endTime || null)}
                after={payload.startTime}
                error={fieldError(errors, 'endTime') ?? time.end}
                description="選單會標示活動長度。"
                readOnly={readOnly}
              />
            </>
          )}
        </div>
        <label className="-mt-2 flex min-h-11 items-start gap-3">
          <input
            type="checkbox"
            checked={allDay}
            disabled={readOnly}
            onChange={(e) => setAllDay(e.target.checked)}
            className="mt-1.5 size-5 accent-vermilion"
          />
          <span>
            <span className="font-medium">整日活動</span>
            <span className="block text-[0.9375rem] text-ink-muted">
              官網時間顯示「整日」，不需要填開始與結束時間。
            </span>
          </span>
        </label>
        <TextField
          label="地點"
          required
          value={payload.location}
          onChange={(location) => set('location', location)}
          max={MAX.location}
          error={fieldError(errors, 'location')}
          readOnly={readOnly}
        />
        <TextField
          label="摘要"
          required
          rows={3}
          value={payload.summary}
          onChange={(summary) => set('summary', summary)}
          max={MAX.summary}
          description="列表、首頁與分享時顯示的簡短說明。"
          error={fieldError(errors, 'summary')}
          readOnly={readOnly}
        />
        <label className="flex min-h-11 items-start gap-3">
          <input
            type="checkbox"
            checked={payload.isDemo}
            disabled={readOnly}
            onChange={(e) => set('isDemo', e.target.checked)}
            className="mt-1.5 size-5 accent-vermilion"
          />
          <span>
            <span className="font-medium">示範內容</span>
            <span className="block text-[0.9375rem] text-ink-muted">勾選後官網會標示「示範」，只供本機展示，不是正式公告。</span>
          </span>
        </label>
      </FormSection>

      <FormSection title="活動說明">
        <RichTextField
          label="活動說明"
          required
          value={payload.description ?? emptyRichTextDoc()}
          onChange={(description) => set('description', description)}
          error={fieldError(errors, 'description')}
          readOnly={readOnly}
          description="活動流程、注意事項等。可使用標題、清單、連結與媒體庫圖片。"
        />
      </FormSection>

      <FormSection
        title="報名"
        description={
          <>
            建立活動不會自動開放預約時段；需要接受預約時，請到
            <Link to="/admin/slots" className="text-vermilion underline underline-offset-4">
              時段設定
            </Link>
            另外安排。
          </>
        }
      >
        <TextField
          label="報名說明"
          rows={3}
          value={payload.registration}
          onChange={(registration) => set('registration', registration)}
          max={MAX.registration}
          description="例如「請以官方 LINE 或電話報名」。沒有報名需求可留空。"
          error={fieldError(errors, 'registration')}
          readOnly={readOnly}
        />
        <ActionLinkField
          legend="報名連結"
          path="registrationLink"
          value={payload.registrationLink}
          onChange={(registrationLink) => set('registrationLink', registrationLink)}
          errors={errors}
          description="可連到站內預約頁、電話或 https 報名網址。"
          readOnly={readOnly}
        />
      </FormSection>

      <FormSection title="封面">
        <ContentMediaPicker
          label="封面圖片"
          value={payload.cover}
          onChange={(cover) => set('cover', cover)}
          error={fieldError(errors, 'cover')}
          description="列表與活動頁上方的照片；可調整焦點避免重要部分被裁切。"
          aspect="cover"
          previews={USAGE_PREVIEWS.eventCover}
          readOnly={readOnly}
        />
      </FormSection>

      <SeoFields
        value={payload.seo}
        onChange={(seo) => set('seo', seo)}
        errors={errors}
        fallbackTitle={payload.title}
        fallbackDescription={payload.summary}
        readOnly={readOnly}
      />
    </div>
  )
}
