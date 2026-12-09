import { ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsOptional, IsString, MaxLength } from 'class-validator'
import { MEDIA_CATEGORY_MAX } from '../media.constants'

// multipart 上傳的文字欄位（檔案欄位為 file）
export class UploadMediaDto {
  @ApiPropertyOptional({ maxLength: MEDIA_CATEGORY_MAX, description: '分類；省略或空字串時為「未分類」' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '分類格式不正確' })
  @MaxLength(MEDIA_CATEGORY_MAX, { message: `分類不可超過 ${MEDIA_CATEGORY_MAX} 字` })
  category?: string
}
