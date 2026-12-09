import { Injectable } from '@nestjs/common'
import { generateSecureToken, sha256Hex } from '../../common/security/tokens'
import { PrismaService } from '../../database/prisma.service'
import type { TransactionClient } from '../../database/transactions'
import type { AuthTokenPurpose, MailDeliveryStatus } from '../../generated/prisma/enums'

// 邀請 24 小時、重設密碼 30 分鐘
export const INVITE_TOKEN_TTL_MS = 24 * 60 * 60 * 1000
export const PASSWORD_RESET_TOKEN_TTL_MS = 30 * 60 * 1000

const TOKEN_TTL_MS: Readonly<Record<AuthTokenPurpose, number>> = {
  INVITE: INVITE_TOKEN_TTL_MS,
  PASSWORD_RESET: PASSWORD_RESET_TOKEN_TTL_MS,
}

export interface IssuedToken {
  id: string
  // 明文 token 只在寄信時使用，不寫入資料庫或紀錄
  token: string
  expiresAt: Date
}

export interface ValidTokenRecord {
  id: string
  userId: string
  expiresAt: Date
}

// 一次性憑證：安全亂數、資料庫只存 SHA-256、單次使用、有期限；重發時撤銷同用途的舊憑證
@Injectable()
export class AccountTokensService {
  constructor(private readonly prisma: PrismaService) {}

  // 在交易內撤銷同用途尚未使用的舊憑證，再發一張新的
  async issue(
    tx: TransactionClient,
    input: { userId: string; purpose: AuthTokenPurpose; createdById: string | null; now?: Date },
  ): Promise<IssuedToken> {
    const now = input.now ?? new Date()
    await this.revokeActive(tx, input.userId, [input.purpose], now)
    const token = generateSecureToken()
    const expiresAt = new Date(now.getTime() + TOKEN_TTL_MS[input.purpose])
    const record = await tx.authToken.create({
      data: {
        userId: input.userId,
        purpose: input.purpose,
        tokenHash: sha256Hex(token),
        expiresAt,
        createdById: input.createdById,
        createdAt: now,
      },
      select: { id: true },
    })
    return { id: record.id, token, expiresAt }
  }

  // 撤銷尚未使用、尚未撤銷的憑證（停用帳號、改密碼、重發時）
  async revokeActive(
    tx: TransactionClient,
    userId: string,
    purposes: readonly AuthTokenPurpose[],
    now: Date = new Date(),
  ): Promise<number> {
    const result = await tx.authToken.updateMany({
      where: { userId, purpose: { in: [...purposes] }, usedAt: null, revokedAt: null },
      data: { revokedAt: now },
    })
    return result.count
  }

  // 查詢有效憑證（未使用、未撤銷、未過期）；格式不符、找不到或已失效一律回傳 null
  async findValid(
    token: string,
    purpose: AuthTokenPurpose,
    client: TransactionClient | PrismaService = this.prisma,
    now: Date = new Date(),
  ): Promise<ValidTokenRecord | null> {
    if (!isPlausibleToken(token)) return null
    const record = await client.authToken.findUnique({
      where: { tokenHash: sha256Hex(token) },
      select: { id: true, userId: true, purpose: true, expiresAt: true, usedAt: true, revokedAt: true },
    })
    if (
      record === null ||
      record.purpose !== purpose ||
      record.usedAt !== null ||
      record.revokedAt !== null ||
      record.expiresAt.getTime() <= now.getTime()
    ) {
      return null
    }
    return { id: record.id, userId: record.userId, expiresAt: record.expiresAt }
  }

  // 以條件式更新標記已使用；同時送出的兩個請求只有一個會成功（回傳 true）
  async consume(tx: TransactionClient, tokenId: string, now: Date = new Date()): Promise<boolean> {
    const result = await tx.authToken.updateMany({
      where: { id: tokenId, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    })
    return result.count === 1
  }

  // 寄信完成後回寫結果（交易外）
  async markDelivery(tokenId: string, status: MailDeliveryStatus, at: Date = new Date()): Promise<void> {
    await this.prisma.authToken.update({
      where: { id: tokenId },
      data: { deliveryStatus: status, deliveryAttemptedAt: at },
    })
  }
}

// generateSecureToken 產生 32 bytes base64url（43 字元）；明顯不符的輸入不查資料庫
function isPlausibleToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{32,128}$/.test(token)
}
