import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  registerDecorator,
  ValidateIf,
  ValidateNested,
  type ValidationArguments,
  type ValidationOptions,
} from 'class-validator'
import { CONTENT_LIMITS } from '../content-limits'
import { isAllowedActionHref } from '../validation/links'
import { RICH_TEXT_LIMITS, validateRichText } from '../validation/rich-text'

// ---------- 長文（Tiptap JSON）的 OpenAPI 形狀；實際驗證由 validateRichText 執行 ----------

export class RichTextMarkAttrsDto {
  @ApiProperty({ description: 'https:、http:、mailto:、tel: 或站內 / 開頭路徑（不可 //）', maxLength: 2048 })
  href!: string
}

export class RichTextMarkDto {
  @ApiProperty({ enum: ['bold', 'italic', 'link'] })
  type!: 'bold' | 'italic' | 'link'

  @ApiPropertyOptional({ type: () => RichTextMarkAttrsDto, description: '只有 link 需要' })
  attrs?: RichTextMarkAttrsDto
}

export class RichTextNodeAttrsDto {
  @ApiPropertyOptional({ enum: [2, 3], description: 'heading 層級' })
  level?: 2 | 3

  @ApiPropertyOptional({ type: 'integer', minimum: 0, maximum: RICH_TEXT_LIMITS.maxOrderedListStart, description: 'orderedList 起始編號' })
  start?: number

  @ApiPropertyOptional({ format: 'uuid', description: 'mediaImage 的媒體 id' })
  mediaId?: string

  @ApiPropertyOptional({ maxLength: RICH_TEXT_LIMITS.maxAltLength, description: 'mediaImage 替代文字' })
  alt?: string

  @ApiPropertyOptional({ type: 'string', nullable: true, maxLength: RICH_TEXT_LIMITS.maxCaptionLength, description: 'mediaImage 圖說' })
  caption?: string | null
}

export class RichTextNodeDto {
  @ApiProperty({
    enum: ['paragraph', 'heading', 'text', 'bulletList', 'orderedList', 'listItem', 'hardBreak', 'mediaImage'],
  })
  type!: 'paragraph' | 'heading' | 'text' | 'bulletList' | 'orderedList' | 'listItem' | 'hardBreak' | 'mediaImage'

  @ApiPropertyOptional({ type: () => RichTextNodeAttrsDto })
  attrs?: RichTextNodeAttrsDto

  @ApiPropertyOptional({ type: () => [RichTextNodeDto] })
  content?: RichTextNodeDto[]

  @ApiPropertyOptional({ description: 'text 節點的文字' })
  text?: string

  @ApiPropertyOptional({ type: () => [RichTextMarkDto] })
  marks?: RichTextMarkDto[]
}

export class RichTextDocDto {
  @ApiProperty({ enum: ['doc'] })
  type!: 'doc'

  @ApiProperty({ type: () => [RichTextNodeDto] })
  content!: RichTextNodeDto[]
}

// 長文欄位：null 或通過 allowlist 的 doc（失敗訊息為第一個錯誤）
export function IsRichTextDoc(options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isRichTextDoc',
      target: target.constructor,
      propertyName: String(propertyName),
      options,
      validator: {
        validate(value: unknown): boolean {
          if (value === null) return true
          return validateRichText(value).ok
        },
        defaultMessage(args: ValidationArguments): string {
          if (args.value === undefined) return '缺少長文欄位（沒有內容請傳 null）'
          const result = validateRichText(args.value)
          return result.ok ? '長文格式不正確' : result.errors.join('；')
        },
      },
    })
  }
}

// CTA、報名連結：站內路徑、tel: 或 https:
export function IsActionHref(options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isActionHref',
      target: target.constructor,
      propertyName: String(propertyName),
      options,
      validator: {
        validate(value: unknown): boolean {
          return typeof value === 'string' && isAllowedActionHref(value)
        },
        defaultMessage(): string {
          return '連結只接受站內路徑（/ 開頭）、電話（tel:）或 https 網址'
        },
      },
    })
  }
}

// 允許 null 的巢狀物件欄位：值為 null 時略過其他驗證，undefined 視為缺漏
export const NullableNested = (): PropertyDecorator => ValidateIf((_object: object, value: unknown) => value !== null)

