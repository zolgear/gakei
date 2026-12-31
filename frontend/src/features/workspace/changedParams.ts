/** 畳んだ「その他」の中で、既定から変えた項目の数(純粋関数)。畳んだままでも変更に気付けるように出す。 */
import type { ParamDef } from '../../api/client'
import { unspecifiedRawValue, type RawParamValues } from '../run-form/paramsBuilder'

export function changedParamCount(defs: ParamDef[], raw: RawParamValues): number {
  return defs.filter((def) => {
    const unspecified = unspecifiedRawValue(def.type)
    const value = raw[def.name] ?? unspecified
    if (value === unspecified) return false
    return ![def.form_default, def.default].some((d) => d !== null && d !== undefined && String(d) === value)
  }).length
}
