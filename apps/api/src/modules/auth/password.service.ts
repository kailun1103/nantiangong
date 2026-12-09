import { Injectable } from '@nestjs/common'
import * as argon2 from 'argon2'
import { generateSecureToken } from '../../common/security/tokens'

// OWASP Password Storage Cheat Sheet 建議的 Argon2id 設定：m=19 MiB、t=2、p=1
export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const

// 密碼雜湊與驗證。帳號模組設定／重設密碼時使用 hash()，登入使用 verify()
@Injectable()
export class PasswordService {
  private dummyHash: Promise<string> | undefined

  hash(password: string): Promise<string> {
    return argon2.hash(password, ARGON2_OPTIONS)
  }

  verify(passwordHash: string, password: string): Promise<boolean> {
    return argon2.verify(passwordHash, password)
  }

  // 帳號不存在或沒有密碼時，仍對隨機 hash 做一次驗證，讓回應時間與真實帳號一致
  async verifyAgainstDummy(password: string): Promise<void> {
    this.dummyHash ??= this.hash(generateSecureToken())
    await argon2.verify(await this.dummyHash, password)
  }

  // 參數升級後，登入成功時可重新雜湊
  needsRehash(passwordHash: string): boolean {
    return argon2.needsRehash(passwordHash, ARGON2_OPTIONS)
  }
}
