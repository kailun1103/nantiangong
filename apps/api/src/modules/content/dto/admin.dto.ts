import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  length,
  Matches,
  MaxLength,
  maxLength,
  Min,
  registerDecorator,
  ValidateNested,
  type ValidationArguments,
} from 'class-validator'
import { ErrorBodyDto } from '../../../common/errors/error-response.dto'
import { PaginationQueryDto } from '../../../common/http/pagination.dto'
import { ContentKind, ContentRevisionSource } from '../../../generated/prisma/enums'
import { CONTENT_LIMITS, SLUG_PATTERN } from '../content-limits'
import { IsCalendarDate } from './payload-decorators'
import { ContentUserDto } from './common.dto'
import { contentPayloadSchema, type ContentPayload, DEITY_CATEGORIES, type DeityCategory } from './payloads.dto'
import {
  PublicDeityDto,
  PublicEventDetailDto,
  PublicPriestDto,
  PublicServiceDetailDto,
  PublicSiteDto,
} from './public.dto'

const toBoolean = ({ value }: { value: unknown }): unknown => (value === 'true' ? true : value === 'false' ? false : value)
// 原因欄位去除前後空白：只有空白視為沒填（下架回「請填寫原因」，封存視為未填）
const trimReason = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value)
const trimOptionalReason = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? (value.trim() === '' ? undefined : value.trim()) : value

// 下架原因：必填且不超過上限；沒填只回「請填寫原因」一則，不夾帶字數上限訊息。
// 字數用 class-validator 的 length／maxLength，與封存原因的 MaxLength 相同算法（emoji、罕用字算 1 字）
function IsRequiredReason(): PropertyDecorator {
  const max = CONTENT_LIMITS.unpublishReason
  return (target: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isRequiredReason',
      target: target.constructor,
      propertyName: String(propertyName),
      validator: {
        validate: (value: unknown): boolean => length(value, 1, max),
        defaultMessage: (args: ValidationArguments): string =>
          typeof args.value === 'string' && !maxLength(args.value, max) ? `原因不可超過 ${max} 字` : '請填寫原因',
      },
    })
  }
}

function ExpectedVersion(): PropertyDecorator {
  return (target: object, propertyKey: string | symbol) => {
    ApiProperty({ type: 'integer', minimum: 1, description: '畫面載入時的 draftVersion；不一致回 409 EDIT_CONFLICT' })(target, propertyKey)
    IsInt({ message: '版本必須是整數' })(target, propertyKey)
    Min(1, { message: '版本必須是正整數' })(target, propertyKey)
  }
}

// ---------- 列表 ----------

export const CONTENT_LIST_SORTS = ['order', 'updatedAt', 'title', 'date'] as const
export type ContentListSort = (typeof CONTENT_LIST_SORTS)[number]

