import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator'
import { PaginationQueryDto } from '../../../common/http/pagination.dto'
import { ContentKind, ContentRefScope, MediaStatus } from '../../../generated/prisma/enums'
import {
  MEDIA_ALT_MAX,
  MEDIA_CATEGORY_MAX,
  MEDIA_TAG_MAX,
  MEDIA_TAGS_MAX_COUNT,
  MEDIA_TITLE_MAX,
  MEDIA_VARIANTS,
  type MediaVariantName,
} from '../media.constants'

const trimString = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value)

// 媒體來源：後台上傳或 media:import 匯入
export const MEDIA_SOURCES = ['UPLOAD', 'IMPORT'] as const
export type MediaSource = (typeof MEDIA_SOURCES)[number]

export const MEDIA_USAGE_FILTERS = ['IN_USE', 'UNUSED'] as const
export type MediaUsageFilter = (typeof MEDIA_USAGE_FILTERS)[number]

export const MEDIA_SORT_KEYS = ['createdAt', 'title', 'bytes'] as const
export type MediaSortKey = (typeof MEDIA_SORT_KEYS)[number]

export class MediaVariantDto {
  @ApiProperty({ enum: MEDIA_VARIANTS, enumName: 'MediaVariantName' })
  variant!: MediaVariantName

  @ApiProperty({ type: 'integer', description: '實際寬度（已轉正）' })
  width!: number

  @ApiProperty({ type: 'integer', description: '實際高度（已轉正）' })
  height!: number

  @ApiProperty({ type: 'integer' })
  bytes!: number

  @ApiProperty({ description: '圖片網址 /media/{mediaId}/{variant}', example: '/media/00000000-0000-0000-0000-000000000000/w960' })
  url!: string
}

export class MediaCreatorDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty()
  displayName!: string
}

export class MediaListItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty({ description: '後台顯示名稱' })
  title!: string

  @ApiProperty({ description: '上傳或匯入時的原檔名' })
  originalFilename!: string

  @ApiProperty({ description: '原檔 MIME（實際解碼結果）', example: 'image/jpeg' })
  mime!: string

  @ApiProperty({ type: 'integer', description: '原檔大小（bytes）' })
  bytes!: number

  @ApiProperty({ type: 'integer', nullable: true, description: '原圖寬度（已轉正）；處理完成前為 null' })
  width!: number | null

  @ApiProperty({ type: 'integer', nullable: true, description: '原圖高度（已轉正）；處理完成前為 null' })
  height!: number | null

  @ApiProperty({ enum: MediaStatus, enumName: 'MediaStatus' })
  status!: MediaStatus

  @ApiProperty({ type: 'string', nullable: true, description: '處理失敗原因' })
  processingError!: string | null

  @ApiProperty({ description: '可重新處理（處理失敗或處理中斷）' })
  canRetry!: boolean

  @ApiProperty({ type: 'string', nullable: true, description: '分類；null 為舊資料的未設定，視同「未分類」' })
  category!: string | null

  @ApiProperty({ type: [String] })
  tags!: string[]

  @ApiProperty({ description: '預設替代文字；選用時帶入，可在各用途覆寫' })
  defaultAlt!: string

  @ApiProperty({ minimum: 0, maximum: 1, description: '預設焦點 X（0–1，未設定為 0.5）' })
  focalX!: number

  @ApiProperty({ minimum: 0, maximum: 1, description: '預設焦點 Y（0–1，未設定為 0.5）' })
  focalY!: number

  @ApiProperty({ type: 'integer', description: '樂觀鎖版本；PATCH 時以 expectedVersion 帶回' })
  version!: number

  @ApiProperty({ type: 'string', format: 'date-time', nullable: true, description: '移入回收桶時間' })
  trashedAt!: string | null

  @ApiProperty({ format: 'date-time' })
  createdAt!: string

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string

  @ApiProperty({ type: 'integer', description: '被內容草稿或版本引用的次數' })
  usageCount!: number

  @ApiProperty({ type: 'string', nullable: true, description: '縮圖網址（w400）；尚未 READY 為 null' })
  thumbnailUrl!: string | null

  @ApiProperty({ type: 'string', nullable: true, description: '預覽網址（w960）；尚未 READY 為 null' })
  previewUrl!: string | null

  @ApiProperty({ type: () => [MediaVariantDto] })
  variants!: MediaVariantDto[]
}

export class MediaDetailDto extends MediaListItemDto {
  @ApiProperty({ description: '原檔 SHA-256（hex）' })
  sha256!: string

  @ApiProperty({ enum: MEDIA_SOURCES, enumName: 'MediaSource', description: 'UPLOAD：後台上傳；IMPORT：media:import 匯入' })
  source!: MediaSource

  @ApiProperty({ type: () => MediaCreatorDto, nullable: true })
  createdBy!: MediaCreatorDto | null

  @ApiProperty({
    type: () => MediaCreatorDto,
    nullable: true,
    description: '最後更新者：最近一次上傳、修改、回收、還原或重試的管理員；匯入建立且未經後台修改時為 null',
  })
  updatedBy!: MediaCreatorDto | null
}

export class MediaUploadResultDto {
  @ApiProperty({ type: () => MediaDetailDto })
  media!: MediaDetailDto

  @ApiProperty({ description: '原檔與既有媒體相同（依 SHA-256），未建立新資產' })
  duplicate!: boolean

  @ApiProperty({ description: '給使用者的結果說明' })
  message!: string
}

export class MediaUsageDto {
  @ApiProperty({ format: 'uuid', description: '引用紀錄 id' })
  id!: string

  @ApiProperty({ format: 'uuid' })
  entryId!: string

