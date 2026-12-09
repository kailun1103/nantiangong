import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module'
import { AdminBootstrapService } from './admin-bootstrap.service'
import { AdminUsersController } from './admin-users.controller'
import { AdminUsersService } from './admin-users.service'

// 帳號管理（邀請、角色／狀態、重送邀請、撤銷登入、最後主管保護）與第一位主管 bootstrap
@Module({
  imports: [AuthModule],
  controllers: [AdminUsersController],
  providers: [AdminUsersService, AdminBootstrapService],
  exports: [AdminBootstrapService],
})
export class AdminUsersModule {}
