import { applyDecorators } from '@nestjs/common'
import { ApiProperty, getSchemaPath } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  ValidateIf,
} from 'class-validator'
import type { ContentKind } from '../../../generated/prisma/enums'
import { CONTENT_LIMITS, HEADER_THEME_PRESETS, HEX_COLOR_PATTERN, PHONE_TEL_PATTERN, TIME_PATTERN, type HeaderThemePreset } from '../content-limits'
import { IsHttpsUrlValue, IsCalendarDate } from './payload-decorators'
import {
  ActionLinkDto,
  ImageRefDto,
  IsRichTextDoc,
  NullableNested,
  RichTextDocDto,
  SeoDto,
} from './common.dto'

/*
 * 七種內容的型別化 payload。每個 payload 都帶 kind（discriminator）。
 * 草稿可不完整（文字可為空字串、圖片可為 null）；發布前另外檢查必填（content-publish-check.ts）。
 * 型別、長度、日期與連結格式在草稿階段就驗證。
 */

const MAX = CONTENT_LIMITS

function KindLiteral(kind: ContentKind): PropertyDecorator {
  return applyDecorators(
    ApiProperty({ enum: [kind], description: '內容種類（discriminator）' }),
    IsIn([kind], { message: `kind 必須是 ${kind}` }),
  )
}

function Text(max: number, label: string, description?: string): PropertyDecorator {
  return applyDecorators(
    ApiProperty({ maxLength: max, ...(description === undefined ? {} : { description }) }),
    IsString({ message: `${label}必須是文字` }),
    MaxLength(max, { message: `${label}不可超過 ${max} 字` }),
  )
}

function TextList(maxItems: number, maxLength: number, label: string): PropertyDecorator {
  return applyDecorators(
    ApiProperty({ type: [String], maxItems, description: `每項最多 ${maxLength} 字` }),
    IsArray({ message: `${label}格式不正確` }),
    ArrayMaxSize(maxItems, { message: `${label}最多 ${maxItems} 項` }),
    IsString({ each: true, message: `${label}的每一項必須是文字` }),
    MaxLength(maxLength, { each: true, message: `${label}的每一項不可超過 ${maxLength} 字` }),
  )
}

function NullableImage(description: string): PropertyDecorator {
  return applyDecorators(
    ApiProperty({ type: () => ImageRefDto, nullable: true, description }),
    NullableNested(),
    IsObject({ message: '圖片格式不正確' }),
    ValidateNested(),
    Type(() => ImageRefDto),
  )
}

function RichText(description: string): PropertyDecorator {
  return applyDecorators(ApiProperty({ type: () => RichTextDocDto, nullable: true, description }), IsRichTextDoc())
}

function Seo(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({ type: () => SeoDto }),
    IsObject({ message: 'SEO 設定格式不正確' }),
    ValidateNested(),
    Type(() => SeoDto),
  )
}

function SortOrder(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({ type: 'integer', minimum: 0, maximum: MAX.sortOrderMax, description: '公開順序，小的在前；經「發布排序」生效' }),
    IsInt({ message: '順序必須是整數' }),
    Min(0, { message: '順序不可小於 0' }),
    Max(MAX.sortOrderMax, { message: `順序不可大於 ${MAX.sortOrderMax}` }),
  )
}

// ---------- HOME ----------

export const HOME_SECTION_TYPES = ['hero', 'intro', 'services', 'events', 'priest', 'contact'] as const
export type HomeSectionType = (typeof HOME_SECTION_TYPES)[number]

export class HomeSectionDto {
  @ApiProperty({ enum: HOME_SECTION_TYPES, enumName: 'HomeSectionType' })
  @IsIn(HOME_SECTION_TYPES, { message: '不支援的首頁區塊' })
  type!: HomeSectionType

  @ApiProperty()
  @IsBoolean({ message: '顯示設定必須是 true 或 false' })
  visible!: boolean
}

export class HomePayloadDto {
  @KindLiteral('HOME')
  kind!: 'HOME'

