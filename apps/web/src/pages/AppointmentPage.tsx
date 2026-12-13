import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { LoaderCircle, RefreshCw } from 'lucide-react'
import type { Route } from './+types/AppointmentPage'
import { APPOINTMENT_DESCRIPTION } from '../data/appointment'
import { useHydrated } from '../hooks/useHydrated'
import { ApiError, NetworkError, getErrorMessage } from '../lib/api/errors'
import { pageMeta } from '../lib/seo'
import {
  createAppointment,
  fetchBookableServices,
  fetchSlots,
  isServiceUnavailable,
  publicBookingKeys,
  type AppointmentReceipt,
  type BookableService,
  type SlotOption,
} from '../components/appointment/api'
import { loadBookableServices } from '../components/appointment/api.server'
import ContactFallback from '../components/appointment/ContactFallback'
import DoneScreen from '../components/appointment/DoneScreen'
import StepContact from '../components/appointment/StepContact'
import StepDateTime from '../components/appointment/StepDateTime'
import StepReview from '../components/appointment/StepReview'
import StepService from '../components/appointment/StepService'
import Stepper from '../components/appointment/Stepper'
import {
  EMPTY_DRAFT,
  STEPS,
  firstErrorField,
  focusField,
  keepAvailableRange,
  mapApiFieldErrors,
  nextSubmissionKey,
  reconcileSelection,
  selectedRange,
  stepOfField,
  toPayload,
  validateStep,
  type AppointmentDraft,
  type AppointmentPayload,
  type ContactKey,
  type Errors,
  type SubmissionKey,
} from '../components/appointment/form'
import Notice from '../components/ui/Notice'
import PageHeader from '../components/ui/PageHeader'

/** SSR 先取得可預約服務（取不到時為 null，改由瀏覽器端查詢）；時段與名額仍在瀏覽器端即時查詢 */
export async function loader() {
  return { services: await loadBookableServices() }
}

export function meta({ location, matches }: Route.MetaArgs) {
  return pageMeta({ title: '線上預約', description: APPOINTMENT_DESCRIPTION, pathname: location.pathname, matches })
}

/** 送出失敗但留在確認步驟時的訊息 */
interface SubmitProblem {
  message: string
  /** 網路或伺服器暫時失敗：再送一次會沿用同一個防重 key */
  retryable: boolean
}

function createKey(): string {
  return crypto.randomUUID()
}

/**
 * 捲到表單頂端時表單停在離畫面頂端多遠：表單的 scroll-margin-top 加上 html 的 scroll-padding-top（含官網頁首）。
 * 一般約 7rem；頁首較高時（例如加到主畫面的 iPhone 多了瀏海安全區）會更低，停在頁首正下方。讀不到時以 7rem 計。
 */
function scrollStopOf(element: HTMLElement): number {
  const margin = parseFloat(getComputedStyle(element).scrollMarginTop) || 0
  const padding = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0
  return margin + padding || 112
}

/*
 * 本頁的查詢與送出一律實際發出請求（networkMode 'always'）。
 * TanStack Query 預設在瀏覽器回報離線時暫停請求：按「下一步／送出申請」會一直轉圈、沒有任何提示，
 * 恢復連線後又自動送出。改成直接發出，離線時立即得到 NetworkError，由本頁顯示「網路連線中斷」並讓使用者自行重送（沿用同一個防重 key）。
 */
const NETWORK_MODE = 'always'

