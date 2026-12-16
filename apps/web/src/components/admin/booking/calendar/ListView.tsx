import { Plus } from 'lucide-react'
import type { AdminSlot } from '../../../../hooks/admin/booking/types'
import { formatShortDay, remainLabel, slotTone, TONE_TEXT } from './daySummary'
import type { ListViewProps } from './types'

const HEADERS = ['日期時間', '服務', '已預約／名額', '剩餘', '內部說明']
const SELECTED_BG = 'bg-[#fbf3f1]'

/** 服務名稱整個不斷開，只在名稱之間換行 */
function ServiceNames({ slot }: { slot: AdminSlot }) {
  if (slot.services.length === 0) return <span className="text-ink-muted">—</span>
  const last = slot.services.length - 1
  return (
    <span>
      {slot.services.map((service, i) => (
        <span key={service.id} className="whitespace-nowrap">
          {service.name}
          {i < last ? '、' : ''}
        </span>
      ))}
    </span>
  )
}

/**
 * 列表檢視：這個月的時段依時間排列，一列一段；「編輯」在右側面板開啟。
 * sm 以上是表格（太窄時只在表格容器內橫向捲動）；更窄的手機改成上下排列的清單：
 * 第一行日期時間，第二行服務與名額，有內部說明時放第三行。兩種版面以 CSS 切換，隱藏的一份讀屏軟體不會讀到。
 */
export function ListView({ slots, selectedSlotId, onOpenSlot, onNewSlot }: ListViewProps) {
  const rows = [...slots].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))

  if (rows.length === 0) {
    return (
      <div className="border border-dashed border-line-strong bg-white px-4 py-8 text-center text-ink-soft">
        <p>這個月沒有時段。</p>
        <button type="button" onClick={onNewSlot} className="btn btn-primary btn-sm mt-3">
          <Plus size={16} aria-hidden="true" />
          新增時段
        </button>
      </div>
    )
  }

  const whenOf = (slot: AdminSlot) => `${formatShortDay(slot.date)} ${slot.startTime}–${slot.endTime}`
  const editButton = (slot: AdminSlot) => (
    <button type="button" onClick={() => onOpenSlot(slot.id, slot.date)} className="btn btn-outline btn-sm shrink-0">
      編輯<span className="sr-only"> {whenOf(slot)}</span>
    </button>
  )

  return (
    <>
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full min-w-[40rem] border-collapse border border-line bg-white text-left text-[0.9375rem]">
          <caption className="sr-only">時段列表</caption>
          <thead>
            <tr>
              {HEADERS.map((header) => (
                <th key={header} scope="col" className="border-b border-line bg-paper-2 px-2.5 py-2 font-medium whitespace-nowrap text-ink-soft">
                  {header}
                </th>
              ))}
              <th scope="col" className="border-b border-line bg-paper-2 px-2.5 py-2">
                <span className="sr-only">操作</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((slot) => {
              const tone = slotTone(slot)
              return (
                <tr key={slot.id} className={`align-top ${slot.id === selectedSlotId ? SELECTED_BG : 'hover:bg-paper-2/60'}`}>
                  <td className="border-b border-line px-2.5 py-2 whitespace-nowrap tabular-nums">{whenOf(slot)}</td>
                  <td className="border-b border-line px-2.5 py-2">
                    <ServiceNames slot={slot} />
                  </td>
                  <td className="border-b border-line px-2.5 py-2 whitespace-nowrap tabular-nums">
                    {slot.activeCount}／{slot.capacity}
                  </td>
                  <td className={`border-b border-line px-2.5 py-2 whitespace-nowrap ${TONE_TEXT[tone]}`}>{remainLabel(tone, slot.remaining)}</td>
                  <td className="border-b border-line px-2.5 py-2 break-words">
                    {slot.internalNote ? <span className="text-ink-soft">{slot.internalNote}</span> : <span className="text-ink-muted">—</span>}
                  </td>
                  <td className="border-b border-line px-2.5 py-1.5 text-right whitespace-nowrap">{editButton(slot)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <ul aria-label="時段列表" className="border border-line bg-white sm:hidden">
        {rows.map((slot) => {
          const tone = slotTone(slot)
          return (
            <li
              key={slot.id}
              className={`flex items-start justify-between gap-3 border-b border-line px-3 py-2.5 last:border-b-0 ${slot.id === selectedSlotId ? SELECTED_BG : ''}`}
            >
              <div className="min-w-0">
                <p className="font-medium tabular-nums">{whenOf(slot)}</p>
                <p className="mt-0.5 flex flex-wrap gap-x-3 text-[0.9375rem]">
                  <ServiceNames slot={slot} />
                  <span className="whitespace-nowrap tabular-nums">
                    已預約 {slot.activeCount}／{slot.capacity}
                  </span>
                  <span className={`whitespace-nowrap ${TONE_TEXT[tone]}`}>{remainLabel(tone, slot.remaining)}</span>
                </p>
                {slot.internalNote && <p className="mt-0.5 text-sm break-words text-ink-soft">{slot.internalNote}</p>}
              </div>
              {editButton(slot)}
            </li>
          )
        })}
      </ul>
    </>
  )
}