  @NullableImage('主視覺照片')
  heroImage!: ImageRefDto | null

  @Text(MAX.home.tagline, '主標語', '可含換行')
  tagline!: string

  @Text(MAX.home.lead, '簡短說明', '主視覺下方的說明')
  lead!: string

  @RichText('本宮簡介')
  intro!: RichTextDocDto | null

  @ApiProperty({ type: () => ActionLinkDto, nullable: true, description: '主要行動按鈕；null 時官網顯示 LINE 諮詢' })
  @NullableNested()
  @IsObject({ message: '行動按鈕格式不正確' })
  @ValidateNested()
  @Type(() => ActionLinkDto)
  primaryCta!: ActionLinkDto | null

  @NullableImage('宮內照片')
  interiorImage!: ImageRefDto | null

  @ApiProperty({ type: () => [HomeSectionDto], description: '六個固定區塊各出現一次，依陣列順序顯示' })
  @IsArray({ message: '區塊設定格式不正確' })
  @ArrayMaxSize(HOME_SECTION_TYPES.length, { message: '區塊數量不正確' })
  @ValidateNested({ each: true })
  @Type(() => HomeSectionDto)
  sections!: HomeSectionDto[]

  @ApiProperty({ type: [String], format: 'uuid', maxItems: MAX.home.featuredServices, description: '精選服務（SERVICE id）；空陣列時官網顯示全部已發布服務' })
  @IsArray({ message: '精選服務格式不正確' })
  @ArrayMaxSize(MAX.home.featuredServices, { message: `精選服務最多 ${MAX.home.featuredServices} 項` })
  @ArrayUnique({ message: '精選服務不可重複' })
  @IsUUID('all', { each: true, message: '精選服務必須選擇既有服務' })
  featuredServiceIds!: string[]

  @ApiProperty({ type: [String], format: 'uuid', maxItems: MAX.home.featuredPriests, description: '精選道長（PRIEST id）' })
  @IsArray({ message: '精選道長格式不正確' })
  @ArrayMaxSize(MAX.home.featuredPriests, { message: `精選道長最多 ${MAX.home.featuredPriests} 位` })
  @ArrayUnique({ message: '精選道長不可重複' })
  @IsUUID('all', { each: true, message: '精選道長必須選擇既有道長' })
  featuredPriestIds!: string[]

  @Seo()
  seo!: SeoDto
}

// ---------- TEMPLE ----------

export class TemplePayloadDto {
  @KindLiteral('TEMPLE')
  kind!: 'TEMPLE'

  @Text(MAX.temple.name, '宮名', '完整宮名，例如「南天宮道士壇・禾光道室」')
  name!: string

  @Text(MAX.temple.shortName, '簡稱', '例如「南天宮」')
  shortName!: string

  @Text(MAX.temple.subName, '附名', '例如「道士壇・禾光道室」')
  subName!: string

  @Text(MAX.temple.lineage, '宗派')
  lineage!: string

  @TextList(MAX.temple.principles, MAX.temple.principle, '宗旨')
  principles!: string[]

  @RichText('沿革')
  history!: RichTextDocDto | null

  @NullableImage('宮內照片')
  image!: ImageRefDto | null

  @ApiProperty({ type: 'string', format: 'uuid', nullable: true, description: '主祀神明（分類 MAIN 的 DEITY id）；祖廟與奉祀數量由該神明取用' })
  @ValidateIf((_object: object, value: unknown) => value !== null)
  @IsUUID('all', { message: '主祀必須選擇既有的神明' })
  mainDeityId!: string | null

  @Seo()
  seo!: SeoDto
}

// ---------- SITE_SETTINGS ----------

export class SiteAddressDto {
  @Text(MAX.site.addressLine1, '地址第一行', '縣市區，例如「台北市文山區」')
  line1!: string

  @Text(MAX.site.addressLine2, '地址第二行', '路街門牌，例如「景福街162號」')
  line2!: string

  @Text(MAX.site.floor, '樓層', '例如「2樓」；沒有時為空字串')
  floor!: string
}

