import { useState, type ReactNode } from 'react'
import { emptyRichTextDoc } from '../../../../lib/rich-text-editor/allowlist'
import FormField from '../../ui/FormField'
import ContentMediaPicker from '../fields/ContentMediaPicker'
import { USAGE_PREVIEWS } from '../model/media'
import FormSection from '../fields/FormSection'
import HeaderThemeField from '../fields/HeaderThemeField'
import SocialAccountsField from '../fields/SocialAccountsField'
import RichTextField from '../fields/RichTextField'
import TextField from '../fields/TextField'
import { fieldError } from '../model/issues'
import { CONTENT_LIMITS } from '../model/limits'
import { mapQueryMismatch, withAddressPatch } from '../model/siteAddress'
import { isHttpsUrl } from '../model/validation'
import type { KindFormProps } from '../model/entry'
import type { BookingWindow, SiteAddress, SiteSettingsPayload } from '../model/payloads'

const MAX = CONTENT_LIMITS.site
const WINDOW = CONTENT_LIMITS.bookingWindow
/** 撥號電話：與後端相同，只能是數字，可用 + 開頭，6–15 位 */
const PHONE_TEL_PATTERN = /^\+?[0-9]{6,15}$/
const PHONE_TEL_MAX = 16

interface WholeNumberFieldProps {
  label: string
  value: number
  onChange: (next: number) => void
  min: number
  max: number
  unit: string
  description?: ReactNode
  error?: string
  readOnly: boolean
}

/**
 * 必填整數欄位：輸入中途不合規（空白、非整數、超出範圍）時只在欄位顯示提示，
 * 不寫回 payload，避免自動儲存送出後端一定會拒絕的值。
 */
function WholeNumberField({ label, value, onChange, min, max, unit, description, error, readOnly }: WholeNumberFieldProps) {
  const [pending, setPending] = useState<string | null>(null)
  const hint = pending !== null ? `請輸入 ${min}–${max} 的整數` : undefined

  function handleChange(raw: string) {
    const trimmed = raw.trim()
    const parsed = Number(trimmed)
    if (trimmed !== '' && Number.isInteger(parsed) && parsed >= min && parsed <= max) {
      setPending(null)
      onChange(parsed)
    } else {
      setPending(raw)
    }
  }

  return (
    <FormField label={label} required description={description} error={error ?? hint}>
      {(control) => (
        <div className="flex items-center gap-2">
          <input
            {...control}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            step={1}
            value={pending ?? String(value)}
            readOnly={readOnly}
            onChange={(e) => handleChange(e.target.value)}
            className="field w-28"
          />
          <span className="text-ink-soft">{unit}</span>
        </div>
      )}
    </FormField>
  )
}

/** 預約窗口的白話說明（台北曆日） */
function describeWindow({ startOffsetDays, days }: BookingWindow): string {
  const start = startOffsetDays === 0 ? '今天' : startOffsetDays === 1 ? '明天' : `${startOffsetDays} 天後`
  return `目前設定：官網可預約從${start}起的 ${days} 天內（台北時間）。`
}

