import { ApiProperty } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator'
import { AdminRole } from '../../../generated/prisma/enums'
import { PASSWORD_MAX_LENGTH } from '../auth.constants'

export class LoginDto {
  @ApiProperty({ format: 'email', maxLength: 254, example: 'admin@example.com' })
  // 去除貼上時常見的前後空白；大小寫與 Unicode 正規化在 service 以 normalizeEmail 處理
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '請輸入電子郵件' })
  @MaxLength(254, { message: '電子郵件過長' })
  @IsEmail({}, { message: '電子郵件格式不正確' })
  email!: string

  @ApiProperty({ minLength: 1, maxLength: PASSWORD_MAX_LENGTH, format: 'password' })
  @IsString({ message: '請輸入密碼' })
  @MinLength(1, { message: '請輸入密碼' })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: '密碼過長' })
  password!: string
}

export class CsrfTokenDto {
  @ApiProperty({ description: '變更請求需放在 X-CSRF-Token 標頭' })
  token!: string
}

export class AuthUserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty({ format: 'email' })
  email!: string

  @ApiProperty()
  displayName!: string

  @ApiProperty({ enum: AdminRole, enumName: 'AdminRole' })
  role!: AdminRole
}

export class LoginResultDto {
  @ApiProperty({ type: () => AuthUserDto })
  user!: AuthUserDto

  @ApiProperty({ description: '登入後重新產生的 CSRF token，之後的變更請求改用此值' })
  csrfToken!: string
}