export class SiteInstagramAccountDto {
  @Text(MAX.site.instagramLabel, 'Instagram 帳號說明', '官網顯示在帳號旁的簡短說明，例如「南天宮」；可為空字串')
  label!: string

  @ApiProperty({ maxLength: MAX.site.instagramUrl, description: 'Instagram 帳號網址（https）；草稿可為空字串，發布時必填' })
  @IsString({ message: 'Instagram 網址必須是文字' })
  @MaxLength(MAX.site.instagramUrl, { message: `Instagram 網址不可超過 ${MAX.site.instagramUrl} 字` })
  @ValidateIf((_object: object, value: unknown) => value !== '')
  @IsHttpsUrlValue({ message: 'Instagram 網址必須是 https 開頭的網址' })
  url!: string
}

export class SiteFacebookAccountDto {
  @Text(MAX.site.facebookLabel, 'Facebook 帳號說明', '官網顯示在帳號旁的簡短說明，例如「南天宮」；可為空字串')
  label!: string

  @ApiProperty({ maxLength: MAX.site.facebookUrl, description: 'Facebook 粉絲專頁或個人檔案網址（https）；草稿可為空字串，發布時必填' })
  @IsString({ message: 'Facebook 網址必須是文字' })
  @MaxLength(MAX.site.facebookUrl, { message: `Facebook 網址不可超過 ${MAX.site.facebookUrl} 字` })
  @ValidateIf((_object: object, value: unknown) => value !== '')
  @IsHttpsUrlValue({ message: 'Facebook 網址必須是 https 開頭的網址' })
  url!: string
}

export class SiteSeoDefaultsDto {
  @Text(MAX.site.siteTitle, '網站標題', '首頁 title 與各頁標題後綴')
  siteTitle!: string

  @Text(MAX.seoDescription, '預設描述')
  description!: string

  @NullableImage('預設分享圖')
  ogImage!: ImageRefDto | null
}

export class SiteBookingWindowDto {
  @ApiProperty({ type: 'integer', minimum: MAX.bookingWindow.startOffsetMin, maximum: MAX.bookingWindow.startOffsetMax, default: 1, description: '從今天起第幾天開始可預約（台北曆日）' })
  @IsInt({ message: '開始天數必須是整數' })
  @Min(MAX.bookingWindow.startOffsetMin, { message: `開始天數不可小於 ${MAX.bookingWindow.startOffsetMin}` })
  @Max(MAX.bookingWindow.startOffsetMax, { message: `開始天數不可大於 ${MAX.bookingWindow.startOffsetMax}` })
  startOffsetDays!: number

  @ApiProperty({ type: 'integer', minimum: MAX.bookingWindow.daysMin, maximum: MAX.bookingWindow.daysMax, default: 30, description: '可預約的天數' })
  @IsInt({ message: '可預約天數必須是整數' })
  @Min(MAX.bookingWindow.daysMin, { message: `可預約天數至少 ${MAX.bookingWindow.daysMin} 天` })
  @Max(MAX.bookingWindow.daysMax, { message: `可預約天數不可超過 ${MAX.bookingWindow.daysMax} 天` })
  days!: number
}

export class SiteHeaderThemeDto {
  @ApiProperty({
    enum: HEADER_THEME_PRESETS,
    enumName: 'HeaderThemePreset',
    default: 'PAPER',
    description: 'PAPER 米白（預設）、SAND 淺米、INK 深墨、VERMILION 朱紅、CUSTOM 自訂底色',
  })
  @IsIn(HEADER_THEME_PRESETS, { message: '頂端列配色必須是米白、淺米、深墨、朱紅或自訂' })
  preset!: HeaderThemePreset

  @ApiProperty({ pattern: HEX_COLOR_PATTERN.source, description: '自訂底色，例如「#3a2f2a」（小寫）；空字串表示未選；只有 preset 為 CUSTOM 時使用' })
  @IsString({ message: '自訂底色必須是文字' })
  @ValidateIf((_object: object, value: unknown) => value !== '')
  @Matches(HEX_COLOR_PATTERN, { message: '自訂底色必須是 # 加 6 位色碼，例如 #3a2f2a' })
  customColor!: string
}