/** 網站資訊與 SEO：聯絡方式、地址、交通、開放時間、預設 SEO／OG、頂端列配色、隱私告知與預約窗口 */
export default function SiteSettingsForm({ value, onChange, errors, readOnly }: KindFormProps<SiteSettingsPayload>) {
  const payload = value.payload
  const set = <K extends keyof SiteSettingsPayload>(key: K, next: SiteSettingsPayload[K]) => onChange({ ...value, payload: { ...payload, [key]: next } })
  const setAddress = (patch: Partial<SiteAddress>) => onChange({ ...value, payload: withAddressPatch(payload, patch) })
  const setWindow = (patch: Partial<BookingWindow>) => set('bookingWindow', { ...payload.bookingWindow, ...patch })

  const phoneTelHint = payload.phoneTel && !PHONE_TEL_PATTERN.test(payload.phoneTel) ? '只能包含數字，可用 + 開頭，共 6–15 位數，不要加空白或連字號' : undefined
  const lineUrlHint = payload.lineUrl && !isHttpsUrl(payload.lineUrl) ? '請輸入 https:// 開頭的完整網址' : undefined
  const { line1, line2, floor } = payload.address
  const fullAddress = `${line1}${line2}${floor}`

  return (
    <div className="flex flex-col gap-10">
      <FormSection title="聯絡方式" description="Header、Footer、聯絡頁與結構化資訊都從這裡取用，發布後一起更新。">
        <div className="grid gap-6 md:grid-cols-2">
          <TextField
            label="顯示電話"
            required
            type="tel"
            inputMode="tel"
            value={payload.phoneDisplay}
            onChange={(phoneDisplay) => set('phoneDisplay', phoneDisplay)}
            max={MAX.phoneDisplay}
            description="官網上看到的電話寫法，可含連字號。"
            placeholder="例如 02-1234-5678"
            error={fieldError(errors, 'phoneDisplay')}
            readOnly={readOnly}
          />
          <TextField
            label="撥號電話"
            required
            type="tel"
            inputMode="tel"
            value={payload.phoneTel}
            onChange={(phoneTel) => set('phoneTel', phoneTel.trim())}
            max={PHONE_TEL_MAX}
            description={
              <>
                點擊撥號用的號碼：只能有數字，可用 + 開頭（例如 +886 加上去掉開頭 0 的號碼）。
                {payload.phoneTel && !phoneTelHint && <span className="block">撥號連結：tel:{payload.phoneTel}</span>}
              </>
            }
            placeholder="例如 +886212345678"
            error={fieldError(errors, 'phoneTel') ?? phoneTelHint}
            readOnly={readOnly}
          />
        </div>
        <TextField
          label="官方 LINE 網址"
          required
          type="url"
          inputMode="url"
          value={payload.lineUrl}
          onChange={(lineUrl) => set('lineUrl', lineUrl.trim())}
          max={MAX.lineUrl}
          description="https:// 開頭；官網的 LINE 按鈕都使用這個網址。"
          placeholder="https://"
          error={fieldError(errors, 'lineUrl') ?? lineUrlHint}
          readOnly={readOnly}
        />
        <SocialAccountsField
          platform="instagram"
          accounts={payload.instagramAccounts}
          onChange={(instagramAccounts) => set('instagramAccounts', instagramAccounts)}
          maxAccounts={MAX.instagramAccounts}
          maxLabelLength={MAX.instagramLabel}
          maxUrlLength={MAX.instagramUrl}
          errors={errors}
          readOnly={readOnly}
        />
        <SocialAccountsField
          platform="facebook"
          accounts={payload.facebookAccounts}
          onChange={(facebookAccounts) => set('facebookAccounts', facebookAccounts)}
          maxAccounts={MAX.facebookAccounts}
          maxLabelLength={MAX.facebookLabel}
          maxUrlLength={MAX.facebookUrl}
          errors={errors}
          readOnly={readOnly}
        />
      </FormSection>

      <FormSection title="地址與交通" description="完整地址與地圖連結由下列欄位組合；不保存地圖嵌入程式碼。">
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,0.6fr)]">
          <TextField
            label="地址（縣市區）"
            required
            value={line1}
            onChange={(next) => setAddress({ line1: next })}
            max={MAX.addressLine1}
            placeholder="例如 臺北市○○區"
            error={fieldError(errors, 'address.line1')}
            readOnly={readOnly}
          />
          <TextField
            label="地址（路街門牌）"
            required
            value={line2}
            onChange={(next) => setAddress({ line2: next })}
            max={MAX.addressLine2}
            placeholder="例如 ○○路○段○號"
            error={fieldError(errors, 'address.line2')}
            readOnly={readOnly}
          />
          <TextField
            label="樓層"
            value={floor}
            onChange={(next) => setAddress({ floor: next })}
            max={MAX.floor}
            description="沒有可留空。"
            placeholder="例如 2樓"
            error={fieldError(errors, 'address.floor')}
            readOnly={readOnly}
          />
        </div>
        <p className="text-[0.9375rem] text-ink-soft">
          完整地址：<span className="font-medium">{fullAddress || '（未填）'}</span>
        </p>
        <TextField
          label="地圖查詢文字"
          value={payload.mapQuery}
          onChange={(mapQuery) => set('mapQuery', mapQuery)}
          max={MAX.mapQuery}
          description={
            <>
              地圖與導航連結用這段文字搜尋；未填時使用完整地址。與地址相同時，修改地址會一起更新。
              {mapQueryMismatch(payload) && (
                <span className="mt-1 block text-[#8a5a10]">
                  這段文字沒有包含目前的路街門牌「{line2.trim()}」，地圖可能仍指向舊地址；請確認或清空改用完整地址。
                </span>
              )}
            </>
          }
          error={fieldError(errors, 'mapQuery')}
          readOnly={readOnly}
        />
        <TextField
          label="捷運交通"
          rows={2}
          value={payload.mrt}
          onChange={(mrt) => set('mrt', mrt)}
          max={MAX.mrt}
          description="例如「捷運○○線○○站○號出口，步行約○分鐘」。未填時官網不顯示這一項。"
          error={fieldError(errors, 'mrt')}
          readOnly={readOnly}
        />
        <TextField
          label="停車"
          rows={2}
          value={payload.parking}
          onChange={(parking) => set('parking', parking)}
          max={MAX.parking}
          description="例如「○○街○號收費停車場」；寫到門牌號碼時，聯絡交通頁會附上導航連結。未填時官網不顯示這一項。"
          error={fieldError(errors, 'parking')}
          readOnly={readOnly}
        />
        <TextField
          label="開放時間"
          rows={2}
          value={payload.openingHours}
          onChange={(openingHours) => set('openingHours', openingHours)}
          max={MAX.openingHours}
          description="以文字說明，例如是否需要先預約。未填表示尚未確認，官網顯示洽詢提示。"
          error={fieldError(errors, 'openingHours')}
          readOnly={readOnly}
        />
      </FormSection>

      <FormSection title="搜尋與分享預設值" description="各頁沒有另外填 SEO 時使用；各頁仍可在自己的編輯頁覆寫。">
        <TextField
          label="網站標題"
          required
          value={payload.seo.siteTitle}
          onChange={(siteTitle) => set('seo', { ...payload.seo, siteTitle })}
          max={MAX.siteTitle}
          description="首頁標題，也接在各頁標題後面。"
          error={fieldError(errors, 'seo.siteTitle')}
          readOnly={readOnly}
        />
        <TextField
          label="預設描述"
          required
          rows={3}
          value={payload.seo.description}
          onChange={(description) => set('seo', { ...payload.seo, description })}
          max={CONTENT_LIMITS.seoDescription}
          description="搜尋結果與分享時的說明。"
          error={fieldError(errors, 'seo.description')}
          readOnly={readOnly}
        />
        <ContentMediaPicker
          label="預設分享圖（OG）"
          value={payload.seo.ogImage}
          onChange={(ogImage) => set('seo', { ...payload.seo, ogImage })}
          error={fieldError(errors, 'seo.ogImage')}
          description="分享到 LINE、Facebook 時，頁面沒有自己的分享圖就使用這張。"
          aspect="hero"
          previews={USAGE_PREVIEWS.og}
          readOnly={readOnly}
        />
      </FormSection>

      <FormSection
        title="外觀"
        description="官網最上方那一列（含手機版選單）的底色。字、按鈕和印章的顏色會依底色自動搭配，確保看得清楚。發布後生效，可先預覽。"
      >
        <HeaderThemeField value={payload.headerTheme} onChange={(headerTheme) => set('headerTheme', headerTheme)} errors={errors} readOnly={readOnly} />
      </FormSection>

      <FormSection title="服務項目頁橫幅" description="官網「服務項目」頁最上方的照片與文字，上面固定有「服務項目」標題和「立即預約」按鈕。沒有選照片時不顯示橫幅。">
        <ContentMediaPicker
          label="橫幅照片"
          value={payload.servicesBanner.image}
          onChange={(image) => set('servicesBanner', { ...payload.servicesBanner, image })}
          error={fieldError(errors, 'servicesBanner.image')}
          description="電腦版文字在左邊，選主體在中間或偏右的橫式照片比較合適。"
          aspect="cover"
          previews={USAGE_PREVIEWS.servicesBanner}
          readOnly={readOnly}
        />
        <TextField
          label="說明文字"
          rows={3}
          value={payload.servicesBanner.text}
          onChange={(text) => set('servicesBanner', { ...payload.servicesBanner, text })}
          max={MAX.servicesBannerText}
          description="標題下方的一兩句話。沒填時顯示預設說明。"
          error={fieldError(errors, 'servicesBanner.text')}
          readOnly={readOnly}
        />
      </FormSection>

      <FormSection title="預約">
        <TextField
          label="預約告知"
          rows={4}
          value={payload.bookingNotice}
          onChange={(bookingNotice) => set('bookingNotice', bookingNotice)}
          max={MAX.bookingNotice}
          description="預約表單顯示的告知文字。"
          error={fieldError(errors, 'bookingNotice')}
          readOnly={readOnly}
        />
        <fieldset className="flex min-w-0 flex-col gap-4">
          <legend className="font-medium">預約窗口</legend>
          <p className="-mt-2 text-[0.9375rem] text-ink-muted">以台北時間的日期計算。發布後套用到新的預約申請，不會取消已成立的預約。</p>
          <div className="grid gap-6 sm:grid-cols-2">
            <WholeNumberField
              label="開始天數"
              value={payload.bookingWindow.startOffsetDays}
              onChange={(startOffsetDays) => setWindow({ startOffsetDays })}
              min={WINDOW.startOffsetMin}
              max={WINDOW.startOffsetMax}
              unit="天後"
              description={`從今天起第幾天開始可預約；0 表示當天，預設 1。範圍 ${WINDOW.startOffsetMin}–${WINDOW.startOffsetMax}。`}
              error={fieldError(errors, 'bookingWindow.startOffsetDays')}
              readOnly={readOnly}
            />
            <WholeNumberField
              label="可預約天數"
              value={payload.bookingWindow.days}
              onChange={(days) => setWindow({ days })}
              min={WINDOW.daysMin}
              max={WINDOW.daysMax}
              unit="天"
              description={`開始後可預約的天數，預設 30。範圍 ${WINDOW.daysMin}–${WINDOW.daysMax}。`}
              error={fieldError(errors, 'bookingWindow.days')}
              readOnly={readOnly}
            />
          </div>
          <p className="text-[0.9375rem] text-ink-soft">{describeWindow(payload.bookingWindow)}</p>
        </fieldset>
      </FormSection>

      <FormSection
        title="隱私告知"
        description="留空時，官網顯示內建的隱私權告知全文。在這裡填寫並發布後，會整篇改用您填寫的內容。"
      >
        <RichTextField
          label="隱私告知"
          value={payload.privacyNotice ?? emptyRichTextDoc()}
          onChange={(privacyNotice) => set('privacyNotice', privacyNotice)}
          error={fieldError(errors, 'privacyNotice')}
          readOnly={readOnly}
          description="官網隱私權頁面顯示的告知內容。"
        />
      </FormSection>
    </div>
  )
}
