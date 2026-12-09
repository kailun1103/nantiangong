import type { ApiContentKind } from '../../../../pages/admin/content/kinds'
import { kindFromApi } from '../../../../pages/admin/content/kinds'
import type { KindDefinition } from '../model/entry'
import { FIELD_LABELS, TITLE_OF } from '../model/fieldLabels'
import type { PayloadByApiKind } from '../model/payloads'
import DeityForm from './DeityForm'
import EventForm from './EventForm'
import HomeForm from './HomeForm'
import PriestForm from './PriestForm'
import ServiceForm from './ServiceForm'
import SiteSettingsForm from './SiteSettingsForm'
import TempleForm from './TempleForm'

/* 各種內容的編輯設定：欄位名稱、標題與表單元件 */

function define<K extends ApiContentKind>(kind: K, Form: KindDefinition<PayloadByApiKind[K]>['Form']): KindDefinition<PayloadByApiKind[K]> {
  return { kind: kindFromApi(kind), fieldLabels: FIELD_LABELS[kind], titleOf: TITLE_OF[kind], Form }
}

export const KIND_DEFINITIONS: { [K in ApiContentKind]: KindDefinition<PayloadByApiKind[K]> } = {
  EVENT: define('EVENT', EventForm),
  SERVICE: define('SERVICE', ServiceForm),
  DEITY: define('DEITY', DeityForm),
  PRIEST: define('PRIEST', PriestForm),
  HOME: define('HOME', HomeForm),
  TEMPLE: define('TEMPLE', TempleForm),
  SITE_SETTINGS: define('SITE_SETTINGS', SiteSettingsForm),
}