export class SiteSettingsPayloadDto {
  @KindLiteral('SITE_SETTINGS')
  kind!: 'SITE_SETTINGS'

  @Text(MAX.site.phoneDisplay, '顯示電話', '例如「0965-393-245」')
  phoneDisplay!: string

  @ApiProperty({ maxLength: 16, pattern: PHONE_TEL_PATTERN.source, description: '撥號用電話（tel: 連結），例如「+886965393245」；空字串表示未設定' })
  @IsString({ message: '撥號電話必須是文字' })
  @ValidateIf((_object: object, value: unknown) => value !== '')
  @Matches(PHONE_TEL_PATTERN, { message: '撥號電話只能包含數字，可用 + 開頭，例如 +886965393245' })
  phoneTel!: string

  @ApiProperty({ maxLength: MAX.site.lineUrl, description: '官方 LINE（https 網址）；空字串表示未設定' })
  @IsString({ message: 'LINE 網址必須是文字' })
  @MaxLength(MAX.site.lineUrl, { message: `LINE 網址不可超過 ${MAX.site.lineUrl} 字` })
  @ValidateIf((_object: object, value: unknown) => value !== '')
  @IsHttpsUrlValue({ message: 'LINE 網址必須是 https 開頭的網址' })
  lineUrl!: string

  @ApiProperty({
    type: () => [SiteInstagramAccountDto],
    maxItems: MAX.site.instagramAccounts,
    description: 'Instagram 帳號，依官網顯示順序；空陣列表示未設定',
  })
  @IsArray({ message: 'Instagram 帳號格式不正確' })
  @ArrayMaxSize(MAX.site.instagramAccounts, { message: `Instagram 帳號最多 ${MAX.site.instagramAccounts} 個` })
  @IsObject({ each: true, message: 'Instagram 帳號格式不正確' })
  @ValidateNested({ each: true })
  @Type(() => SiteInstagramAccountDto)
  instagramAccounts!: SiteInstagramAccountDto[]

  @ApiProperty({
    type: () => [SiteFacebookAccountDto],
    maxItems: MAX.site.facebookAccounts,
    description: 'Facebook 帳號，依官網顯示順序；空陣列表示未設定',
  })
  @IsArray({ message: 'Facebook 帳號格式不正確' })
  @ArrayMaxSize(MAX.site.facebookAccounts, { message: `Facebook 帳號最多 ${MAX.site.facebookAccounts} 個` })
  @IsObject({ each: true, message: 'Facebook 帳號格式不正確' })
  @ValidateNested({ each: true })
  @Type(() => SiteFacebookAccountDto)
  facebookAccounts!: SiteFacebookAccountDto[]

  @ApiProperty({ type: () => SiteAddressDto })
  @IsObject({ message: '地址格式不正確' })
  @ValidateNested()
  @Type(() => SiteAddressDto)
  address!: SiteAddressDto

  @Text(MAX.site.mapQuery, '地圖查詢文字', '地圖連結由此計算；不保存 iframe HTML')
  mapQuery!: string

  @Text(MAX.site.mrt, '捷運交通', '空字串表示未確認')
  mrt!: string

  @Text(MAX.site.parking, '停車', '空字串表示未確認')
  parking!: string

  @Text(MAX.site.openingHours, '開放時間', '空字串表示未確認')
  openingHours!: string

  @ApiProperty({ type: () => SiteSeoDefaultsDto })
  @IsObject({ message: 'SEO 預設值格式不正確' })
  @ValidateNested()
  @Type(() => SiteSeoDefaultsDto)
  seo!: SiteSeoDefaultsDto

  @RichText('隱私告知（待宮方確認，不宣稱已完成法律審閱）')
  privacyNotice!: RichTextDocDto | null

  @Text(MAX.site.bookingNotice, '預約告知', '預約表單顯示的告知文字')
  bookingNotice!: string

