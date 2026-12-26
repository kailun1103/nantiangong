import { ApiProperty } from '@nestjs/swagger'
import {
  DEITY_CATEGORIES,
  HOME_SECTION_TYPES,
  SERVICE_OFFERINGS_PLACEMENTS,
  type DeityCategory,
  type HomeSectionType,
  type ServiceOfferingsPlacement,
} from './payloads.dto'
import { RichTextDocDto } from './common.dto'
import { CONTENT_LIMITS, HEADER_THEME_PRESETS, type HeaderThemePreset } from '../content-limits'

/*
 * 公開 API 的 DTO：只含已發布版本的公開欄位。未確認（空白）的文字欄位為 null，官網顯示洽詢提示。
 * 預覽端點回傳同樣形狀（由草稿或指定版本組成）。
 */

export class PublicImageSourceDto {
  @ApiProperty({ description: '/media/{mediaId}/{variant}' })
  url!: string

  @ApiProperty({ type: 'integer' })
  width!: number
}

export class PublicImageDto {
  @ApiProperty({ format: 'uuid' })
  mediaId!: string

  @ApiProperty()
  alt!: string

  @ApiProperty({ minimum: 0, maximum: 1 })
  focalX!: number

  @ApiProperty({ minimum: 0, maximum: 1 })
  focalY!: number

  @ApiProperty({ minimum: CONTENT_LIMITS.imageZoom.min, maximum: CONTENT_LIMITS.imageZoom.max, description: '放大倍率：1 為填滿版面框；大於 1 時以焦點為中心放大（transform-origin 同 object-position）' })
  zoom!: number

  @ApiProperty({ type: 'integer', description: '原圖寬度' })
  width!: number

  @ApiProperty({ type: 'integer', description: '原圖高度' })
  height!: number

  @ApiProperty({ description: '預設顯示的衍生圖網址' })
  src!: string

  @ApiProperty({
    type: () => [PublicImageSourceDto],
    description: '整張圖，依寬度由小到大；只列實際存在的衍生圖（w400／w960／w1600／w2400；首頁主視覺另含高解析整張圖 hero-full-{寬}）',
  })
  srcSet!: PublicImageSourceDto[]

  @ApiProperty({
    type: () => [PublicImageSourceDto],
    required: false,
    description:
      '只有首頁主視覺：從原檔依 focalY 裁成 4:3 橫幅的高解析版（hero-{焦點}-{寬}），依寬度由小到大。' +
      '以同一個 focalY 當 object-position 時，版面框寬高比 ≥ 4:3 的可見範圍與用 srcSet 相同；版面框比 4:3 窄時不可使用。還沒產生時不提供',
  })
  wideSrcSet?: PublicImageSourceDto[]

  @ApiProperty({
    type: () => [PublicImageSourceDto],
    required: false,
    description: '只有首頁主視覺：與 wideSrcSet 相同裁切的 AVIF 橫幅，依寬度由小到大；瀏覽器不支援 AVIF 時改用 wideSrcSet。沒有時不提供',
  })
  wideAvifSrcSet?: PublicImageSourceDto[]

  @ApiProperty({ required: false, description: '只有首頁主視覺：整張圖的極小模糊預覽（data:image/webp;base64），照片下載完之前墊在底下。沒有時不提供' })
  placeholder?: string
}

export class PublicSeoDto {
  @ApiProperty({ type: 'string', nullable: true, description: '未填時由頁面標題衍生' })
  title!: string | null

  @ApiProperty({ type: 'string', nullable: true, description: '未填時由摘要衍生' })
  description!: string | null

  @ApiProperty({ type: () => PublicImageDto, nullable: true })
  ogImage!: PublicImageDto | null
}

export class PublicActionLinkDto {
  @ApiProperty()
  label!: string

  @ApiProperty({ description: '站內路徑、tel: 或 https（後端已驗證）' })
  href!: string
}

export class PublicInstagramAccountDto {
  @ApiProperty({ description: '帳號說明，例如「南天宮」；未填時為空字串' })
  label!: string

  @ApiProperty({ description: 'Instagram 帳號 https 網址' })
  url!: string
}

export class PublicFacebookAccountDto {
  @ApiProperty({ description: '帳號說明，例如「南天宮」；未填時為空字串' })
  label!: string

  @ApiProperty({ description: 'Facebook 粉絲專頁或個人檔案 https 網址' })
  url!: string
}

export class PublicSiteInfoDto {
  @ApiProperty({ description: '完整宮名' })
  templeName!: string

  @ApiProperty()
  shortName!: string

  @ApiProperty({ description: '沒有時為空字串' })
  subName!: string

  @ApiProperty()
  phoneDisplay!: string

