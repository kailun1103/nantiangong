import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsInt, Max, Min } from 'class-validator'

export const DEFAULT_PAGE_SIZE = 20
export const MAX_PAGE_SIZE = 100

// 列表 query 的分頁參數；其他篩選 DTO 可 extends 此類別
export class PaginationQueryDto {
  @ApiPropertyOptional({ description: '頁碼，從 1 開始', minimum: 1, default: 1, type: 'integer' })
  @Type(() => Number)
  @IsInt({ message: '頁碼必須是整數' })
  @Min(1, { message: '頁碼至少為 1' })
  page: number = 1

  @ApiPropertyOptional({
    description: `每頁筆數，預設 ${DEFAULT_PAGE_SIZE}、上限 ${MAX_PAGE_SIZE}`,
    minimum: 1,
    maximum: MAX_PAGE_SIZE,
    default: DEFAULT_PAGE_SIZE,
    type: 'integer',
  })
  @Type(() => Number)
  @IsInt({ message: '每頁筆數必須是整數' })
  @Min(1, { message: '每頁筆數至少為 1' })
  @Max(MAX_PAGE_SIZE, { message: `每頁筆數不可超過 ${MAX_PAGE_SIZE}` })
  pageSize: number = DEFAULT_PAGE_SIZE
}

export class PaginationMetaDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  page!: number

  @ApiProperty({ type: 'integer', minimum: 1 })
  pageSize!: number

  @ApiProperty({ type: 'integer', minimum: 0 })
  total!: number
}

// 轉成 Prisma 的 skip／take；排序請另外指定穩定順序（例如 createdAt + id）
export function toSkipTake(query: Pick<PaginationQueryDto, 'page' | 'pageSize'>): { skip: number; take: number } {
  return { skip: (query.page - 1) * query.pageSize, take: query.pageSize }
}
