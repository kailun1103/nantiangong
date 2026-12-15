// 只有測試文字。不含真實聯絡資訊、密碼或預約。預約測試的申請在測試中建立，使用虛構的電話。
export const email = 'editor@example.invalid'
export const editor = '160dbf6e-f7c8-453e-9e44-000000000001'
export const home = '160dbf6e-f7c8-453e-9e44-000000000002'
export const event = '160dbf6e-f7c8-453e-9e44-000000000003'
export const service = '160dbf6e-f7c8-453e-9e44-000000000004'
export const serviceId = '160dbf6e-f7c8-453e-9e44-000000000005'
const seo = { title: '', description: '', ogImage: null }
export const eventPayload = {
  kind: 'EVENT',
  title: '測試活動',
  date: '2027-03-20',
  startTime: null,
  endTime: null,
  location: '',
  summary: '',
  description: null,
  registration: '',
  registrationLink: null,
  cover: null,
  isDemo: false,
  sortOrder: 1,
  seo,
}
export function sampleRows() {
  const payloads = [
    [
      home,
      {
        kind: 'HOME',
        tagline: '私人測試首頁',
        lead: '',
        heroImage: null,
        intro: null,
        primaryCta: null,
        interiorImage: null,
        sections: ['hero', 'intro', 'services', 'events', 'priest', 'contact'].map((type) => ({ type, visible: true })),
        featuredServiceIds: [],
        featuredPriestIds: [],
        seo,
      },
    ],
    [event, eventPayload],
    [
      service,
      {
        kind: 'SERVICE',
        name: '測試服務',
        mark: '測',
        tagline: '僅供預約測試',
        intro: null,
        suitableFor: [],
        preparation: [],
        duration: '',
        fee: '',
        image: null,
        sortOrder: 1,
        seo,
      },
    ],
    [
      crypto.randomUUID(),
      {
        kind: 'TEMPLE',
        name: '測試宮',
        shortName: '測試宮',
        subName: '',
        lineage: '',
        principles: [],
        history: null,
        image: null,
        mainDeityId: null,
        seo,
      },
    ],
    [
      crypto.randomUUID(),
      {
        kind: 'SITE_SETTINGS',
        phoneDisplay: '',
        phoneTel: '',
        lineUrl: '',
        instagramAccounts: [],
        facebookAccounts: [],
        address: { line1: '', line2: '', floor: '' },
        mapQuery: '',
        mrt: '',
        parking: '',
        openingHours: '',
        seo: { siteTitle: '測試站', description: '', ogImage: null },
        privacyNotice: null,
        bookingNotice: '',
        bookingWindow: { startOffsetDays: 1, days: 30 },
      },
    ],
  ]
  const now = new Date().toISOString()
  const entries = payloads.map(([id, p]) => ({
    id,
    kind: p.kind,
    slug: id === event ? 'demo' : id === service ? 'test-service' : null,
    draft: JSON.stringify(p),
    version: 1,
    first_published: now,
    created: now,
    updated: now,
    // 預約預設關閉，由測試開啟
    booking:
      id === service
        ? JSON.stringify({ serviceId, code: 'test-service', bookingEnabled: false, specialDateOnly: false, allowMultiSlot: false })
        : null,
  }))
  const revisions = entries.map((e) => ({
    id: crypto.randomUUID(),
    entry_id: e.id,
    num: 1,
    source: 'SEED',
    payload: e.draft,
    created: now,
  }))
  return { entries, revisions, published: revisions.map((r) => [r.id, r.entry_id]) }
}
