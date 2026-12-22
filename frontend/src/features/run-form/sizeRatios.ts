/**
 * サイズ欄の比率のボタン(ADR-0009 1章・2026-12-22 追記)。純粋関数のみ。
 * 比率を押すと、その比率のプリセットのうち今の総画素数にいちばん近いものを選ぶ(2K で作業中に比率だけ
 * 変えても 2K のまま)。プロバイダーの制約で選べるプリセットが無い比率は出さない。
 */
import type { SizeConstraints } from '../../api/client'
import { sizePresetsFor, type SizeState } from './sizeValidation'

export type SizeRatioKey = 'auto' | '1:1' | '3:2' | '2:3' | '16:9' | '9:16'

export interface SizeRatioOption {
  key: SizeRatioKey
  /** ボタンに描く図形の比率。 */
  width: number
  height: number
}

const RATIOS: SizeRatioOption[] = [
  { key: '1:1', width: 1, height: 1 },
  { key: '3:2', width: 3, height: 2 },
  { key: '2:3', width: 2, height: 3 },
  { key: '16:9', width: 16, height: 9 },
  { key: '9:16', width: 9, height: 16 },
]

const AUTO: SizeRatioOption = { key: 'auto', width: 1, height: 1 }

function sameRatio(ratio: SizeRatioOption, width: number, height: number): boolean {
  return width > 0 && height > 0 && width * ratio.height === height * ratio.width
}

function presetSizes(constraints: SizeConstraints, ratio: SizeRatioOption): { width: number; height: number }[] {
  return sizePresetsFor(constraints).flatMap(({ value }) =>
    value.mode === 'custom' && value.width && value.height && sameRatio(ratio, value.width, value.height)
      ? [{ width: value.width, height: value.height }]
      : [],
  )
}

/** 出す比率の一覧。先頭は「自動」。 */
export function sizeRatioOptions(constraints: SizeConstraints): SizeRatioOption[] {
  return [AUTO, ...RATIOS.filter((ratio) => presetSizes(constraints, ratio).length > 0)]
}

/** 今のサイズに当たる比率。どれにも当たらない任意の幅×高さは null。 */
export function activeSizeRatio(state: SizeState): SizeRatioKey | null {
  if (state.mode !== 'custom') return 'auto'
  return RATIOS.find((ratio) => sameRatio(ratio, state.width, state.height))?.key ?? null
}

/** 比率を選んだ後のサイズ。すでにその比率なら変えない。 */
export function sizeStateForRatio(constraints: SizeConstraints, state: SizeState, key: SizeRatioKey): SizeState {
  if (activeSizeRatio(state) === key) return state
  // auto を受け付けないプロバイダー(SD WebUI)の「自動」は、未指定(サーバーが決める)。
  if (key === 'auto') return { ...state, mode: constraints.allow_auto ? 'auto' : 'unspecified' }
  const ratio = RATIOS.find((r) => r.key === key)
  const candidates = ratio ? presetSizes(constraints, ratio) : []
  if (candidates.length === 0) return state
  const pixels = state.width * state.height
  const nearest = candidates.reduce((best, c) =>
    Math.abs(c.width * c.height - pixels) < Math.abs(best.width * best.height - pixels) ? c : best,
  )
  return { mode: 'custom', ...nearest }
}
