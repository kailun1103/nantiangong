import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { MessageCircle, Phone } from 'lucide-react'
import { getServiceBySlug } from '../data/services'
import { contact } from '../data/site'
import { usePageMeta } from '../hooks/usePageMeta'
import DoneScreen from '../components/appointment/DoneScreen'
import StepContact from '../components/appointment/StepContact'
import StepDateTime from '../components/appointment/StepDateTime'
import StepReview from '../components/appointment/StepReview'
import StepService from '../components/appointment/StepService'
import Stepper from '../components/appointment/Stepper'
import {
  EMPTY_FORM,
  STEPS,
  STEP_FIELDS,
  focusField,
  validateStep,
  type AppointmentData,
  type Errors,
  type FieldKey,
} from '../components/appointment/form'
import Notice from '../components/ui/Notice'
import PageHeader from '../components/ui/PageHeader'

const NOTICE = '線上預約功能建置中，目前僅提供操作展示。正式預約請透過官方 LINE 或電話聯繫。'

export default function AppointmentPage() {
  usePageMeta('線上預約', NOTICE)
  const [params] = useSearchParams()
  const preset = getServiceBySlug(params.get('service') ?? undefined)

  // 所有資料只放在元件 state：不送出、不寫入 localStorage / sessionStorage / cookie
  const [data, setData] = useState<AppointmentData>(() => ({ ...EMPTY_FORM, service: preset?.slug ?? '' }))
  const [errors, setErrors] = useState<Errors>({})
  const [step, setStep] = useState(0)
  const [done, setDone] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const shown = useRef({ step: 0, done: false })

  // 換步驟時，把焦點與畫面帶到表單頂端
  useEffect(() => {
    if (shown.current.step === step && shown.current.done === done) return
    shown.current = { step, done }
    const panel = panelRef.current
    if (!panel) return
    panel.focus({ preventScroll: true })
    const top = panel.getBoundingClientRect().top
    if (top < 80 || top > window.innerHeight * 0.6) panel.scrollIntoView({ block: 'start' })
  }, [step, done])

  const selectedService = getServiceBySlug(data.service)

  function update(key: FieldKey, value: string) {
    setData((d) => ({ ...d, [key]: value, ...(key === 'date' ? { time: '' } : {}) }))
    setErrors((e) => {
      if (!e[key] && !(key === 'date' && e.time)) return e
      const next = { ...e }
      delete next[key]
      if (key === 'date') delete next.time
      return next
    })
  }

  function goNext() {
    const errs = validateStep(step, data)
    setErrors(errs)
    const first = STEP_FIELDS[step].find((k) => errs[k])
    if (first) {
      requestAnimationFrame(() => focusField(first))
      return
    }
    setStep((s) => s + 1)
  }

  function goTo(target: number) {
    setErrors({})
    setStep(target)
  }

  function finish() {
    setData(EMPTY_FORM)
    setDone(true)
  }

  function restart() {
    setData(EMPTY_FORM)
    setErrors({})
    setStep(0)
    setDone(false)
  }

  const isLast = step === STEPS.length - 1

  return (
    <>
      <PageHeader title="線上預約" description="依照步驟選擇服務、日期與時段，先體驗預約流程。">
        <Notice className="mt-8 max-w-2xl">
          <p className="font-medium text-ink">{NOTICE}</p>
          <div className="mt-2 flex flex-wrap gap-x-6">
            <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="text-link">
              LINE 諮詢
            </a>
            <a href={contact.phoneHref} className="text-link">
              撥打電話 {contact.phoneDisplay}
            </a>
          </div>
        </Notice>
      </PageHeader>

      <section aria-label="預約流程展示" className="wrap grid grid-cols-1 gap-12 pb-24 md:pb-28 lg:grid-cols-12 lg:gap-16">
        <div ref={panelRef} tabIndex={-1} className="min-w-0 scroll-mt-28 outline-none lg:col-span-8">
          {done ? (
            <DoneScreen onRestart={restart} />
          ) : (
            <form noValidate onSubmit={(e) => e.preventDefault()} aria-label={`預約流程展示，第 ${step + 1} 步：${STEPS[step]}`}>
              <Stepper current={step} />
              <div key={step} className="step-enter mt-10">
                {step === 0 && (
                  <StepService
                    value={data.service}
                    preselected={Boolean(preset) && data.service === preset?.slug}
                    error={errors.service}
                    onChange={(v) => update('service', v)}
                  />
                )}
                {step === 1 && (
                  <StepDateTime
                    date={data.date}
                    time={data.time}
                    specialDateOnly={Boolean(selectedService?.specialDateOnly)}
                    errors={{ date: errors.date, time: errors.time }}
                    onDate={(v) => update('date', v)}
                    onTime={(v) => update('time', v)}
                  />
                )}
                {step === 2 && <StepContact data={data} errors={errors} onChange={update} />}
                {step === 3 && <StepReview data={data} onEdit={goTo} />}
              </div>

              <div className="mt-12 flex flex-col-reverse gap-3 border-t border-line pt-8 sm:flex-row sm:items-center sm:justify-between">
                {step > 0 ? (
                  <button type="button" onClick={() => goTo(step - 1)} className="btn btn-outline">
                    上一步
                  </button>
                ) : selectedService ? (
                  <p className="text-ink-soft" aria-live="polite">
                    已選：<span className="font-medium text-ink">{selectedService.name}</span>
                  </p>
                ) : (
                  <span className="hidden sm:block" />
                )}
                {isLast ? (
                  <button type="button" onClick={finish} className="btn btn-primary">
                    完成流程展示
                  </button>
                ) : (
                  <button type="button" onClick={goNext} className="btn btn-primary">
                    下一步
                  </button>
                )}
              </div>
            </form>
          )}
        </div>

        <aside aria-labelledby="formal-booking" className="hidden lg:col-span-4 lg:block">
          <div className="sticky top-32 bg-paper-2 p-8">
            <h2 id="formal-booking" className="text-xl tracking-[0.1em]">
              正式預約
            </h2>
            <p className="mt-3 text-ink-soft">請透過官方 LINE 或電話與本宮聯繫，可一併詢問服務內容、日期與費用。</p>
            <div className="mt-6 flex flex-col gap-3">
              <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
                <MessageCircle size={19} aria-hidden="true" />
                LINE 諮詢
              </a>
              <a href={contact.phoneHref} className="btn btn-outline">
                <Phone size={18} aria-hidden="true" />
                {contact.phoneDisplay}
              </a>
            </div>
          </div>
        </aside>
      </section>
    </>
  )
}