  @ApiProperty({ description: '由撥號電話計算的 tel: 連結；未設定時為空字串' })
  phoneHref!: string

  @ApiProperty({ description: '官方 LINE https 網址；未設定時為空字串' })
  lineUrl!: string

  @ApiProperty({ type: () => [PublicInstagramAccountDto], description: 'Instagram 帳號，依顯示順序；未設定時為空陣列' })
  instagramAccounts!: PublicInstagramAccountDto[]

  @ApiProperty({ type: () => [PublicFacebookAccountDto], description: 'Facebook 帳號，依顯示順序；未設定時為空陣列' })
  facebookAccounts!: PublicFacebookAccountDto[]

  @ApiProperty({ description: '完整地址（第一行＋第二行＋樓層）' })
  address!: string

  @ApiProperty()
  addressLine1!: string

  @ApiProperty()
  addressLine2!: string

  @ApiProperty({ type: 'string', nullable: true })
  floor!: string | null

  @ApiProperty()
  mapQuery!: string

  @ApiProperty({ description: '嵌入地圖網址（由地圖查詢文字計算）' })
  mapsEmbedUrl!: string

  @ApiProperty({ description: 'Google 地圖路線網址' })
  mapsDirectionsUrl!: string

  @ApiProperty({ type: 'string', nullable: true })
  mrt!: string | null

  @ApiProperty({ type: 'string', nullable: true })
  parking!: string | null

  @ApiProperty({ type: 'string', nullable: true })
  openingHours!: string | null
}

export class PublicDeityDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty()
  slug!: string

  @ApiProperty()
  name!: string

  @ApiProperty({ enum: DEITY_CATEGORIES, enumName: 'DeityCategory' })
  category!: DeityCategory

  @ApiProperty({ type: () => RichTextDocDto, nullable: true, description: '經確認並發布的介紹' })
  description!: RichTextDocDto | null

  @ApiProperty({ type: () => PublicImageDto, nullable: true })
  image!: PublicImageDto | null

  @ApiProperty({ type: 'integer', nullable: true })
  statueCount!: number | null

  @ApiProperty({ type: 'string', nullable: true })
  ancestralTemple!: string | null

  @ApiProperty({ type: 'integer' })
  sortOrder!: number
}

export class PublicDeitiesDto {
  @ApiProperty({ type: () => [PublicDeityDto], description: '主祀' })
  main!: PublicDeityDto[]

  @ApiProperty({ type: () => [PublicDeityDto], description: '陪祀' })
  companions!: PublicDeityDto[]

  @ApiProperty({ type: () => [PublicDeityDto], description: '護法' })
  guardians!: PublicDeityDto[]
}

export class PublicPriestDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty()
  slug!: string

  @ApiProperty()
  name!: string

  @ApiProperty({ type: 'string', nullable: true })
  daoName!: string | null

  @ApiProperty({ type: 'string', nullable: true })
  lineage!: string | null

  @ApiProperty({ type: () => RichTextDocDto, nullable: true })
  bio!: RichTextDocDto | null

  @ApiProperty({ type: () => PublicImageDto, nullable: true })
  image!: PublicImageDto | null

  @ApiProperty({ type: 'integer' })
  sortOrder!: number
}

export class PublicServiceBookingDto {
  @ApiProperty({ format: 'uuid', description: 'booking_services.id（預約 API 的 serviceId）' })
  serviceId!: string

  @ApiProperty({ description: '是否開放預約（booking_enabled）；實際可申請還需有接受此服務的時段' })
  enabled!: boolean

  @ApiProperty({ description: '只在特定日期（天赦日等）辦理' })
  specialDateOnly!: boolean

  @ApiProperty({ description: '可從一個時段起連續預約多個時段（POST /appointments 的 slotCount 可大於 1）' })
  allowMultiSlot!: boolean
}

export class PublicServiceSummaryDto {
  @ApiProperty({ format: 'uuid', description: '內容 id' })
  id!: string

  @ApiProperty()
  slug!: string

  @ApiProperty()
  name!: string

  @ApiProperty({ description: '代表字' })
  mark!: string

  @ApiProperty()
  tagline!: string

  @ApiProperty({ type: () => PublicImageDto, nullable: true })
  image!: PublicImageDto | null

  @ApiProperty({ type: 'integer' })
  sortOrder!: number

  @ApiProperty({ type: () => PublicServiceBookingDto })
  booking!: PublicServiceBookingDto
}

export class PublicServiceScheduleGroupDto {
  @ApiProperty()
  name!: string

  @ApiProperty({ type: 'string', nullable: true, description: '對象，例如「主旺男」' })
  audience!: string | null

