import { describe, expect, it } from 'vitest'
import type { CapabilitiesResponse, ParamDef, RegionBox } from '../../api/client'
import { fitParamValue, replaceRedrawnInput, switchModel, type ModelSettings, type ModelSwitchMemory } from './modelSwitch'
import { parseModelSwitchMemory } from './modelSwitchStorage'
import type { RunInputItem } from './types'

function def(partial: Partial<ParamDef> & Pick<ParamDef, 'name' | 'type'>): ParamDef {
  return { label: partial.name, required: false, description: '', default: null, ...partial } as ParamDef
}

const count = def({ name: 'n', type: 'int', minimum: 1, maximum: 10, default: 1, form_default: 1 })
const background = def({ name: 'background', type: 'enum', choices: ['auto', 'opaque', 'transparent'], default: 'auto' })
const newDefs = [
  def({ name: 'quality', type: 'enum', choices: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'], default: 'auto', form_default: 'low' }),
  def({ name: 'complexity', type: 'enum', choices: ['low', 'medium', 'high'], default: 'high' }),
  def({ name: 'output_format', type: 'enum', choices: ['png', 'jpeg', 'webp', 'gif'], default: 'png', form_default: 'png' }),
  background,
  count,
]
const oldDefs = [
  def({ name: 'quality', type: 'enum', choices: ['auto', 'low', 'medium', 'high'], choice_labels: { high: '高' }, default: 'auto', form_default: 'low' }),
  def({ name: 'output_format', type: 'enum', choices: ['png', 'jpeg', 'webp'], default: 'png', form_default: 'png' }),
  background,
  count,
]
const sdDefs = [
  def({ name: 'steps', type: 'int', minimum: 1, maximum: 150, default: 20, form_default: 20 }),
  def({ name: 'seed', type: 'int', maximum: 4294967295, widget: 'seed' }),
  { ...count, maximum: 8 },
]

const openaiSize = {
  multiple_of: 16, max_long_edge: 3840, min_total_pixels: 655_360, max_total_pixels: 8_294_400,
  min_aspect_ratio: 1 / 3, max_aspect_ratio: 3, allow_auto: true, round_down: false,
}
const edit = (params: ParamDef[], extra = {}) => ({
  operation: 'edit', params, min_input_images: 1, max_input_images: 16, supports_mask: true,
  supports_regions: true, regions_kinds: [], regions_reference_images: true, ...extra,
})
const generate = (params: ParamDef[], extra = {}) => ({
  operation: 'generate', params, min_input_images: 0, max_input_images: 0, supports_mask: false, supports_regions: false, ...extra,
})

const caps = {
  default_provider: 'openai',
  providers: [
    {
      provider: 'openai',
      default_size: '1024x1024',
      size: openaiSize,
      incompatible_pairs: [{ field_a: 'background', value_a: 'transparent', field_b: 'output_format', value_b: 'jpeg' }],
      conditional_params: [],
      models: [
        { model: 'new', operations: [generate(newDefs), edit(newDefs)] },
        { model: 'old', operations: [generate(oldDefs), edit(oldDefs)] },
      ],
    },
    {
      provider: 'sdwebui',
      default_size: '1024x1024',
      size: { ...openaiSize, multiple_of: 8, max_long_edge: 2048, min_total_pixels: 65_536, max_total_pixels: 4_194_304, allow_auto: false, round_down: true },
      models: [{ model: 'sd', operations: [generate(sdDefs), edit(sdDefs, { max_input_images: 1, supports_mask: false, supports_regions: false })] }],
    },
    { provider: 'comfyui', size: null, models: [{ model: 't2i', operations: [generate([])] }] },
  ],
} as unknown as CapabilitiesResponse

const image = (n: number): RunInputItem => ({ inputId: `i${n}`, assetId: `a${n}`, role: 'image', position: n })
const mask: RunInputItem = { inputId: 'm', assetId: 'mask', role: 'mask', position: 0 }
const box = { number: 1, kind: 'change', box: [0, 0, 0.5, 0.5], instruction: '赤く' } as unknown as RegionBox

function settings(partial: Partial<ModelSettings> = {}): ModelSettings {
  return {
    provider: 'openai',
    model: 'new',
    rawParams: { quality: 'max', complexity: 'low', output_format: 'gif', background: 'transparent', n: '10' },
    sizeState: { mode: 'custom', width: 2560, height: 1440 },
    sizeTouchedByUser: true,
    inputs: [image(0), image(1), mask],
    regions: [box],
    regionsAssetId: 'a0',
    regionsFrame: 'input',
    ...partial,
  }
}

const go = (current: ModelSettings, memory: ModelSwitchMemory | null, provider: string, model: string) =>
  switchModel(caps, current, memory, provider, model, 'random')

describe('fitParamValue', () => {
  it('段階は近い方(下を優先)、段階でない選択肢は初期値、数は範囲に収める', () => {
    expect(fitParamValue(oldDefs[0], 'max')).toBe('high')
    expect(fitParamValue(def({ name: 'q', type: 'enum', choices: ['medium', 'high'] }), 'low')).toBe('medium')
    expect(fitParamValue(oldDefs[1], 'gif')).toBe('png')
    expect(fitParamValue(count, '40')).toBe('10')
    expect(fitParamValue(count, '')).toBe('')
    // 範囲外の seed は端に寄せない
    expect(fitParamValue(sdDefs[1], '9007199254740991')).toBe('')
  })
})

describe('switchModel', () => {
  it('使えない値を合わせ、変えたことだけを知らせる', () => {
    const { settings: next, message } = go(settings(), null, 'openai', 'old')
    expect(next.rawParams).toEqual({ quality: 'high', output_format: 'png', background: 'transparent', n: '10' })
    expect(next.inputs).toHaveLength(3)
    expect(next.sizeState.width).toBe(2560)
    expect(message).toBe('モデルに合わせました: quality → 高、complexity → なし、output_format → png')
  })

  it('プロバイダーをまたぐと、サイズは縦横比を保ち、使えない入力と領域を外す', () => {
    const { settings: next, message } = go(settings(), null, 'sdwebui', 'sd')
    expect(next.sizeState).toEqual({ mode: 'custom', width: 1360, height: 768 })
    expect(next.inputs).toEqual([image(0)])
    expect(next.regions).toEqual([])
    // 元のモデルに無い項目は初期値
    expect(next.rawParams).toEqual({ steps: '20', seed: '', n: '8' })
    expect(message).toContain('ほか')
  })

  it('入力画像を受けないモデルでは入力を外し、戻せばすべて元のまま', () => {
    const start = settings()
    const away = go(start, null, 'comfyui', 't2i')
    expect(away.settings.inputs).toEqual([])
    const back = go(away.settings, away.memory, 'openai', 'new')
    expect(back.settings).toEqual(start)
    expect(back.message).toBe('元の設定に戻しました')
  })

  it('続けて切り替えても補正を積み重ねず、保存を通しても戻せる', () => {
    const start = settings()
    const first = go(start, null, 'sdwebui', 'sd')
    const second = go(first.settings, first.memory, 'openai', 'old')
    expect(second.settings.rawParams.quality).toBe('high')
    expect(second.settings.sizeState.width).toBe(2560)
    expect(second.settings.inputs).toHaveLength(3)
    const stored = parseModelSwitchMemory(JSON.stringify(second.memory))
    expect(go(second.settings, stored, 'openai', 'new').settings).toEqual(start)
  })

  it('切り替えた後に変更したら、その設定から始める', () => {
    const away = go(settings(), null, 'openai', 'old')
    const edited = { ...away.settings, rawParams: { ...away.settings.rawParams, quality: 'medium' } }
    const back = go(edited, away.memory, 'openai', 'new')
    expect(back.settings.rawParams.quality).toBe('medium')
    expect(back.settings.rawParams.output_format).toBe('png')
    expect(back.message).toBeNull()
  })

  it('何も変わらない切り替えでは知らせない', () => {
    const start = settings({ rawParams: { quality: 'low', output_format: 'png', n: '1' }, inputs: [], regions: [] })
    const away = go(start, null, 'openai', 'old')
    expect(away.message).toBeNull()
    expect(go(away.settings, away.memory, 'openai', 'new').message).toBeNull()
  })

  it('同時に使えない組み合わせになったら直す', () => {
    const start = settings({ rawParams: { output_format: 'jpeg', background: 'transparent' }, inputs: [], regions: [] })
    expect(go(start, null, 'openai', 'old').settings.rawParams).toMatchObject({ output_format: 'png', background: 'transparent' })
  })

  it('配置の描き直しで差し替わった画像は、利用者の変更とみなさない', () => {
    const away = go(settings({ inputs: [image(0)] }), null, 'sdwebui', 'sd')
    const redrawn = { ...away.settings, inputs: [{ ...image(0), assetId: 'b0' }] }
    const back = go(redrawn, replaceRedrawnInput(away.memory, 'i0', 'a0', 'b0'), 'openai', 'new')
    expect(back.settings.rawParams.quality).toBe('max')
    expect(back.settings.inputs[0].assetId).toBe('b0')
    expect(back.settings.regionsAssetId).toBe('b0')
  })
})

it('壊れた保存値は使わない', () => {
  expect(parseModelSwitchMemory('{')).toBeNull()
  expect(parseModelSwitchMemory('{"base":{}}')).toBeNull()
  expect(parseModelSwitchMemory(null)).toBeNull()
})
