/**
 * 枚数・繰り返しなど、小さい整数の欄に付ける「−」「+」のボタン(ADR-0009 1章・2026-12-22 追記)。純粋関数のみ。
 */
import type { ParamDef } from '../../api/client'
import { type SpinDirection, spinFromDefault } from './emptySpin'

/** ボタンで増減する欄。1〜数十の整数で、毎回のように触るものだけ。 */
const STEPPER_PARAMS = ['n', 'n_iter', 'batch_size', 'gakei_repeat']

export function isStepperParam(def: ParamDef): boolean {
  return def.type === 'int' && STEPPER_PARAMS.includes(def.name)
}

/** 押した後の欄の値。空欄は既定値(無ければ下限)から数える。動かせなければ null。 */
export function stepValue(def: ParamDef, raw: string, direction: SpinDirection): string | null {
  const base = raw.trim() === '' ? (def.default ?? def.minimum) : Number(raw)
  if (typeof base !== 'number' || !Number.isFinite(base)) return null
  const next = spinFromDefault({ ...def, default: base }, direction)
  return next === null || Number(next) === base ? null : next
}