export class ContentListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ maxLength: 100, description: '名稱／標題或 slug 關鍵字' })
  @IsOptional()
  @IsString({ message: '關鍵字必須是文字' })
  @MaxLength(100, { message: '關鍵字不可超過 100 字' })
  q?: string

  @ApiPropertyOptional({ enum: ['PUBLISHED', 'UNPUBLISHED'], description: '公開狀態' })
  @IsOptional()
  @IsIn(['PUBLISHED', 'UNPUBLISHED'], { message: '公開狀態篩選不正確' })
  status?: 'PUBLISHED' | 'UNPUBLISHED'

  @ApiPropertyOptional({ type: 'boolean', description: 'true：只看有未發布變更（草稿與公開版本不同或從未發布）' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean({ message: '未發布變更篩選必須是 true 或 false' })
  hasUnpublishedChanges?: boolean

  @ApiPropertyOptional({ type: 'boolean', description: 'true：只看待審（送審版本即目前草稿）' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean({ message: '待審篩選必須是 true 或 false' })
  pendingReview?: boolean

  @ApiPropertyOptional({ type: 'boolean', default: false, description: 'false（預設）：不含封存；true：只看封存' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean({ message: '封存篩選必須是 true 或 false' })
  archived?: boolean

  @ApiPropertyOptional({ enum: DEITY_CATEGORIES, enumName: 'DeityCategory', description: '神明分類（DEITY）' })
  @IsOptional()
  @IsIn(DEITY_CATEGORIES, { message: '分類篩選不正確' })
  category?: DeityCategory

  @ApiPropertyOptional({ format: 'date', description: '活動日期起（EVENT，草稿日期）' })
  @IsOptional()
  @IsCalendarDate({ message: '日期必須是 YYYY-MM-DD' })
  dateFrom?: string

  @ApiPropertyOptional({ format: 'date', description: '活動日期迄（EVENT，含當日）' })
  @IsOptional()
  @IsCalendarDate({ message: '日期必須是 YYYY-MM-DD' })
  dateTo?: string

  @ApiPropertyOptional({ enum: CONTENT_LIST_SORTS, description: '預設：活動依日期新到舊，其他依草稿順序' })
  @IsOptional()
  @IsIn(CONTENT_LIST_SORTS, { message: '排序欄位不正確' })
  sort?: ContentListSort

  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @IsOptional()
  @IsIn(['asc', 'desc'], { message: '排序方向不正確' })
  order?: 'asc' | 'desc'
}

export class ContentListItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty({ enum: ContentKind, enumName: 'ContentKind' })
  kind!: ContentKind

  @ApiProperty({ type: 'string', nullable: true, description: '單筆內容的固定 key（home、temple、site-settings）' })
  key!: string | null

  @ApiProperty({ type: 'string', nullable: true })
  slug!: string | null

  @ApiProperty({ description: '草稿的名稱／標題' })
  title!: string

  @ApiProperty({ enum: DEITY_CATEGORIES, enumName: 'DeityCategory', nullable: true, description: 'DEITY 的草稿分類' })
  category!: DeityCategory | null

  @ApiProperty({ type: 'string', format: 'date', nullable: true, description: 'EVENT 的草稿日期' })
  date!: string | null

  @ApiProperty({ type: 'integer', nullable: true, description: '草稿順序' })
  sortOrder!: number | null

  @ApiProperty({ type: 'integer', nullable: true, description: '公開版本的順序（未發布為 null）' })
  publishedSortOrder!: number | null

  @ApiProperty({ description: '目前有公開版本' })
  published!: boolean

  @ApiProperty({ type: 'integer', nullable: true })
  publishedRevisionNo!: number | null

  @ApiProperty({ description: '草稿與公開版本不同，或從未發布' })
  hasUnpublishedChanges!: boolean

  @ApiProperty({ description: '待審：已送審且之後沒有編輯、還原或發布（編輯、還原、發布會清除送審標記）' })
  reviewPending!: boolean

  @ApiProperty({ type: 'string', format: 'date-time', nullable: true })
  archivedAt!: string | null

  @ApiProperty({ type: 'string', format: 'date-time', nullable: true, description: '第一次發布時間；有值但 published=false 表示已下架' })
  firstPublishedAt!: string | null

  @ApiProperty({ type: 'integer' })
  draftVersion!: number

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string

  @ApiProperty({ type: () => ContentUserDto, nullable: true, description: '最後操作者（依操作紀錄）' })
  lastEditedBy!: ContentUserDto | null

  @ApiProperty({ type: 'string', format: 'date-time', nullable: true })
  lastEditedAt!: string | null
}

// ---------- 詳細 ----------

export class ContentPublishedStateDto {
  @ApiProperty({ format: 'uuid' })
  revisionId!: string

  @ApiProperty({ type: 'integer' })
  revisionNo!: number

  @ApiProperty({ format: 'date-time', description: '此公開版本建立時間' })
  publishedAt!: string

  @ApiProperty(contentPayloadSchema('目前公開的 payload'))
  payload!: ContentPayload
}

export class ContentReviewStateDto {
  @ApiProperty({ type: 'integer', description: '送審時的 draftVersion' })
  requestedVersion!: number

  @ApiProperty({ type: () => ContentUserDto, nullable: true })
  requestedBy!: ContentUserDto | null

  @ApiProperty({ format: 'date-time' })
  requestedAt!: string
}

export class ContentBookingDto {
  @ApiProperty({ format: 'uuid', description: 'booking_services.id' })
  serviceId!: string

  @ApiProperty({ description: '建立後穩定的服務代碼' })
  code!: string

  @ApiProperty()
  bookingEnabled!: boolean

  @ApiProperty()
  specialDateOnly!: boolean

  @ApiProperty({ description: '可連續預約多個時段' })
  allowMultiSlot!: boolean
}

export class ContentEntryDetailDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty({ enum: ContentKind, enumName: 'ContentKind' })
  kind!: ContentKind

  @ApiProperty({ type: 'string', nullable: true })
  key!: string | null

  @ApiProperty({ type: 'string', nullable: true })
  slug!: string | null

  @ApiProperty({ description: 'slug 只在從未發布前可修改' })
  slugEditable!: boolean

  @ApiProperty({ description: '固定單筆內容（HOME、TEMPLE、SITE_SETTINGS），不可新增、下架、封存' })
  singleton!: boolean

  @ApiProperty({ description: '草稿的名稱／標題' })
  title!: string

  @ApiProperty({ type: 'integer', description: '工作草稿版本；所有變更都要帶 expectedVersion' })
  draftVersion!: number

  @ApiProperty(contentPayloadSchema('工作草稿 payload'))
  draft!: ContentPayload

  @ApiProperty({ type: () => ContentPublishedStateDto, nullable: true })
  published!: ContentPublishedStateDto | null

  @ApiProperty()
  hasUnpublishedChanges!: boolean

  @ApiProperty({ type: () => ContentReviewStateDto, nullable: true, description: '待審資訊；未送審或送審後已編輯、還原、發布時為 null（排序、下架、封存不影響）' })
  review!: ContentReviewStateDto | null

  @ApiProperty({ type: 'string', format: 'date-time', nullable: true })
  archivedAt!: string | null

  @ApiProperty({ type: 'string', format: 'date-time', nullable: true })
  firstPublishedAt!: string | null

  @ApiProperty({ format: 'date-time' })
  createdAt!: string

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string

  @ApiProperty({ type: () => ContentUserDto, nullable: true })
  lastEditedBy!: ContentUserDto | null

  @ApiProperty({ type: 'string', format: 'date-time', nullable: true })
  lastEditedAt!: string | null

  @ApiProperty({ type: () => ContentBookingDto, nullable: true, description: 'SERVICE 的預約設定（唯讀；在預約服務設定修改）' })
  booking!: ContentBookingDto | null
}

// ---------- 變更請求 ----------

export class CreateContentDto {
  @ApiPropertyOptional({ maxLength: CONTENT_LIMITS.slug, pattern: SLUG_PATTERN.source, description: '多筆內容的網址代稱；省略時自動產生' })
  @IsOptional()
  @IsString({ message: '網址代稱必須是文字' })
  @MaxLength(CONTENT_LIMITS.slug, { message: `網址代稱不可超過 ${CONTENT_LIMITS.slug} 字` })
  @Matches(SLUG_PATTERN, { message: '網址代稱只能使用小寫英文、數字與連字號' })
  slug?: string

  @ApiPropertyOptional({
    ...contentPayloadSchema('初始草稿；可只給部分欄位，其餘以預設值補齊。kind 須與路徑相同'),
  })
  @IsOptional()
  @IsObject({ message: '內容格式不正確' })
  payload?: Record<string, unknown>
}

export class SaveDraftDto {
  @ExpectedVersion()
  expectedVersion!: number

  @ApiProperty(contentPayloadSchema('完整草稿 payload；kind 須與路徑相同'))
  @IsObject({ message: '內容格式不正確' })
  payload!: Record<string, unknown>

  @ApiPropertyOptional({ maxLength: CONTENT_LIMITS.slug, pattern: SLUG_PATTERN.source, description: '只在從未發布前可修改' })
  @IsOptional()
  @IsString({ message: '網址代稱必須是文字' })
  @MaxLength(CONTENT_LIMITS.slug, { message: `網址代稱不可超過 ${CONTENT_LIMITS.slug} 字` })
  @Matches(SLUG_PATTERN, { message: '網址代稱只能使用小寫英文、數字與連字號' })
  slug?: string

  @ApiPropertyOptional({ default: false, description: 'false：autosave，只更新工作草稿；true：明確儲存，另建立 checkpoint 版本。內容有變動時 draftVersion +1 並清除送審標記；沒有變動時不遞增也不清除' })
  @IsOptional()
  @IsBoolean({ message: 'checkpoint 必須是 true 或 false' })
  checkpoint?: boolean
}

export class ExpectedVersionDto {
  @ExpectedVersion()
  expectedVersion!: number
}

// 永久刪除（DELETE 不帶 body）：版本放在查詢參數
export class DeleteContentQueryDto {
  @ExpectedVersion()
  @Type(() => Number)
  expectedVersion!: number
}

export class UnpublishContentDto {
  @ExpectedVersion()
  expectedVersion!: number

  @ApiProperty({ minLength: 1, maxLength: CONTENT_LIMITS.unpublishReason, description: '下架用途與原因（寫入操作紀錄）' })
  @Transform(trimReason)
  @IsRequiredReason()
  reason!: string

  @ApiPropertyOptional({ type: 'integer', minimum: 0, description: 'SERVICE：已確認的未來有效預約數（見 impact）；少於目前數量時回 409' })
  @IsOptional()
  @IsInt({ message: '確認數量必須是整數' })
  @Min(0, { message: '確認數量不可小於 0' })
  confirmedActiveAppointments?: number
}

export class ArchiveContentDto {
  @ExpectedVersion()
  expectedVersion!: number

  @ApiPropertyOptional({ maxLength: CONTENT_LIMITS.unpublishReason, description: '封存原因（寫入操作紀錄）' })
  @Transform(trimOptionalReason)
  @IsOptional()
  @IsString({ message: '原因必須是文字' })
  @MaxLength(CONTENT_LIMITS.unpublishReason, { message: `原因不可超過 ${CONTENT_LIMITS.unpublishReason} 字` })
  reason?: string

  @ApiPropertyOptional({ type: 'integer', minimum: 0, description: 'SERVICE：已確認的未來有效預約數' })
  @IsOptional()
  @IsInt({ message: '確認數量必須是整數' })
  @Min(0, { message: '確認數量不可小於 0' })
  confirmedActiveAppointments?: number
}

export class RestoreRevisionDto {
  @ExpectedVersion()
  expectedVersion!: number

  @ApiProperty({ format: 'uuid', description: '要還原為新工作草稿的版本' })
  @IsUUID('all', { message: '版本 id 格式不正確' })
  revisionId!: string
}

export class PublishOrderItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all', { message: '內容 id 格式不正確' })
  id!: string

  @ExpectedVersion()
  expectedVersion!: number
}

export class PublishOrderDto {
  @ApiProperty({ type: () => [PublishOrderItemDto], description: '依新順序排列；已發布項目以公開 payload 建立新版本，未發布項目只更新草稿順序' })
  @IsArray({ message: '排序項目格式不正確' })
  @ArrayMinSize(1, { message: '至少需要一個項目' })
  @ArrayMaxSize(200, { message: '一次最多排序 200 項' })
  @ValidateNested({ each: true })
  @Type(() => PublishOrderItemDto)
  items!: PublishOrderItemDto[]
}

// ---------- 回應 ----------

export class ContentPublishResultDto {
  @ApiProperty({ enum: ['PUBLISHED', 'UNCHANGED'], description: 'UNCHANGED：草稿與公開版本相同，未建立新版本' })
  status!: 'PUBLISHED' | 'UNCHANGED'

  @ApiProperty({ description: '例如「已發布」或「已是目前版本」' })
  message!: string

  @ApiProperty({ type: 'integer', description: '目前公開版本編號' })
  revisionNo!: number

  @ApiProperty({ type: () => ContentEntryDetailDto })
  entry!: ContentEntryDetailDto
}

export class ContentRevisionListItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty({ type: 'integer' })
  revisionNo!: number

  @ApiProperty({ enum: ContentRevisionSource, enumName: 'ContentRevisionSource', description: 'SEED 初始化、CHECKPOINT 明確儲存、SUBMIT 送審、PUBLISH 發布、ORDER 發布排序' })
  source!: ContentRevisionSource

  @ApiProperty({ type: () => ContentUserDto, nullable: true })
  createdBy!: ContentUserDto | null

  @ApiProperty({ format: 'date-time' })
  createdAt!: string

  @ApiProperty({ description: '目前公開中的版本' })
  isPublished!: boolean

  @ApiProperty({ description: '名稱／標題（版本當時）' })
  title!: string
}

export class ContentRevisionDetailDto extends ContentRevisionListItemDto {
  @ApiProperty(contentPayloadSchema('版本快照'))
  payload!: ContentPayload
}

export const PUBLISH_ISSUE_CATEGORIES = ['MISSING', 'INVALID', 'MEDIA', 'REFERENCE', 'LINK'] as const
export type PublishIssueCategory = (typeof PUBLISH_ISSUE_CATEGORIES)[number]

export class ContentPublishIssueDto {
  @ApiProperty({ description: 'payload 欄位路徑，例如 name、heroImage、featuredPriestIds.0、intro.content.2' })
  path!: string

  @ApiProperty({ enum: PUBLISH_ISSUE_CATEGORIES, description: 'MISSING 必填缺漏、INVALID 格式、MEDIA 媒體未完成或已回收、REFERENCE 引用失效、LINK 連結錯誤' })
  category!: PublishIssueCategory

  @ApiProperty()
  message!: string
}

export class ContentPublishCheckDto {
  @ApiProperty({ description: '沒有問題，可以發布' })
  ok!: boolean

  @ApiProperty({ description: '草稿與公開版本相同（發布會回「已是目前版本」）' })
  unchanged!: boolean

  @ApiProperty({ type: () => [ContentPublishIssueDto] })
  issues!: ContentPublishIssueDto[]
}

export class ContentReferenceDto {
  @ApiProperty({ format: 'uuid', description: '引用來源內容' })
  entryId!: string

  @ApiProperty({ enum: ContentKind, enumName: 'ContentKind' })
  kind!: ContentKind

  @ApiProperty({ description: '來源名稱' })
  title!: string

  @ApiProperty({ description: '來源欄位，例如 featuredPriestIds.0、mainDeityId' })
  fieldPath!: string

  @ApiProperty({ description: '人看得懂的說明，例如「首頁的精選道長」' })
  label!: string
}

export class ContentImpactDto {
  @ApiProperty({ type: () => [ContentReferenceDto], description: '目前公開內容對此項的引用；下架／封存前須先更新' })
  publicReferences!: ContentReferenceDto[]

  @ApiProperty({ type: 'integer', nullable: true, description: 'SERVICE：未來的有效預約數（PENDING、CONFIRMED）；其他種類為 null' })
  futureActiveAppointments!: number | null
}

export class PublishOrderResultDto {
  @ApiProperty({ type: 'integer', description: '建立新公開版本的筆數' })
  publishedCount!: number

  @ApiProperty({ type: 'integer', description: '只更新草稿順序（未發布）的筆數' })
  draftOnlyCount!: number

  @ApiProperty({ type: () => [ContentListItemDto], description: '依新順序' })
  items!: ContentListItemDto[]
}

export class ContentPreviewDto {
  @ApiProperty({ enum: ContentKind, enumName: 'ContentKind' })
  kind!: ContentKind

  @ApiProperty({ type: 'string', format: 'uuid', nullable: true, description: '預覽的版本；null 表示工作草稿' })
  revisionId!: string | null

  @ApiProperty({ type: () => PublicSiteDto, nullable: true, description: 'HOME／TEMPLE／SITE_SETTINGS：以草稿替換該部分後的整站資料' })
  site!: PublicSiteDto | null

  @ApiProperty({ type: () => PublicServiceDetailDto, nullable: true })
  service!: PublicServiceDetailDto | null

  @ApiProperty({ type: () => PublicEventDetailDto, nullable: true })
  event!: PublicEventDetailDto | null

  @ApiProperty({ type: () => PublicDeityDto, nullable: true })
  deity!: PublicDeityDto | null

  @ApiProperty({ type: () => PublicPriestDto, nullable: true })
  priest!: PublicPriestDto | null
}

// 內容端點的錯誤：除共用欄位外，EDIT_CONFLICT 附伺服器最新狀態；CONTENT_IN_USE 列出引用來源
export class ContentErrorBodyDto extends ErrorBodyDto {
  @ApiPropertyOptional({ type: () => ContentEntryDetailDto, description: 'EDIT_CONFLICT：伺服器目前的草稿與狀態' })
  current?: ContentEntryDetailDto

  @ApiPropertyOptional({ type: () => [ContentReferenceDto], description: 'CONTENT_IN_USE：需要先更新的公開引用來源' })
  references?: ContentReferenceDto[]

  @ApiPropertyOptional({ type: 'integer', description: 'SERVICE 下架／封存未確認時：目前未來有效預約數' })
  futureActiveAppointments?: number

  @ApiPropertyOptional({ type: () => [ContentPublishIssueDto], description: 'PUBLISH_BLOCKED：發布前檢查的問題清單' })
  issues?: ContentPublishIssueDto[]
}

export class ContentErrorResponseDto {
  @ApiProperty({ type: () => ContentErrorBodyDto })
  error!: ContentErrorBodyDto
}
