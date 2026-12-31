/**
 * モデルを切り替えたときの、フォームの設定の補正と復元(ADR-0009 1章「モデルの切り替え」)。純粋関数のみ。
 *
 * 切り替える前の設定(`base`)を覚え、切り替え先ごとに `base` から作り直す。元のモデルに戻せば `base` が
 * そのまま戻り、続けて別のモデルへ切り替えても補正が積み重ならない。補正した後の内容(`applied`)と今の
 * フォームが違えば、利用者が何かを変えたので、`base` を捨てて今の設定から始める。プロンプト・グループ・
 * 繰り返しは切り替えで変えないので、`base` にも比較にも入れない。
 */
import type {
  CapabilitiesResponse,
  ModelCapabilities,
  OperationCapabilities,
  ParamDef,
  ProviderEntry,
  RegionBox,
} from '../../api/client'
import { fmt, msg } from '../../i18n'
import { findProvider } from '../../lib/capabilities'
import { regionsFollowAction, regionsSupportedFor, type RegionFrame } from '../regions/regions'
import { activeRawParams, buildEnabledParams, findIncompatibleViolations } from './dependencies'
import { deriveOperation } from './deriveOperation'
import { UNSPECIFIED, unspecifiedRawValue, type RawParamValues } from './paramsBuilder'
import { fillSeedDefaults } from './seedDefaults'
import type { SeedMode } from './seedModePrefs'
import { seedMaximum } from './seedRandom'
import { sizeStateForEditInputs, sizeStateForProvider, sizeToParam, type SizeState } from './sizeValidation'
import type { RunInputItem } from './types'

/** 切り替えで補正する設定。 */
export interface ModelSettings {
  provider: string
  model: string
  rawParams: RawParamValues
  sizeState: SizeState
  sizeTouchedByUser: boolean
  inputs: RunInputItem[]
  regions: RegionBox[]
  regionsAssetId: string | null
  regionsFrame: RegionFrame
}

/** 今のフォームが、切り替えたときのままかを比べるための内容。 */
interface AppliedContent {
  provider: string
  model: string
  params: Record<string, string | number | boolean>
  size: string | null
  inputs: { inputId: string; assetId: string; role: string }[]
  regions: RegionBox[]
}

export interface ModelSwitchMemory {
  base: ModelSettings
  applied: AppliedContent
  /** 直前の切り替えで何かを変えたか(戻したときに知らせるかどうか)。 */
  adjusted: boolean
}

export interface ModelSwitchResult {
  settings: ModelSettings
  memory: ModelSwitchMemory
  /** 変えたこと・戻したことの短い知らせ。何も変わらなければ null。 */
  message: string | null
}

interface Target {
  entry: ProviderEntry | undefined
  modelCaps: ModelCapabilities | undefined
  opCaps: OperationCapabilities | undefined
  defs: ParamDef[]
}

function resolveTarget(
  caps: CapabilitiesResponse | undefined,
  settings: Pick<ModelSettings, 'provider' | 'model' | 'inputs'>,
): Target {
  const entry = findProvider(caps, settings.provider)
  const modelCaps = entry?.models.find((m) => m.model === settings.model)
  const operation = deriveOperation(settings.inputs, modelCaps)
  const opCaps = modelCaps?.operations.find((o) => o.operation === operation)
  return { entry, modelCaps, opCaps, defs: opCaps?.params ?? [] }
}

function hasMask(inputs: readonly RunInputItem[]): boolean {
  return inputs.some((i) => i.role === 'mask')
}

function isSpecified(value: string | undefined): value is string {
  return value !== undefined && value !== '' && value !== UNSPECIFIED
}

function defaultRaw(def: ParamDef): string {
  return def.form_default !== null && def.form_default !== undefined
    ? String(def.form_default)
    : unspecifiedRawValue(def.type)
}

// -- パラメーター -----------------------------------------------------------------------

/** 強さの順に並ぶ選択肢(画質、計画の深さなど)。 */
const LEVELS = ['none', 'low', 'medium', 'high', 'xhigh', 'max']

/** 選択肢に無い段階を、いちばん近い段階にする(下を優先)。段階でなければ null。 */
function nearestLevel(value: string, choices: readonly string[]): string | null {
  const index = LEVELS.indexOf(value)
  if (index < 0) return null
  const lower = LEVELS.slice(0, index).reverse()
  return [...lower, ...LEVELS.slice(index + 1)].find((level) => choices.includes(level)) ?? null
}

/** 1つの値を、切り替え先の定義で使える値にする。 */
export function fitParamValue(def: ParamDef, value: string): string {
  if (!isSpecified(value)) return unspecifiedRawValue(def.type)
  if (def.type === 'enum') {
    if (!def.choices || def.choices.includes(value)) return value
    return nearestLevel(value, def.choices) ?? defaultRaw(def)
  }
  if (def.type === 'bool') return value === 'true' || value === 'false' ? value : defaultRaw(def)
  if (def.type === 'int' || def.type === 'float') {
    const n = Number(value)
    if (!Number.isFinite(n)) return defaultRaw(def)
    // 範囲外の seed は、端に寄せず決め直す(`fillSeedDefaults`)。
    if (def.widget === 'seed') return n > seedMaximum(def) ? '' : value
    let next = def.type === 'int' ? Math.round(n) : n
    if (def.minimum !== null && def.minimum !== undefined) next = Math.max(def.minimum, next)
    if (def.maximum !== null && def.maximum !== undefined) next = Math.min(def.maximum, next)
    return next === n ? value : String(next)
  }
  return value
}