  @ApiProperty({ type: 'string', nullable: true, description: '祈求項目，例如「補文昌工作運」' })
  summary!: string | null

  @ApiProperty({ type: 'string', nullable: true, description: '節日說明，可含換行' })
  description!: string | null

  @ApiProperty({ type: [String], format: 'date', description: '辦理日期（台北曆日 YYYY-MM-DD），由早到晚' })
  dates!: string[]
}

export class PublicServiceScheduleDto {
  @ApiProperty({ type: 'string', nullable: true })
  title!: string | null

  @ApiProperty({ type: 'string', nullable: true, description: '可含換行' })
  note!: string | null

  @ApiProperty({ type: () => [PublicServiceScheduleGroupDto] })
  groups!: PublicServiceScheduleGroupDto[]

  @ApiProperty({ type: 'string', nullable: true, description: '全年報名說明，可含換行；null 時不顯示' })
  annualSignup!: string | null
}

export class PublicServiceOfferingDto {
  @ApiProperty()
  name!: string

  @ApiProperty({ type: 'string', nullable: true, description: '項目說明，可含換行' })
  description!: string | null

  @ApiProperty({ type: 'string', nullable: true, description: '辦理日期（文字）' })
  when!: string | null

  @ApiProperty({ type: 'string', nullable: true })
  fee!: string | null

  @ApiProperty({ type: () => PublicImageDto, nullable: true })
  image!: PublicImageDto | null
}

export class PublicServiceOfferingsDto {
  @ApiProperty({ type: 'string', nullable: true })
  title!: string | null

  @ApiProperty({
    enum: SERVICE_OFFERINGS_PLACEMENTS,
    enumName: 'ServiceOfferingsPlacement',
    description: '在服務頁的位置：TOP 在服務資訊之前、BOTTOM 在服務資訊之後',
  })
  placement!: ServiceOfferingsPlacement

  @ApiProperty({ type: () => [PublicServiceOfferingDto], description: '一格一項；沒有名稱的格子不會出現在這裡' })
  items!: PublicServiceOfferingDto[]
}

export class PublicServiceDetailDto extends PublicServiceSummaryDto {
  @ApiProperty({ type: () => RichTextDocDto, nullable: true })
  intro!: RichTextDocDto | null

  @ApiProperty({ type: () => PublicServiceScheduleDto, nullable: true, description: '節日與日期表；沒有內容時為 null' })
  schedule!: PublicServiceScheduleDto | null

  @ApiProperty({ type: () => PublicServiceOfferingsDto, nullable: true, description: '一格一項的辦理項目；沒有內容時為 null' })
  offerings!: PublicServiceOfferingsDto | null

  @ApiProperty({ type: [String] })
  suitableFor!: string[]

  @ApiProperty({ type: [String] })
  preparation!: string[]

  @ApiProperty({ type: 'string', nullable: true })
  duration!: string | null

  @ApiProperty({ type: 'string', nullable: true })
  fee!: string | null

  @ApiProperty({ type: () => PublicSeoDto })
  seo!: PublicSeoDto
}

export class PublicEventSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty()
  slug!: string

  @ApiProperty()
  title!: string

  @ApiProperty({ format: 'date', description: '台北曆日 YYYY-MM-DD' })
  date!: string

  @ApiProperty({ type: 'string', nullable: true, description: 'HH:mm；null 為整日' })
  startTime!: string | null

  @ApiProperty({ type: 'string', nullable: true })
  endTime!: string | null

  @ApiProperty()
  location!: string

  @ApiProperty()
  summary!: string

  @ApiProperty({ type: () => PublicImageDto, nullable: true })
  cover!: PublicImageDto | null

  @ApiProperty({ description: '依台北現在時間判斷：結束前（未填結束時間則當天結束前）為即將舉行' })
  upcoming!: boolean

  @ApiProperty({ description: '示範內容，官網須標示「示範」' })
  isDemo!: boolean
}

export class PublicEventDetailDto extends PublicEventSummaryDto {
  @ApiProperty({ type: () => RichTextDocDto, nullable: true })
  description!: RichTextDocDto | null

  @ApiProperty({ type: 'string', nullable: true })
  registration!: string | null

  @ApiProperty({ type: () => PublicActionLinkDto, nullable: true })
  registrationLink!: PublicActionLinkDto | null

  @ApiProperty({ type: () => PublicSeoDto })
  seo!: PublicSeoDto
}

export class PublicEventListDto {
  @ApiProperty({ type: () => [PublicEventSummaryDto], description: '即將舉行：開始時間近的在前' })
  upcoming!: PublicEventSummaryDto[]

  @ApiProperty({ type: () => [PublicEventSummaryDto], description: '已結束：最近的在前' })
  past!: PublicEventSummaryDto[]
}

