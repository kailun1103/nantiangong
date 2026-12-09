import { route, type RouteConfigEntry } from '@react-router/dev/routes'

/*
 * accounts 領域路由（路徑相對於 /admin，檔案路徑相對於 src）。
 * 本領域可自行在此增加子路由；guestRoutes 不經登入閘門，adminRoutes 在登入閘門與後台外框內。
 */

export const guestRoutes: RouteConfigEntry[] = [
  route('login', 'pages/admin/accounts/LoginPage.tsx'),
  route('forgot-password', 'pages/admin/accounts/ForgotPasswordPage.tsx'),
  route('reset-password', 'pages/admin/accounts/ResetPasswordPage.tsx'),
  route('accept-invite', 'pages/admin/accounts/AcceptInvitePage.tsx'),
]

export const adminRoutes: RouteConfigEntry[] = [
  route('users', 'pages/admin/accounts/UsersPage.tsx'),
  route('profile', 'pages/admin/accounts/ProfilePage.tsx'),
]