// ---------- 共用 payload 片段 ----------

// payload 的圖片引用；alt／焦點為此用途的設定（選圖時預設帶入媒體的預設值，可覆寫），發布時固化進版本
export class ImageRefDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all', { message: '圖片必須從媒體庫選取' })
  mediaId!: string

  @ApiProperty({ maxLength: CONTENT_LIMITS.imageAlt, description: '替代文字；空字串時發布會帶入媒體的預設替代文字' })
  @IsString({ message: '替代文字必須是文字' })
  @MaxLength(CONTENT_LIMITS.imageAlt, { message: `替代文字不可超過 ${CONTENT_LIMITS.imageAlt} 字` })
  alt!: string

  @ApiProperty({ minimum: 0, maximum: 1, description: '焦點 X（0..1）' })
  @IsNumber({ allowNaN: false, allowInfinity: false }, { message: '焦點必須是 0 到 1 的數字' })
  @Min(0, { message: '焦點必須是 0 到 1 的數字' })
  @Max(1, { message: '焦點必須是 0 到 1 的數字' })
  focalX!: number

  @ApiProperty({ minimum: 0, maximum: 1, description: '焦點 Y（0..1）' })
  @IsNumber({ allowNaN: false, allowInfinity: false }, { message: '焦點必須是 0 到 1 的數字' })
  @Min(0, { message: '焦點必須是 0 到 1 的數字' })
  @Max(1, { message: '焦點必須是 0 到 1 的數字' })
  focalY!: number

  @ApiPropertyOptional({
    minimum: CONTENT_LIMITS.imageZoom.min,
    maximum: CONTENT_LIMITS.imageZoom.max,
    description: '放大倍率：1 為填滿版面框；大於 1 時以焦點為中心放大裁切。未填視為 1',
  })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false }, { message: `放大倍率必須是 ${CONTENT_LIMITS.imageZoom.min} 到 ${CONTENT_LIMITS.imageZoom.max} 的數字` })
  @Min(CONTENT_LIMITS.imageZoom.min, { message: `放大倍率必須是 ${CONTENT_LIMITS.imageZoom.min} 到 ${CONTENT_LIMITS.imageZoom.max} 的數字` })
  @Max(CONTENT_LIMITS.imageZoom.max, { message: `放大倍率必須是 ${CONTENT_LIMITS.imageZoom.min} 到 ${CONTENT_LIMITS.imageZoom.max} 的數字` })
  zoom?: number
}

// 行動按鈕或報名連結
export class ActionLinkDto {
  @ApiProperty({ maxLength: CONTENT_LIMITS.actionLabel })
  @IsString({ message: '按鈕文字必須是文字' })
  @MaxLength(CONTENT_LIMITS.actionLabel, { message: `按鈕文字不可超過 ${CONTENT_LIMITS.actionLabel} 字` })
  label!: string

  @ApiProperty({ maxLength: CONTENT_LIMITS.actionHref, description: '站內路徑（/ 開頭）、tel: 或 https 網址' })
  @IsActionHref()
  href!: string
}

// 單頁 SEO 覆寫；空字串表示由內容衍生
export class SeoDto {
  @ApiProperty({ maxLength: CONTENT_LIMITS.seoTitle, description: '空字串時由標題衍生' })
  @IsString({ message: 'SEO 標題必須是文字' })
  @MaxLength(CONTENT_LIMITS.seoTitle, { message: `SEO 標題不可超過 ${CONTENT_LIMITS.seoTitle} 字` })
  title!: string

  @ApiProperty({ maxLength: CONTENT_LIMITS.seoDescription, description: '空字串時由摘要衍生' })
  @IsString({ message: 'SEO 描述必須是文字' })
  @MaxLength(CONTENT_LIMITS.seoDescription, { message: `SEO 描述不可超過 ${CONTENT_LIMITS.seoDescription} 字` })
  description!: string

  @ApiProperty({ type: () => ImageRefDto, nullable: true, description: '分享圖；null 時用站台預設' })
  @NullableNested()
  @IsObject({ message: '分享圖格式不正確' })
  @ValidateNested()
  @Type(() => ImageRefDto)
  ogImage!: ImageRefDto | null
}

export class ContentUserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty()
  displayName!: string
}