function fitRawParams(
  raw: RawParamValues,
  fromDefs: ParamDef[],
  target: Target,
  withMask: boolean,
  seedMode: SeedMode,
): RawParamValues {
  const known = new Set(fromDefs.map((d) => d.name))
  let next: RawParamValues = {}
  for (const def of target.defs) {
    const value = raw[def.name]
    // 元のモデルに無かった項目は、新しいフォームと同じ初期値にする。
    next[def.name] = value === undefined && !known.has(def.name) ? defaultRaw(def) : fitParamValue(def, value ?? '')
  }
  const conditional = target.entry?.conditional_params ?? []
  for (const pair of target.entry?.incompatible_pairs ?? []) {
    for (const name of [pair.field_b, pair.field_a]) {
      const active = activeRawParams(target.defs, next, conditional, { hasMask: withMask })
      if (findIncompatibleViolations(target.defs, active, [pair]).length === 0) break
      const def = target.defs.find((d) => d.name === name)
      if (def) next = { ...next, [name]: defaultRaw(def) }
    }
  }
  return fillSeedDefaults(target.defs, next, seedMode)
}

// -- 入力画像と領域 ---------------------------------------------------------------------

function fitInputs(inputs: RunInputItem[], modelCaps: ModelCapabilities | undefined): RunInputItem[] {
  const edit = modelCaps?.operations.find((o) => o.operation === 'edit')
  const max = edit?.max_input_images ?? 0
  if (max === 0) return inputs.length === 0 ? inputs : []
  const kept = new Set(
    inputs
      .filter((i) => i.role === 'image')
      .sort((a, b) => a.position - b.position)
      .slice(0, max)
      .map((i) => i.inputId),
  )
  const next = inputs.filter((i) =>
    i.role === 'image' ? kept.has(i.inputId) : i.role === 'mask' ? edit?.supports_mask !== false : true,
  )
  return next.length === inputs.length ? inputs : next
}

function fitRegions(
  base: ModelSettings,
  inputs: RunInputItem[],
  target: Target,
): Pick<ModelSettings, 'regions' | 'regionsAssetId' | 'regionsFrame'> {
  const kept = { regions: base.regions, regionsAssetId: base.regionsAssetId, regionsFrame: base.regionsFrame }
  const primary = inputs.filter((i) => i.role === 'image').sort((a, b) => a.position - b.position)[0]
  const follow = regionsFollowAction({
    boxes: base.regions,
    frame: base.regionsFrame,
    regionsAssetId: base.regionsAssetId,
    primaryAssetId: primary?.assetId ?? null,
    capsLoaded: target.modelCaps !== undefined,
    supported: regionsSupportedFor(deriveOperation(inputs, target.modelCaps), target.opCaps),
    opCaps: target.opCaps,
  })
  if (follow.action === 'clear') return { ...kept, regions: [], regionsAssetId: null }
  if (follow.action === 'adopt') return { ...kept, regionsFrame: follow.frame, regionsAssetId: follow.regionsAssetId }
  return kept
}

// -- 補正 -------------------------------------------------------------------------------

/** `base` を、切り替え先のモデルで使える設定にする。 */
export function fitSettings(
  caps: CapabilitiesResponse | undefined,
  base: ModelSettings,
  provider: string,
  model: string,
  seedMode: SeedMode,
): ModelSettings {
  const modelCaps = findProvider(caps, provider)?.models.find((m) => m.model === model)
  const inputs = fitInputs(base.inputs, modelCaps)
  const target = resolveTarget(caps, { provider, model, inputs })
  const rawParams = fitRawParams(base.rawParams, resolveTarget(caps, base).defs, target, hasMask(inputs), seedMode)

  let sizeState = base.sizeState
  const constraints =
    rawParams.output_format === 'gif' && target.entry?.gif_frame_size ? target.entry.gif_frame_size : target.entry?.size
  if (constraints) {
    sizeState = sizeStateForProvider(constraints, target.entry?.default_size, sizeState)
    // 入力画像があるまま auto を受けないプロバイダーへ切り替えたときも、入力画像を足したときと同じにする。
    if (provider !== base.provider && inputs.some((i) => i.role === 'image')) {
      sizeState = sizeStateForEditInputs(constraints, sizeState, base.sizeTouchedByUser) ?? sizeState
    }
  }
  return {
    provider,
    model,
    rawParams,
    sizeState,
    sizeTouchedByUser: base.sizeTouchedByUser,
    inputs,
    ...fitRegions(base, inputs, target),
  }
}

// -- 知らせ -----------------------------------------------------------------------------

/** 知らせに並べる項目の数(残りは件数だけ)。 */
const MAX_LISTED = 3