  @ApiProperty({ enum: ContentKind, enumName: 'ContentKind' })
  kind!: ContentKind

  @ApiProperty({ description: '內容種類名稱，例如「活動」' })
  kindLabel!: string

  @ApiProperty({ description: '內容名稱' })
  entryTitle!: string

  @ApiProperty({ description: '欄位路徑，例如 hero.image' })
  fieldPath!: string

  @ApiProperty({ enum: ContentRefScope, enumName: 'ContentRefScope', description: 'DRAFT：目前草稿；REVISION：保留版本' })
  scope!: ContentRefScope

  @ApiProperty({ type: 'string', format: 'uuid', nullable: true })
  revisionId!: string | null

  @ApiProperty({ type: 'integer', nullable: true, description: '版本號；草稿為 null' })
  revisionNo!: number | null

  @ApiProperty({ description: '此引用屬於目前公開中的版本' })
  isPublished!: boolean

  @ApiProperty({ description: '後台編輯頁路徑' })
  editPath!: string
}

export class MediaFacetsDto {
  @ApiProperty({ type: [String], description: '可選分類（建議值＋已使用值）' })
  categories!: string[]

  @ApiProperty({ type: [String], description: '已使用的標籤' })
  tags!: string[]
}

export class ListMediaQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: '搜尋名稱或原檔名', maxLength: 100 })
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: '搜尋文字格式不正確' })
  @MaxLength(100, { message: '搜尋文字過長' })
  q?: string

  @ApiPropertyOptional({ description: '分類（完全相符；「未分類」也包含沒有分類的舊資料）', maxLength: MEDIA_CATEGORY_MAX })
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: '分類格式不正確' })
  @MaxLength(MEDIA_CATEGORY_MAX, { message: '分類過長' })
  category?: string

  @ApiPropertyOptional({ description: '標籤（完全相符）', maxLength: MEDIA_TAG_MAX })
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: '標籤格式不正確' })
  @MaxLength(MEDIA_TAG_MAX, { message: '標籤過長' })
  tag?: string

  @ApiPropertyOptional({ enum: MediaStatus, enumName: 'MediaStatus' })
  @IsOptional()
  @IsIn(Object.values(MediaStatus), { message: '處理狀態不正確' })
  status?: MediaStatus

  @ApiPropertyOptional({ enum: MEDIA_USAGE_FILTERS, enumName: 'MediaUsageFilter', description: 'IN_USE：使用中；UNUSED：未引用' })
  @IsOptional()
  @IsIn(MEDIA_USAGE_FILTERS, { message: '使用狀態篩選不正確' })
  usage?: MediaUsageFilter

  @ApiPropertyOptional({ description: 'true：只列回收桶；省略或 false：只列未回收', enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'], { message: '回收桶篩選必須是 true 或 false' })
  trashed?: 'true' | 'false'

  @ApiPropertyOptional({ enum: MEDIA_SORT_KEYS, enumName: 'MediaSortKey', default: 'createdAt' })
  @IsOptional()
  @IsIn(MEDIA_SORT_KEYS, { message: '排序欄位不正確' })
  sort?: MediaSortKey

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'], { message: '排序方向必須是 asc 或 desc' })
  order?: 'asc' | 'desc'
}

export class UpdateMediaDto {
  @ApiProperty({ type: 'integer', minimum: 1, description: '目前看到的版本；與伺服器不同時回 409 EDIT_CONFLICT' })
  @Type(() => Number)
  @IsInt({ message: '版本必須是整數' })
  @Min(1, { message: '版本不正確' })
  expectedVersion!: number

  @ApiPropertyOptional({ minLength: 1, maxLength: MEDIA_TITLE_MAX })
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: '名稱格式不正確' })
  @MinLength(1, { message: '請輸入名稱' })
  @MaxLength(MEDIA_TITLE_MAX, { message: `名稱不可超過 ${MEDIA_TITLE_MAX} 字` })
  title?: string

  @ApiPropertyOptional({ maxLength: MEDIA_CATEGORY_MAX, description: '空字串代表未分類（存為「未分類」）' })
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: '分類格式不正確' })
  @MaxLength(MEDIA_CATEGORY_MAX, { message: `分類不可超過 ${MEDIA_CATEGORY_MAX} 字` })
  category?: string

  @ApiPropertyOptional({ type: [String], maxItems: MEDIA_TAGS_MAX_COUNT })
  @IsOptional()
  @IsArray({ message: '標籤格式不正確' })
  @ArrayMaxSize(MEDIA_TAGS_MAX_COUNT, { message: `標籤最多 ${MEDIA_TAGS_MAX_COUNT} 個` })
  @IsString({ each: true, message: '標籤格式不正確' })
  @MaxLength(MEDIA_TAG_MAX, { each: true, message: `每個標籤不可超過 ${MEDIA_TAG_MAX} 字` })
  tags?: string[]

  @ApiPropertyOptional({ maxLength: MEDIA_ALT_MAX })
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: '替代文字格式不正確' })
  @MaxLength(MEDIA_ALT_MAX, { message: `替代文字不可超過 ${MEDIA_ALT_MAX} 字` })
  defaultAlt?: string

  @ApiPropertyOptional({ minimum: 0, maximum: 1 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false }, { message: '焦點必須是 0–1 的數字' })
  @Min(0, { message: '焦點必須是 0–1 的數字' })
  @Max(1, { message: '焦點必須是 0–1 的數字' })
  focalX?: number

  @ApiPropertyOptional({ minimum: 0, maximum: 1 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false }, { message: '焦點必須是 0–1 的數字' })
  @Min(0, { message: '焦點必須是 0–1 的數字' })
  @Max(1, { message: '焦點必須是 0–1 的數字' })
  focalY?: number
}
