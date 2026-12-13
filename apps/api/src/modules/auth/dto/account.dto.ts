import { ApiProperty } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator'
import { PASSWORD_MAX_LENGTH } from '../auth.constants'
import {
  DISPLAY_NAME_MAX_LENGTH,
  NEW_PASSWORD_LENGTH_MESSAGE,
  NEW_PASSWORD_MAX_LENGTH,
  NEW_PASSWORD_MIN_LENGTH,
  transformDisplayName,
} from '../password-policy'

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value)

// 一次性 token 的長度上限；實際格式由 service 判斷，不符一律回 TOKEN_INVALID
const TOKEN_MAX_LENGTH = 256

export class ForgotPasswordDto {
  @ApiProperty({ format: 'email', maxLength: 254, example: 'admin@example.com' })
  @Transform(trim)
  @IsString({ message: '請輸入電子郵件' })
  @MaxLength(254, { message: '電子郵件過長' })
  @IsEmail({}, { message: '電子郵件格式不正確' })
  email!: string
}

export class ResetPasswordDto {
  @ApiProperty({ description: '重設密碼信件連結 #token= 後的值', maxLength: TOKEN_MAX_LENGTH })
  @IsString({ message: '連結無效' })
  @MinLength(1, { message: '連結無效' })
  @MaxLength(TOKEN_MAX_LENGTH, { message: '連結無效' })
  token!: string

  @ApiProperty({ minLength: NEW_PASSWORD_MIN_LENGTH, maxLength: NEW_PASSWORD_MAX_LENGTH, format: 'password' })
  @IsString({ message: '請輸入新密碼' })
  @MinLength(NEW_PASSWORD_MIN_LENGTH, { message: NEW_PASSWORD_LENGTH_MESSAGE })
  @MaxLength(NEW_PASSWORD_MAX_LENGTH, { message: NEW_PASSWORD_LENGTH_MESSAGE })
  newPassword!: string
}

export class AcceptInviteDto {
  @ApiProperty({ description: '邀請信件連結 #token= 後的值', maxLength: TOKEN_MAX_LENGTH })
  @IsString({ message: '連結無效' })
  @MinLength(1, { message: '連結無效' })
  @MaxLength(TOKEN_MAX_LENGTH, { message: '連結無效' })
  token!: string

  @ApiProperty({ minLength: NEW_PASSWORD_MIN_LENGTH, maxLength: NEW_PASSWORD_MAX_LENGTH, format: 'password' })
  @IsString({ message: '請輸入密碼' })
  @MinLength(NEW_PASSWORD_MIN_LENGTH, { message: NEW_PASSWORD_LENGTH_MESSAGE })
  @MaxLength(NEW_PASSWORD_MAX_LENGTH, { message: NEW_PASSWORD_LENGTH_MESSAGE })
  newPassword!: string
}

export class ChangePasswordDto {
  @ApiProperty({ minLength: 1, maxLength: PASSWORD_MAX_LENGTH, format: 'password' })
  @IsString({ message: '請輸入目前密碼' })
  @MinLength(1, { message: '請輸入目前密碼' })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: '目前密碼不正確' })
  currentPassword!: string

  @ApiProperty({ minLength: NEW_PASSWORD_MIN_LENGTH, maxLength: NEW_PASSWORD_MAX_LENGTH, format: 'password' })
  @IsString({ message: '請輸入新密碼' })
  @MinLength(NEW_PASSWORD_MIN_LENGTH, { message: NEW_PASSWORD_LENGTH_MESSAGE })
  @MaxLength(NEW_PASSWORD_MAX_LENGTH, { message: NEW_PASSWORD_LENGTH_MESSAGE })
  newPassword!: string
}

export class UpdateProfileDto {
  @ApiProperty({ minLength: 1, maxLength: DISPLAY_NAME_MAX_LENGTH })
  @Transform(transformDisplayName)
  @IsString({ message: '請輸入顯示名稱' })
  @MinLength(1, { message: '請輸入顯示名稱' })
  @MaxLength(DISPLAY_NAME_MAX_LENGTH, { message: `顯示名稱請在 ${DISPLAY_NAME_MAX_LENGTH} 字以內` })
  displayName!: string
}

export class AcceptedMessageDto {
  @ApiProperty({ description: '給使用者的中性說明，不透露帳號是否存在' })
  message!: string
}