function displayValue(def: ParamDef, value: string): string {
  const shown = isSpecified(value) ? value : def.default !== null && def.default !== undefined ? String(def.default) : null
  if (shown === null) return msg().runForm.modelSwitch.unspecified
  return def.choice_labels?.[shown] ?? shown
}

/** `base` から変えたことの一覧(「画質 → 高」の形)。 */
function describeChanges(caps: CapabilitiesResponse | undefined, base: ModelSettings, next: ModelSettings): string[] {
  const m = msg().runForm.modelSwitch
  const change = (name: string, value: string) => fmt(m.change, { name, value })
  const from = resolveTarget(caps, base)
  const to = resolveTarget(caps, next)
  const result: string[] = []

  const count = (inputs: RunInputItem[]) => inputs.filter((i) => i.role === 'image').length
  const images = count(next.inputs)
  if (images !== count(base.inputs)) {
    result.push(change(m.inputImages, images === 0 ? m.none : fmt(m.imageCount, { count: images })))
  } else if (hasMask(base.inputs) && !hasMask(next.inputs)) {
    result.push(change(m.mask, m.none))
  }
  if (base.regions.length > 0 && next.regions.length === 0) result.push(change(m.regions, m.none))

  if (from.entry?.size && to.entry?.size && sizeToParam(base.sizeState) !== sizeToParam(next.sizeState)) {
    const size = next.sizeState
    result.push(change(m.size, size.mode === 'custom' ? `${size.width} × ${size.height}` : m.auto))
  }

  // 使っていない(無効の)項目は、変わっても知らせない。seed は決め直すだけなので知らせない。
  const active = activeRawParams(from.defs, base.rawParams, from.entry?.conditional_params ?? [], {
    hasMask: hasMask(base.inputs),
  })
  for (const def of from.defs) {
    const value = active[def.name]
    if (!isSpecified(value) || def.widget === 'seed') continue
    const target = to.defs.find((d) => d.name === def.name)
    if (target) {
      const nextValue = next.rawParams[def.name] ?? ''
      if (nextValue !== value) result.push(change(target.label, displayValue(target, nextValue)))
    } else if (![def.form_default, def.default].some((d) => d !== null && d !== undefined && String(d) === value)) {
      result.push(change(def.label, m.none))
    }
  }
  return result
}

function changesMessage(changes: string[]): string {
  const m = msg().runForm.modelSwitch
  const listed = changes.slice(0, MAX_LISTED).join(m.separator)
  const rest = changes.length - MAX_LISTED
  return fmt(m.adjusted, { changes: rest > 0 ? fmt(m.more, { listed, count: rest }) : listed })
}

// -- 切り替え ---------------------------------------------------------------------------

function appliedContent(caps: CapabilitiesResponse | undefined, settings: ModelSettings): AppliedContent {
  const { entry, defs } = resolveTarget(caps, settings)
  return {
    provider: settings.provider,
    model: settings.model,
    params: buildEnabledParams(defs, settings.rawParams, entry?.conditional_params ?? [], hasMask(settings.inputs)),
    size: sizeToParam(settings.sizeState) ?? null,
    inputs: settings.inputs.map(({ inputId, assetId, role }) => ({ inputId, assetId, role })),
    regions: settings.regions,
  }
}

/** モデルを切り替えた後の設定と、覚えておく内容を求める。 */
export function switchModel(
  caps: CapabilitiesResponse | undefined,
  current: ModelSettings,
  memory: ModelSwitchMemory | null,
  provider: string,
  model: string,
  seedMode: SeedMode,
): ModelSwitchResult {
  const untouched =
    memory !== null && JSON.stringify(memory.applied) === JSON.stringify(appliedContent(caps, current)) ? memory : null
  const base = untouched?.base ?? current
  const returning = base.provider === provider && base.model === model
  const settings = returning ? base : fitSettings(caps, base, provider, model, seedMode)
  const changes = returning ? [] : describeChanges(caps, base, settings)
  return {
    settings,
    memory: { base, applied: appliedContent(caps, settings), adjusted: changes.length > 0 },
    message:
      changes.length > 0 ? changesMessage(changes) : untouched?.adjusted ? msg().runForm.modelSwitch.restored : null,
  }
}

/**
 * 出力サイズに合わせて配置の結果を描き直したとき(ADR-0050 5章)。利用者の変更ではないので、覚えた内容の
 * 画像も差し替える(元の画像は論理削除される。元のサイズに戻れば、また描き直される)。
 */
export function replaceRedrawnInput(
  memory: ModelSwitchMemory,
  inputId: string,
  previousAssetId: string,
  assetId: string,
): ModelSwitchMemory {
  const replace = <T extends { inputId: string; assetId: string }>(items: T[]): T[] =>
    items.map((i) => (i.inputId === inputId && i.assetId === previousAssetId ? { ...i, assetId } : i))
  const { base } = memory
  return {
    ...memory,
    base: {
      ...base,
      inputs: replace(base.inputs),
      regionsAssetId: base.regionsAssetId === previousAssetId ? assetId : base.regionsAssetId,
    },
    applied: { ...memory.applied, inputs: replace(memory.applied.inputs) },
  }
}
