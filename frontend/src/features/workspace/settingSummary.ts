/**
 * 入力列の下に隠れている設定を、生成ボタンの上に「今の値」で並べるための値(`HiddenSettingsRow`)。
 * 各項目の根の要素に `data-summary-*` で付け、並べる側は画面上の位置だけを見る。
 */
import type { ParamDef } from '../../api/client'
import { msg } from '../../i18n'
import { boolDisplayValue } from '../run-form/boolSwitch'
import { UNSPECIFIED } from '../run-form/paramsBuilder'
import { segmentedDisplayValue } from '../run-form/segmentedChoice'
import { formatDefault } from '../run-form/unspecifiedLabel'

export interface SettingSummary {
  label: string
  /** 今の値。空なら名前だけを出す。 */
  value: string
  /** 値だけで何の設定か分かる(ファイル形式など)。名前を省く。 */
  bare?: boolean
}

/** 値だけで何の設定か分かるパラメーター。 */
const BARE_PARAMS = ['output_format']

export function paramSummary(def: ParamDef, raw: string): SettingSummary {
  const base = { label: def.label, bare: BARE_PARAMS.includes(def.name) }
  if (def.widget === 'seed') return { ...base, value: raw === '' ? msg().runForm.seedField.random : raw }
  // 文章は短くできないので、名前だけを出す。
  if (def.type === 'text') return { ...base, value: '' }
  if (def.type === 'bool') {
    const pf = msg().runForm.paramField
    return { ...base, value: boolDisplayValue(def, raw) ? pf.boolOn : pf.boolOff }
  }
  if (def.type === 'enum') {
    const choice = def.widget === 'segmented' ? (segmentedDisplayValue(def, raw) ?? raw) : raw
    if (choice !== UNSPECIFIED && choice !== '') return { ...base, value: def.choice_labels?.[choice] ?? choice }
  } else if (raw !== '') {
    return { ...base, value: raw }
  }
  return { ...base, value: formatDefault(def) ?? '' }
}

export function summaryAttrs({ label, value, bare }: SettingSummary) {
  return {
    'data-summary-label': label,
    'data-summary-value': value,
    'data-summary-bare': bare && value !== '' ? '' : undefined,
  }
}

/** 項目の上端からこの高さまでが見えていれば、見えている項目とみなす(px)。 */
const HEAD_HEIGHT = 30

/** 項目が、見えている範囲の下に隠れているか。 */
export function isBelowFold(rect: { top: number; height: number }, foldBottom: number): boolean {
  return rect.top + Math.min(rect.height, HEAD_HEIGHT) > foldBottom + 1
}
