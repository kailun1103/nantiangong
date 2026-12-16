import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator'
import { PaginationQueryDto } from '../../../common/http/pagination.dto'
import { AdminRole, AdminStatus, MailDeliveryStatus } from '../../../generated/prisma/enums'
import { DISPLAY_NAME_MAX_LENGTH, transformDisplayName } from '../../auth/password-policy'

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value)
// 空字串查詢參數視為未提供
const emptyToUndefined = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? (value.trim() === '' ? undefined : value.trim()) : value

const ROLE_VALUES = Object.values(AdminRole)
const STATUS_VALUES = Object.values(AdminStatus)

export const ADMIN_USER_SORT_KEYS = ['createdAt', 'updatedAt', 'displayName', 'email'] as const
export type AdminUserSortKey = (typeof ADMIN_USER_SORT_KEYS)[number]

// 管理員可直接設定的帳號狀態；INVITED 只能由邀請產生
export const UPDATABLE_STATUS_VALUES = ['ACTIVE', 'DISABLED'] as const
export type UpdatableAdminStatus = (typeof UPDATABLE_STATUS_VALUES)[number]

export class AdminUserListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: '搜尋顯示名稱或電子郵件（部分符合）', maxLength: 100 })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString({ message: '搜尋文字格式不正確' })
  @MaxLength(100, { message: '搜尋文字請在 100 字以內' })
  q?: string

  @ApiPropertyOptional({ enum: AdminRole, enumName: 'AdminRole' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(ROLE_VALUES, { message: '角色不正確' })
  role?: AdminRole

  @ApiPropertyOptional({ enum: AdminStatus, enumName: 'AdminStatus' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(STATUS_VALUES, { message: '狀態不正確' })
  status?: AdminStatus

  @ApiPropertyOptional({ enum: ADMIN_USER_SORT_KEYS, description: '省略時依建立時間新到舊' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(ADMIN_USER_SORT_KEYS, { message: '排序欄位不正確' })
  sort?: AdminUserSortKey

  @ApiPropertyOptional({ enum: ['asc', 'desc'], description: '指定 sort 時預設 asc' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(['asc', 'desc'], { message: '排序方向不正確' })
  order?: 'asc' | 'desc'
}

export class InviteAdminUserDto {
  @ApiProperty({ format: 'email', maxLength: 254, example: 'staff@example.com' })
  @Transform(trim)
  @IsString({ message: '請輸入電子郵件' })
  @MaxLength(254, { message: '電子郵件過長' })
  @IsEmail({}, { message: '電子郵件格式不正確' })
  email!: string

  @ApiProperty({ minLength: 1, maxLength: DISPLAY_NAME_MAX_LENGTH })
  @Transform(transformDisplayName)
  @IsString({ message: '請輸入顯示名稱' })
  @MinLength(1, { message: '請輸入顯示名稱' })
  @MaxLength(DISPLAY_NAME_MAX_LENGTH, { message: `顯示名稱請在 ${DISPLAY_NAME_MAX_LENGTH} 字以內` })
  displayName!: string

  @ApiPropertyOptional({
    enum: AdminRole,
    enumName: 'AdminRole',
    description: '省略時為管理員（SUPERVISOR）。後台只有一種身分；ADMIN 是舊的一般管理員（不能發布），僅為相容保留',
  })
  @IsOptional()
  @IsIn(ROLE_VALUES, { message: '角色不正確' })
  role?: AdminRole
}

export class UpdateAdminUserDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: DISPLAY_NAME_MAX_LENGTH })
  @Transform(transformDisplayName)
  @IsOptional()
  @IsString({ message: '請輸入顯示名稱' })
  @MinLength(1, { message: '請輸入顯示名稱' })
  @MaxLength(DISPLAY_NAME_MAX_LENGTH, { message: `顯示名稱請在 ${DISPLAY_NAME_MAX_LENGTH} 字以內` })
  displayName?: string

  @ApiPropertyOptional({ enum: AdminRole, enumName: 'AdminRole' })
  @IsOptional()
  @IsIn(ROLE_VALUES, { message: '角色不正確' })
  role?: AdminRole

  @ApiPropertyOptional({
    enum: UPDATABLE_STATUS_VALUES,
    description: 'DISABLED 停用；ACTIVE 重新啟用（尚未設定密碼的帳號會回到 INVITED，需重新寄送邀請）',
  })
  @IsOptional()
  @IsIn(UPDATABLE_STATUS_VALUES, { message: '狀態只能是啟用或停用' })
  status?: UpdatableAdminStatus
}

export class AdminUserInvitationDto {
  @ApiProperty({ description: '邀請寄出（建立）時間', format: 'date-time' })
  createdAt!: string

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string

  @ApiProperty({ description: '是否已過期（過期需重新寄送）' })
  expired!: boolean

  @ApiProperty({ enum: MailDeliveryStatus, enumName: 'MailDeliveryStatus', description: 'PENDING 寄送中、SENT 已寄出、FAILED 寄送失敗' })
  deliveryStatus!: MailDeliveryStatus

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  deliveryAttemptedAt!: string | null
}

export class AdminUserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty({ format: 'email' })
  email!: string

  @ApiProperty()
  displayName!: string

  @ApiProperty({ enum: AdminRole, enumName: 'AdminRole' })
  role!: AdminRole

  @ApiProperty({ enum: AdminStatus, enumName: 'AdminStatus' })
  status!: AdminStatus

  @ApiProperty({ format: 'date-time' })
  createdAt!: string

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string

  @ApiProperty({
    type: () => AdminUserInvitationDto,
    nullable: true,
    description: '邀請中帳號目前有效（未使用、未撤銷）的邀請；沒有時為 null，需重新寄送',
  })
  invitation!: AdminUserInvitationDto | null
}
