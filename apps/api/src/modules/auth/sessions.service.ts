import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import type { TransactionClient } from '../../database/transactions'

// 撤銷帳號的所有登入：遞增 auth_version（AuthGuard 會拒絕舊 session），並刪除已存的 session 資料列。
// 停用、角色變更、密碼重設、登出所有裝置時呼叫；可在交易內呼叫以與其他變更一起提交。
@Injectable()
export class SessionsService {
  constructor(private readonly prisma: PrismaService) {}

  // 回傳新的 auth_version
  async revokeAllForUser(userId: string, tx?: TransactionClient): Promise<number> {
    const client = tx ?? this.prisma
    const updated = await client.adminUser.update({
      where: { id: userId },
      data: { authVersion: { increment: 1 } },
      select: { authVersion: true },
    })
    await client.$executeRaw`DELETE FROM "admin_sessions" WHERE "sess"->>'userId' = ${userId}`
    return updated.authVersion
  }
}
