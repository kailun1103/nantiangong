import { index, route, type RouteConfigEntry } from '@react-router/dev/routes'

/* booking 領域路由（路徑相對於 /admin，檔案路徑相對於 src）；本領域可自行增加子路由 */

export const adminRoutes: RouteConfigEntry[] = [
  index('pages/admin/booking/OverviewPage.tsx'),
  route('appointments', 'pages/admin/booking/AppointmentsPage.tsx'),
  route('appointments/:id', 'pages/admin/booking/AppointmentDetailPage.tsx'),
  route('slots', 'pages/admin/booking/SlotsPage.tsx'),
  route('slots/new', 'pages/admin/booking/SlotNewPage.tsx'),
  route('slots/:id', 'pages/admin/booking/SlotDetailPage.tsx'),
  route('booking-services', 'pages/admin/booking/BookingServicesPage.tsx'),
  route('booking-services/:id', 'pages/admin/booking/BookingServiceDetailPage.tsx'),
]