export class PublicHomeDto {
  @ApiProperty({ type: () => PublicImageDto, nullable: true })
  heroImage!: PublicImageDto | null

  @ApiProperty({ type: 'string', nullable: true, description: '可含換行' })
  tagline!: string | null

  @ApiProperty({ type: 'string', nullable: true })
  lead!: string | null

  @ApiProperty({ type: () => RichTextDocDto, nullable: true })
  intro!: RichTextDocDto | null

  @ApiProperty({ type: () => PublicActionLinkDto, nullable: true })
  primaryCta!: PublicActionLinkDto | null

  @ApiProperty({ type: () => PublicImageDto, nullable: true })
  interiorImage!: PublicImageDto | null

  @ApiProperty({ enum: HOME_SECTION_TYPES, enumName: 'HomeSectionType', isArray: true, description: '顯示中的區塊，依設定順序' })
  sections!: HomeSectionType[]

  @ApiProperty({ type: () => [PublicServiceSummaryDto], description: '精選服務（只含已發布）；未設定精選時為全部已發布服務' })
  featuredServices!: PublicServiceSummaryDto[]

  @ApiProperty({ type: () => [PublicPriestDto], description: '精選道長（只含已發布）' })
  featuredPriests!: PublicPriestDto[]

  @ApiProperty({ type: () => PublicSeoDto })
  seo!: PublicSeoDto
}

export class PublicTempleDto {
  @ApiProperty()
  name!: string

  @ApiProperty()
  shortName!: string

  @ApiProperty()
  subName!: string

  @ApiProperty({ type: 'string', nullable: true })
  lineage!: string | null

  @ApiProperty({ type: [String] })
  principles!: string[]

  @ApiProperty({ type: () => RichTextDocDto, nullable: true })
  history!: RichTextDocDto | null

  @ApiProperty({ type: () => PublicImageDto, nullable: true })
  image!: PublicImageDto | null

  @ApiProperty({ type: () => PublicDeityDto, nullable: true, description: '主祀（祖廟、奉祀數量取自此神明的公開資料）' })
  mainDeity!: PublicDeityDto | null

  @ApiProperty({ type: () => PublicSeoDto })
  seo!: PublicSeoDto
}

export class PublicSeoDefaultsDto {
  @ApiProperty()
  siteTitle!: string

  @ApiProperty()
  description!: string

  @ApiProperty({ type: () => PublicImageDto, nullable: true })
  ogImage!: PublicImageDto | null
}

export class PublicBookingWindowDto {
  @ApiProperty({ type: 'integer' })
  startOffsetDays!: number

  @ApiProperty({ type: 'integer' })
  days!: number
}

export class PublicHeaderThemeDto {
  @ApiProperty({ enum: HEADER_THEME_PRESETS, enumName: 'HeaderThemePreset' })
  preset!: HeaderThemePreset

  @ApiProperty({ type: 'string', nullable: true, description: '自訂底色（#RRGGBB 小寫）；只有 preset 為 CUSTOM 時有值' })
  customColor!: string | null
}

export class PublicServicesBannerDto {
  @ApiProperty({ type: () => PublicImageDto, nullable: true, description: '沒有照片時不顯示橫幅，維持一般標題' })
  image!: PublicImageDto | null

  @ApiProperty({ type: 'string', nullable: true, description: '可含換行；null 時官網顯示預設說明' })
  text!: string | null
}

export class PublicSiteDto {
  @ApiProperty({ type: () => PublicSiteInfoDto })
  info!: PublicSiteInfoDto

  @ApiProperty({ type: () => PublicTempleDto })
  temple!: PublicTempleDto

  @ApiProperty({ type: () => PublicHomeDto })
  home!: PublicHomeDto

  @ApiProperty({ type: () => PublicSeoDefaultsDto })
  seo!: PublicSeoDefaultsDto

  @ApiProperty({ type: () => RichTextDocDto, nullable: true, description: '隱私告知；未設定時為 null，官網顯示內建全文' })
  privacyNotice!: RichTextDocDto | null

  @ApiProperty({ type: 'string', nullable: true })
  bookingNotice!: string | null

  @ApiProperty({ type: () => PublicBookingWindowDto })
  bookingWindow!: PublicBookingWindowDto

  @ApiProperty({ type: () => PublicHeaderThemeDto, description: '頂端列配色；字與按鈕顏色由官網依底色搭配' })
  headerTheme!: PublicHeaderThemeDto

  @ApiProperty({ type: () => PublicServicesBannerDto, description: '服務項目頁最上方的橫幅' })
  servicesBanner!: PublicServicesBannerDto
}