export default function AppointmentPage({ loaderData }: Route.ComponentProps) {
  const [params] = useSearchParams()
  const presetSlug = params.get('service') ?? ''
  const queryClient = useQueryClient()
  const hydrated = useHydrated()

  // 所有資料只放在元件 state：不寫入 localStorage／sessionStorage／cookie，送出成功即清除
  const [draft, setDraft] = useState<AppointmentDraft>(EMPTY_DRAFT)
  /** 使用者是否已自行選過服務；未選過時沿用網址 ?service= 的預選 */
  const [serviceTouched, setServiceTouched] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [step, setStep] = useState(0)
  const [checking, setChecking] = useState(false)
  const [problem, setProblem] = useState<SubmitProblem | null>(null)
  const [receipt, setReceipt] = useState<AppointmentReceipt | null>(null)
  const submissionKey = useRef<SubmissionKey | null>(null)
  const submitting = useRef(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const problemRef = useRef<HTMLDivElement>(null)
  const shown = useRef({ step: 0, done: false })

  const servicesQuery = useQuery({
    queryKey: publicBookingKeys.services,
    queryFn: ({ signal }) => fetchBookableServices(signal),
    // SSR 取得的清單直接作為初始資料，hydration 與伺服器輸出一致；下一步與送出前仍會重新檢查
    initialData: loaderData.services ?? undefined,
    staleTime: 60_000,
    networkMode: NETWORK_MODE,
  })
  const services = servicesQuery.data
  const preset = presetSlug ? services?.find((s) => s.slug === presetSlug) : undefined
  const serviceId = serviceTouched || draft.serviceId ? draft.serviceId : (preset?.serviceId ?? '')
  const selectedService = services?.find((s) => s.serviceId === serviceId)
  /** 服務可從一個時段起連續預約多個時段；不可時長度一律視為 1（服務設定改變時也不會帶著舊的長度送出） */
  const allowMultiSlot = Boolean(selectedService?.allowMultiSlot)
  const current: AppointmentDraft = { ...draft, serviceId, slotCount: allowMultiSlot ? draft.slotCount : 1 }

  const slotsQuery = useQuery({
    queryKey: publicBookingKeys.slots(serviceId),
    queryFn: ({ signal }) => fetchSlots(serviceId, signal),
    enabled: Boolean(serviceId) && step >= 1 && !receipt,
    staleTime: 15_000,
    networkMode: NETWORK_MODE,
  })
  const selectedSlots = slotsQuery.data ? selectedRange(slotsQuery.data, current.slotId, current.slotCount) : undefined

  const submitMutation = useMutation({
    mutationFn: ({ payload, key }: { payload: AppointmentPayload; key: string }) => createAppointment(payload, key),
    networkMode: NETWORK_MODE,
  })
  const busy = checking || submitMutation.isPending

  /*
   * 換步驟或完成時，焦點移到該步驟的標題（h2，tabIndex=-1），螢幕閱讀器會念出新步驟的標題；
   * 沒有標題時（例如服務清單載入中）退回整個外框。
   * 表單頂端高於停點（可能被頁首蓋住）或太靠下時，捲到停點，讓步驟列與標題都在頁首下方看得到。
   * 帶回某一步並顯示錯誤時（showErrors），之後才把焦點移到第一個錯誤欄位，不會被這裡蓋掉。
   */
  const done = receipt !== null
  useEffect(() => {
    if (shown.current.step === step && shown.current.done === done) return
    shown.current = { step, done }
    const panel = panelRef.current
    if (!panel) return
    const target = panel.querySelector<HTMLElement>('h2[tabindex="-1"]') ?? panel
    target.focus({ preventScroll: true })
    const top = panel.getBoundingClientRect().top
    // 容許 1px 誤差（小數點像素），避免已在停點時還捲動
    if (top >= scrollStopOf(panel) - 1 && top <= window.innerHeight * 0.6) return
    /*
     * 捲動期間暫停瀏覽器的 scroll anchoring（Chromium 與 Safari 27 起都有）：新步驟的內容常在平滑捲動剛開始時才載入
     * （例如第 2 步的日期與時段清單），表單變高。Safari 會為了「保持畫面位置」把畫面往下移，並中斷這次平滑捲動，
     * 表單停在畫面上方外面。捲完後（平滑捲動不到 1 秒）恢復，之後內容變動時仍由瀏覽器保持畫面位置。
     */
    const root = document.documentElement
    root.style.overflowAnchor = 'none'
    const timer = window.setTimeout(() => {
      root.style.overflowAnchor = ''
    }, 1000)
    panel.scrollIntoView({ block: 'start' })
    return () => {
      window.clearTimeout(timer)
      root.style.overflowAnchor = ''
    }
  }, [step, done])

  /*
   * 第一步的服務選項由伺服器先畫出，React 接手（hydration）前就能點選。接手後重新 render 會以 state 為準
   * 把選取清掉，所以在接手的同一次 commit 先讀回畫面上已選的服務；只在第一次 commit 做一次。
   */
  const earlyPickRead = useRef(false)
  useLayoutEffect(() => {
    if (earlyPickRead.current) return
    earlyPickRead.current = true
    const picked = formRef.current?.querySelector<HTMLInputElement>('input[name="service"]:checked')
    if (picked && picked.value !== serviceId) changeService(picked.value)
  })

  function clearErrors(...keys: (keyof Errors)[]) {
    setErrors((e) => {
      if (!keys.some((k) => e[k])) return e
      const next = { ...e }
      for (const k of keys) delete next[k]
      return next
    })
  }

  function showErrors(next: Errors, targetStep?: number) {
    setErrors(next)
    const first = firstErrorField(next)
    if (!first) return
    if (targetStep !== undefined) setStep(targetStep)
    // 等畫面換到該步驟後再聚焦
    requestAnimationFrame(() => requestAnimationFrame(() => focusField(first)))
  }

  function changeService(nextId: string) {
    const cached = queryClient.getQueryData<SlotOption[]>(publicBookingKeys.slots(nextId))
    const nextAllowsMultiSlot = Boolean(services?.find((s) => s.serviceId === nextId)?.allowMultiSlot)
    setServiceTouched(true)
    setDraft((d) => ({ ...d, serviceId: nextId, ...reconcileSelection(d, cached, nextAllowsMultiSlot) }))
    clearErrors('service', 'date', 'time')
    setProblem(null)
  }

  // 改日期或開始時段時，預約長度回到 1
  function changeDate(date: string) {
    setDraft((d) => ({ ...d, serviceId, date, slotId: '', slotCount: 1 }))
    clearErrors('date', 'time')
  }

  function changeSlot(slotId: string) {
    setDraft((d) => ({ ...d, serviceId, slotId, slotCount: 1 }))
    clearErrors('time')
  }

  function changeSlotCount(slotCount: number) {
    setDraft((d) => ({ ...d, serviceId, slotCount }))
    clearErrors('time')
  }

  function changeContact(key: ContactKey, value: string) {
    setDraft((d) => ({ ...d, serviceId, [key]: value }))
    clearErrors(key)
  }

  /** 重新取得服務清單；失敗時回 undefined */
  async function recheckServices(): Promise<BookableService[] | undefined> {
    const result = await servicesQuery.refetch()
    return result.isError ? undefined : result.data
  }

  async function recheckSlots(): Promise<SlotOption[] | undefined> {
    if (!serviceId) return undefined
    const result = await queryClient.fetchQuery({
      queryKey: publicBookingKeys.slots(serviceId),
      queryFn: ({ signal }) => fetchSlots(serviceId, signal),
      staleTime: 0,
      networkMode: NETWORK_MODE,
    })
    return result
  }

  async function goNext() {
    if (busy) return
    setProblem(null)
    // 選服務、選時段後，以最新資料重新檢查（名額可能已被其他人用完）
    setChecking(step <= 1)
    try {
      const context: { services?: BookableService[]; slots?: SlotOption[] } = {}
      if (step === 0) {
        context.services = await recheckServices()
        if (!context.services) {
          setProblem({ message: '暫時無法確認服務是否開放預約，請稍後再試。', retryable: true })
          return
        }
      }
      if (step === 1) context.slots = await recheckSlots()
      const stepErrors = validateStep(step, current, context)
      if (firstErrorField(stepErrors)) {
        showErrors(stepErrors)
        return
      }
      setDraft(current)
      setErrors({})
      setStep((s) => s + 1)
    } catch (error) {
      if (isServiceUnavailable(error)) {
        serviceUnavailable()
        return
      }
      setProblem({ message: `暫時無法確認最新名額。${getErrorMessage(error)}`, retryable: true })
    } finally {
      setChecking(false)
    }
  }

  function goTo(target: number) {
    if (busy) return
    setErrors({})
    setProblem(null)
    setStep(target)
  }

  function reportProblem(next: SubmitProblem) {
    setProblem(next)
    requestAnimationFrame(() => problemRef.current?.focus())
  }

  /** 服務已暫停線上預約：帶回第一步改選服務，聯絡資料保留 */
  function serviceUnavailable() {
    setDraft((d) => ({ ...d, serviceId: '', date: '', slotId: '', slotCount: 1 }))
    setServiceTouched(true)
    setProblem(null)
    void queryClient.invalidateQueries({ queryKey: publicBookingKeys.services })
    showErrors({ service: '這項服務目前暫停線上預約，請改選其他服務或聯繫本宮；已填寫的聯絡資料會保留。' }, 0)
  }

  /**
   * 名額已滿或時段關閉：帶回時段步驟並保留聯絡資料。
   * 連續多個時段時，伺服器不會說是哪一個時段出問題：先查最新時段，起始時段仍可預約就保留，
   * 長度縮短到仍可連續預約的範圍，並說明是哪個時段不能預約；查不到或看不出問題時，與單一時段相同，清除所選時段。
   */
  async function backToSlots(message: string) {
    if (current.slotCount > 1) {
      setChecking(true)
      try {
        const fresh = await recheckSlots()
        const precise = fresh ? validateStep(1, current, { slots: fresh }).time : undefined
        if (fresh && precise) {
          setDraft((d) => ({ ...d, serviceId, ...keepAvailableRange(d, fresh, true) }))
          showErrors({ time: `${precise}；聯絡資料已為您保留。` }, 1)
          return
        }
      } catch {
        // 查不到最新時段：改為清除所選時段，回到時段步驟後會重新查詢
      } finally {
        setChecking(false)
      }
    }
    setDraft((d) => ({ ...d, serviceId, slotId: '', slotCount: 1 }))
    void queryClient.invalidateQueries({ queryKey: publicBookingKeys.slots(serviceId) })
    showErrors({ time: message }, 1)
  }

  async function handleSubmitError(error: unknown) {
    if (error instanceof ApiError) {
      switch (error.code) {
        case 'SLOT_FULL':
          await backToSlots('您選的時段剛剛被預約了，請改選其他時段；聯絡資料已為您保留。')
          return
        case 'SLOT_CLOSED':
          await backToSlots('您選的時段已暫停受理，請改選其他時段；聯絡資料已為您保留。')
          return
        case 'SERVICE_UNAVAILABLE':
          serviceUnavailable()
          return
        case 'VALIDATION_ERROR': {
          // 連續時段數不被接受（例如服務剛關閉連續預約）：重新取得服務設定
          if ('slotCount' in error.fieldErrors) void queryClient.invalidateQueries({ queryKey: publicBookingKeys.services })
          const fieldErrors = mapApiFieldErrors(error.fieldErrors)
          const first = firstErrorField(fieldErrors)
          if (first) {
            showErrors(fieldErrors, stepOfField(first))
            return
          }
          break
        }
        case 'IDEMPOTENCY_CONFLICT':
          // 同一個 key 對應到不同內容：換新 key，請使用者確認後再送一次
          submissionKey.current = null
          reportProblem({ message: '申請內容與先前送出的不一致，請確認資料後再按一次「送出申請」。', retryable: false })
          return
        case 'RATE_LIMITED':
          // 限流窗口由伺服器設定（預設 10 分鐘），不寫死等待時間
          reportProblem({ message: '送出次數太頻繁，請稍候幾分鐘再試；資料仍保留在畫面上。', retryable: true })
          return
      }
      if (error.status >= 500) {
        reportProblem({
          message: `${error.message} 資料仍保留在畫面上，可再按一次送出；系統會辨識為同一筆申請，不會重複預約。`,
          retryable: true,
        })
        return
      }
      reportProblem({ message: error.message, retryable: false })
      return
    }
    if (error instanceof NetworkError) {
      reportProblem({
        message: '網路連線中斷，申請可能尚未送達。資料仍保留在畫面上，請確認網路後再按一次送出；系統會辨識為同一筆申請，不會重複預約。',
        retryable: true,
      })
      return
    }
    reportProblem({ message: getErrorMessage(error), retryable: true })
  }

  async function submit() {
    // 以 ref 同步鎖定，避免連點在 state 更新前送出兩次
    if (submitting.current || busy) return
    submitting.current = true
    setProblem(null)
    try {
      // 送出前再確認服務與時段（後端交易仍是最終判斷）
      let fresh: [BookableService[] | undefined, SlotOption[] | undefined]
      setChecking(true)
      try {
        fresh = await Promise.all([recheckServices(), recheckSlots()])
      } catch (error) {
        if (isServiceUnavailable(error)) {
          serviceUnavailable()
          return
        }
        reportProblem({ message: `暫時無法確認最新名額，申請尚未送出。${getErrorMessage(error)}`, retryable: true })
        return
      } finally {
        setChecking(false)
      }
      const [freshServices, freshSlots] = fresh
      if (freshServices) {
        const serviceErrors = validateStep(0, current, { services: freshServices })
        if (firstErrorField(serviceErrors)) {
          showErrors(serviceErrors, 0)
          return
        }
      }
      // 以最新的服務設定判斷能否連續預約多個時段
      const freshService = freshServices?.find((s) => s.serviceId === serviceId)
      const multiSlot = freshService ? freshService.allowMultiSlot : allowMultiSlot
      const slotErrors = validateStep(1, current, { slots: freshSlots, allowMultiSlot: multiSlot })
      if (firstErrorField(slotErrors)) {
        // 起始時段已不能預約就清除；仍可預約（連續時段中後面的時段出問題）就保留並縮短長度
        setDraft((d) => ({ ...d, serviceId, ...keepAvailableRange(d, freshSlots, multiSlot) }))
        showErrors(slotErrors, 1)
        return
      }
      const contactErrors = validateStep(2, current)
      if (firstErrorField(contactErrors)) {
        showErrors(contactErrors, 2)
        return
      }

      const payload = toPayload(current)
      const key = nextSubmissionKey(submissionKey.current, payload, createKey)
      submissionKey.current = key
      let result: AppointmentReceipt
      try {
        result = await submitMutation.mutateAsync({ payload, key: key.key })
      } catch (error) {
        await handleSubmitError(error)
        return
      }

      // 成功：清除表單中的個人資料與防重 key，只留下回執
      submissionKey.current = null
      setDraft(EMPTY_DRAFT)
      setErrors({})
      setReceipt(result)
      void queryClient.invalidateQueries({ queryKey: ['public', 'booking', 'slots'] })
    } finally {
      submitting.current = false
    }
  }

  function restart() {
    submitMutation.reset()
    submissionKey.current = null
    setDraft(EMPTY_DRAFT)
    setServiceTouched(true)
    setErrors({})
    setProblem(null)
    setReceipt(null)
    setStep(0)
  }

  const isLast = step === STEPS.length - 1
  const noServices = services !== undefined && services.length === 0
  const presetUnavailable = Boolean(presetSlug) && services !== undefined && !preset && !serviceTouched

  function renderStep() {
    if (step === 0) {
      if (!services) {
        return servicesQuery.isError ? (
          <div className="space-y-6">
            <h2 tabIndex={-1} className="font-serif text-[1.625rem] tracking-[0.1em] outline-none">
              選擇服務項目
            </h2>
            <div role="alert" className="space-y-4">
              <p className="text-vermilion">暫時無法取得服務項目。{getErrorMessage(servicesQuery.error)}</p>
              <button type="button" onClick={() => void servicesQuery.refetch()} className="btn btn-outline">
                <RefreshCw size={18} aria-hidden="true" />
                重新載入
              </button>
            </div>
            <ContactFallback title="也可以直接聯繫本宮" />
          </div>
        ) : (
          <p role="status" className="flex items-center gap-3 text-ink-muted">
            <LoaderCircle size={20} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            正在載入服務項目…
          </p>
        )
      }
      return (
        <>
          {presetUnavailable && (
            <Notice className="mb-6">您剛才瀏覽的服務目前未開放線上預約，可改選其他服務，或透過 LINE、電話詢問。</Notice>
          )}
          <StepService
            services={services}
            value={serviceId}
            preselected={Boolean(preset) && !serviceTouched && serviceId === preset?.serviceId}
            error={errors.service}
            onChange={changeService}
          />
        </>
      )
    }
    if (step === 1) {
      return (
        <StepDateTime
          slots={slotsQuery.data}
          refreshing={slotsQuery.isFetching && slotsQuery.data !== undefined}
          error={slotsQuery.error}
          onRetry={() => void slotsQuery.refetch()}
          onChooseService={serviceUnavailable}
          specialDateOnly={Boolean(selectedService?.specialDateOnly)}
          allowMultiSlot={allowMultiSlot}
          date={current.date}
          slotId={current.slotId}
          slotCount={current.slotCount}
          errors={{ date: errors.date, time: errors.time }}
          onDate={changeDate}
          onSlot={changeSlot}
          onSlotCount={changeSlotCount}
        />
      )
    }
    if (step === 2) return <StepContact data={current} errors={errors} onChange={changeContact} />
    return <StepReview data={current} service={selectedService} slots={selectedSlots} locked={busy} onEdit={goTo} />
  }

  const hideActions = step === 0 && (!services || noServices)

  return (
    <>
      <PageHeader title="線上預約" description="選擇服務、日期與時段並留下聯絡方式，送出後由宮方人工確認。" />

      <section aria-label="線上預約" className="wrap grid grid-cols-1 gap-12 pb-24 md:pb-28 lg:grid-cols-12 lg:gap-16">
        {/*
         * 換步驟時表單停在離畫面頂端 7rem：html 的 scroll-padding-top 已含官網頁首（--scroll-top-offset，見 index.css），
         * 這裡只補差額（與 section[id] 的寫法相同）；頁首比 7rem 還高時差額取 0，表單停在頁首正下方。
         */}
        <div
          ref={panelRef}
          tabIndex={-1}
          className="min-w-0 scroll-mt-[max(0px,calc(7rem_-_var(--scroll-top-offset,0px)))] outline-none lg:col-span-8"
        >
          {receipt ? (
            <DoneScreen receipt={receipt} onRestart={restart} />
          ) : (
            <form
              ref={formRef}
              noValidate
              onSubmit={(e) => {
                e.preventDefault()
                if (isLast) void submit()
                else void goNext()
              }}
              aria-label={`線上預約，第 ${step + 1} 步：${STEPS[step]}`}
              aria-busy={busy}
            >
              <Stepper current={step} />
              <div key={step} className="step-enter mt-10">
                {renderStep()}
              </div>

              {problem && (
                <div
                  ref={problemRef}
                  tabIndex={-1}
                  role="alert"
                  className="mt-8 border-l-2 border-vermilion bg-[#fbf0ee] px-5 py-4 text-ink-soft outline-none"
                >
                  <p>{problem.message}</p>
                  {problem.retryable && isLast && <p className="mt-1 text-[0.9375rem] text-ink-muted">若多次失敗，請改以 LINE 或電話聯繫本宮。</p>}
                </div>
              )}

              {!hideActions && (
                <div className="mt-12 flex flex-col-reverse gap-3 border-t border-line pt-8 sm:flex-row sm:items-center sm:justify-between">
                  {step > 0 ? (
                    <button type="button" onClick={() => goTo(step - 1)} disabled={busy} className="btn btn-outline">
                      上一步
                    </button>
                  ) : selectedService ? (
                    <p className="text-ink-soft" aria-live="polite">
                      已選：<span className="font-medium text-ink">{selectedService.name}</span>
                    </p>
                  ) : (
                    <span className="hidden sm:block" />
                  )}
                  {/*
                   * React 接手前停用並顯示「載入中…」（按鈕名稱即原因）：伺服器先畫出的第一步在接手前送出，
                   * 會以瀏覽器預設方式重新載入頁面，所選的服務也會遺失。
                   */}
                  <button type="submit" disabled={busy || !hydrated} aria-busy={busy || !hydrated} className="btn btn-primary">
                    {(busy || !hydrated) && (
                      <LoaderCircle size={18} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                    )}
                    {!hydrated ? '載入中…' : isLast ? (busy ? '送出中…' : '送出申請') : checking ? '確認中…' : '下一步'}
                  </button>
                </div>
              )}
            </form>
          )}
        </div>

        <aside aria-labelledby="booking-help" className="hidden lg:col-span-4 lg:block">
          <div className="sticky top-32 bg-paper-2 p-8">
            <h2 id="booking-help" className="text-xl tracking-[0.1em]">
              需要協助？
            </h2>
            <p className="mt-3 text-ink-soft">線上沒有合適時段、需要改期或取消，或想先詢問服務內容與費用，請透過官方 LINE 或電話與本宮聯繫。</p>
            <ContactFallback plain className="mt-6" />
          </div>
        </aside>
      </section>
    </>
  )
}