  @ApiProperty({ type: () => SiteBookingWindowDto, description: '公開預約窗口；預約流程讀已發布版本' })
  @IsObject({ message: '預約窗口格式不正確' })
  @ValidateNested()
  @Type(() => SiteBookingWindowDto)
  bookingWindow!: SiteBookingWindowDto

  @ApiProperty({ type: () => SiteHeaderThemeDto, description: '官網頂端列配色（含手機版選單）' })
  @IsObject({ message: '頂端列配色格式不正確' })
  @ValidateNested()
  @Type(() => SiteHeaderThemeDto)
  headerTheme!: SiteHeaderThemeDto
}

// ---------- SERVICE ----------

export class ServicePayloadDto {
  @KindLiteral('SERVICE')
  kind!: 'SERVICE'

  @Text(MAX.service.name, '服務名稱')
  name!: string

  @Text(MAX.service.mark, '代表字', '1–2 個字的視覺符號')
  mark!: string

  @Text(MAX.service.tagline, '一句說明')
  tagline!: string

  @RichText('服務介紹長文')
  intro!: RichTextDocDto | null

  @TextList(MAX.service.listItems, MAX.service.listItem, '適用情況')
  suitableFor!: string[]

  @TextList(MAX.service.listItems, MAX.service.listItem, '準備事項')
  preparation!: string[]

  @Text(MAX.service.duration, '所需時間', '空字串表示未確認，官網顯示洽詢提示')
  duration!: string

  @Text(MAX.service.fee, '費用說明', '只是介紹文字；空字串表示未確認')
  fee!: string

  @NullableImage('服務照片')
  image!: ImageRefDto | null

  @SortOrder()
  sortOrder!: number

  @Seo()
  seo!: SeoDto
}

// ---------- EVENT ----------

export class EventPayloadDto {
  @KindLiteral('EVENT')
  kind!: 'EVENT'

  @Text(MAX.event.title, '活動標題')
  title!: string

  @ApiProperty({ type: 'string', nullable: true, format: 'date', description: '活動日期（台北曆日 YYYY-MM-DD）' })
  @ValidateIf((_object: object, value: unknown) => value !== null)
  @IsCalendarDate({ message: '活動日期必須是有效的日期（YYYY-MM-DD）' })
  date!: string | null

  @ApiProperty({ type: 'string', nullable: true, pattern: TIME_PATTERN.source, description: '開始時間 HH:mm；null 表示整日' })
  @ValidateIf((_object: object, value: unknown) => value !== null)
  @Matches(TIME_PATTERN, { message: '開始時間格式必須是 HH:mm' })
  startTime!: string | null

  @ApiProperty({ type: 'string', nullable: true, pattern: TIME_PATTERN.source, description: '結束時間 HH:mm；填寫時必須有開始時間且晚於開始' })
  @ValidateIf((_object: object, value: unknown) => value !== null)
  @Matches(TIME_PATTERN, { message: '結束時間格式必須是 HH:mm' })
  endTime!: string | null

  @Text(MAX.event.location, '地點')
  location!: string

  @Text(MAX.event.summary, '摘要')
  summary!: string

  @RichText('活動說明')
  description!: RichTextDocDto | null

  @Text(MAX.event.registration, '報名說明', '可說明以官方 LINE／電話報名；空字串表示沒有')
  registration!: string

  @ApiProperty({ type: () => ActionLinkDto, nullable: true, description: '報名連結：站內路徑、tel: 或 https' })
  @NullableNested()
  @IsObject({ message: '報名連結格式不正確' })
  @ValidateNested()
  @Type(() => ActionLinkDto)
  registrationLink!: ActionLinkDto | null

  @NullableImage('封面')
  cover!: ImageRefDto | null

  @ApiProperty({ description: '示範內容（只供本機展示），官網標示「示範」' })
  @IsBoolean({ message: '示範標記必須是 true 或 false' })
  isDemo!: boolean

  @SortOrder()
  sortOrder!: number

