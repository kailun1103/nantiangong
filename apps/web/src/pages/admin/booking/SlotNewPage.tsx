import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { adminMeta } from '../../../lib/seo'
import { ApiError } from '../../../lib/api/errors'
import { taipeiToday } from '../../../lib/date'
import { useBookingServices } from '../../../hooks/admin/booking/useBookingServices'
import { useCreateSlot } from '../../../hooks/admin/booking/useSlots'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import QueryState from '../../../components/admin/ui/QueryState'
import { useToast } from '../../../components/admin/ui/useToast'
import { useUnsavedChangesPrompt } from '../../../components/admin/ui/useUnsavedChangesPrompt'
import SlotForm from '../../../components/admin/booking/SlotForm'
import { bookingErrorMessage } from '../../../components/admin/booking/bookingErrors'
import { emptySlotForm, mapSlotFieldErrors, toCreateSlotInput, type SlotFormErrors } from '../../../components/admin/booking/slotFormModel'
import { monthOf } from '../../../components/admin/booking/slotUtils'

export function meta() {
  return adminMeta('新增時段')
}

export default function SlotNewPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()
  const today = taipeiToday()
  const dateParam = params.get('date') ?? ''
  const initialDate = /^\d{4}-\d{2}-\d{2}$/.test(dateParam) && dateParam >= today ? dateParam : ''
  const services = useBookingServices()
  const create = useCreateSlot()
  const [dirty, setDirty] = useState(false)
  const [createdDate, setCreatedDate] = useState<string | null>(null)
  const [serverErrors, setServerErrors] = useState<SlotFormErrors>({})
  const [serverMessage, setServerMessage] = useState<string | undefined>()
  const { dialog } = useUnsavedChangesPrompt(dirty && createdDate === null)

  // 建立成功後回到該日的日曆（等提醒解除後再導向）
  useEffect(() => {
    if (!createdDate) return
    const month = monthOf(createdDate)
    void navigate(`/admin/slots?day=${createdDate}${month === monthOf(today) ? '' : `&month=${month}`}`)
  }, [createdDate, navigate, today])

  return (
    <>
      <AdminPageHeader
        title="新增時段"
        back={{ to: '/admin/slots', label: '回到時段設定' }}
        description="建立後民眾即可在官網預約（需服務已發布並開啟預約）。時段之間不能重疊，前後相接可以。"
      />
      <QueryState query={services} loadingLabel="正在載入服務…">
        {(list) => (
          <SlotForm
            initial={emptySlotForm(initialDate)}
            services={list}
            pending={create.isPending}
            serverErrors={serverErrors}
            serverMessage={serverMessage}
            submitLabel="建立時段"
            onDirtyChange={setDirty}
            secondary={
              <Link to="/admin/slots" className="btn btn-outline btn-sm">
                取消
              </Link>
            }
            onSubmit={(values) => {
              setServerErrors({})
              setServerMessage(undefined)
              create.mutate(toCreateSlotInput(values), {
                onSuccess: () => {
                  toast.success('已新增時段', `${values.date} ${values.start}–${values.end}`)
                  setCreatedDate(values.date)
                },
                onError: (error) => {
                  if (error instanceof ApiError && error.code === 'SLOT_OVERLAP') {
                    setServerErrors({ start: bookingErrorMessage(error) })
                    return
                  }
                  const mapped = error instanceof ApiError ? mapSlotFieldErrors(error.fieldErrors) : {}
                  if (Object.keys(mapped).length > 0) setServerErrors(mapped)
                  else setServerMessage(bookingErrorMessage(error))
                },
              })
            }}
          />
        )}
      </QueryState>
      {dialog}
    </>
  )
}