  @Seo()
  seo!: SeoDto
}

// ---------- DEITY ----------

export const DEITY_CATEGORIES = ['MAIN', 'COMPANION', 'GUARDIAN'] as const
export type DeityCategory = (typeof DEITY_CATEGORIES)[number]

export class DeityPayloadDto {
  @KindLiteral('DEITY')
  kind!: 'DEITY'

  @Text(MAX.deity.name, '神明名稱')
  name!: string

  @ApiProperty({ enum: DEITY_CATEGORIES, enumName: 'DeityCategory', description: 'MAIN 主祀、COMPANION 陪祀、GUARDIAN 護法' })
  @IsIn(DEITY_CATEGORIES, { message: '分類必須是主祀、陪祀或護法' })
  category!: DeityCategory

  @RichText('介紹（發布前由管理員確認）')
  description!: RichTextDocDto | null

  @NullableImage('照片（身分人工選定）')
  image!: ImageRefDto | null

  @ApiProperty({ type: 'integer', nullable: true, minimum: 1, maximum: MAX.deity.statueCountMax, description: '奉祀尊數（MAIN 使用）' })
  @ValidateIf((_object: object, value: unknown) => value !== null)
  @IsInt({ message: '奉祀數量必須是整數' })
  @Min(1, { message: '奉祀數量至少 1 尊' })
  @Max(MAX.deity.statueCountMax, { message: `奉祀數量不可超過 ${MAX.deity.statueCountMax}` })
  statueCount!: number | null

  @Text(MAX.deity.ancestralTemple, '祖廟', 'MAIN 使用；空字串表示未確認')
  ancestralTemple!: string

  @SortOrder()
  sortOrder!: number
}

// ---------- PRIEST ----------

export class PriestPayloadDto {
  @KindLiteral('PRIEST')
  kind!: 'PRIEST'

  @Text(MAX.priest.name, '姓名')
  name!: string

  @Text(MAX.priest.daoName, '法號')
  daoName!: string

  @Text(MAX.priest.lineage, '宗派')
  lineage!: string

  @RichText('經歷')
  bio!: RichTextDocDto | null

  @NullableImage('肖像')
  image!: ImageRefDto | null

  @SortOrder()
  sortOrder!: number
}

// ---------- 聯集 ----------

export type ContentPayload =
  | HomePayloadDto
  | TemplePayloadDto
  | SiteSettingsPayloadDto
  | ServicePayloadDto
  | EventPayloadDto
  | DeityPayloadDto
  | PriestPayloadDto

export interface ContentPayloadByKind {
  HOME: HomePayloadDto
  TEMPLE: TemplePayloadDto
  SITE_SETTINGS: SiteSettingsPayloadDto
  SERVICE: ServicePayloadDto
  EVENT: EventPayloadDto
  DEITY: DeityPayloadDto
  PRIEST: PriestPayloadDto
}

export const CONTENT_PAYLOAD_CLASSES = {
  HOME: HomePayloadDto,
  TEMPLE: TemplePayloadDto,
  SITE_SETTINGS: SiteSettingsPayloadDto,
  SERVICE: ServicePayloadDto,
  EVENT: EventPayloadDto,
  DEITY: DeityPayloadDto,
  PRIEST: PriestPayloadDto,
} as const

export const CONTENT_PAYLOAD_MODELS = Object.values(CONTENT_PAYLOAD_CLASSES)

// OpenAPI：以 kind 為 discriminator 的 oneOf
export function contentPayloadSchema(description: string): {
  oneOf: Array<{ $ref: string }>
  discriminator: { propertyName: string; mapping: Record<string, string> }
  description: string
} {
  const mapping: Record<string, string> = {}
  for (const [kind, model] of Object.entries(CONTENT_PAYLOAD_CLASSES)) mapping[kind] = getSchemaPath(model)
  return {
    oneOf: CONTENT_PAYLOAD_MODELS.map((model) => ({ $ref: getSchemaPath(model) })),
    discriminator: { propertyName: 'kind', mapping },
    description,
  }
}
