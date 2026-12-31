/**
 * OpenAI の同時実行数と1分あたりの上限(ADR-0065)の入力欄の純粋関数。
 * 欄は文字列で持つ。1分あたりの上限の空欄は、共通の行では制限なし、モデルの行では共通の値。
 */
import type { OpenAIRunLimits, OpenAIRunLimitsUpdateRequest } from '../../api/client'

export const MAX_CONCURRENT_MAX = 100
export const PER_MINUTE_MAX = 100_000

export interface PerMinuteDraft {
  requests: string
  images: string
}

export interface RunLimitsDraft {
  maxConcurrent: string
  common: PerMinuteDraft
  /** モデルごとの行(サーバーが返した順)。 */
  models: (PerMinuteDraft & { model: string })[]
}

const toInput = (value: number | null | undefined): string => (value == null ? '' : String(value))
const toLimit = (input: string): number | null => (input.trim() === '' ? null : Number(input.trim()))

function isIntegerInRange(input: string, max: number): boolean {
  const trimmed = input.trim()
  return /^\d+$/.test(trimmed) && Number(trimmed) >= 1 && Number(trimmed) <= max
}

export function isValidMaxConcurrent(input: string): boolean {
  return isIntegerInRange(input, MAX_CONCURRENT_MAX)
}

/** 空欄は有効。 */
export function isValidPerMinute(input: string): boolean {
  return input.trim() === '' || isIntegerInRange(input, PER_MINUTE_MAX)
}

export function isValidPerMinuteRow(row: PerMinuteDraft): boolean {
  return isValidPerMinute(row.requests) && isValidPerMinute(row.images)
}

export function runLimitsDraft(limits: OpenAIRunLimits): RunLimitsDraft {
  return {
    maxConcurrent: String(limits.max_concurrent),
    common: { requests: toInput(limits.requests_per_minute), images: toInput(limits.images_per_minute) },
    models: limits.models.map((m) => ({
      model: m.model,
      requests: toInput(m.requests_per_minute),
      images: toInput(m.images_per_minute),
    })),
  }
}

/** 変えた欄だけの PATCH の本文。何も変えていなければ null。 */
export function runLimitsPatch(patch: Partial<RunLimitsDraft>): OpenAIRunLimitsUpdateRequest | null {
  const body: OpenAIRunLimitsUpdateRequest = {}
  if (patch.maxConcurrent !== undefined) body.max_concurrent = Number(patch.maxConcurrent.trim())
  if (patch.common !== undefined) {
    body.requests_per_minute = toLimit(patch.common.requests)
    body.images_per_minute = toLimit(patch.common.images)
  }
  if (patch.models !== undefined) {
    body.models = patch.models.map((m) => ({
      model: m.model,
      requests_per_minute: toLimit(m.requests),
      images_per_minute: toLimit(m.images),
    }))
  }
  return Object.keys(body).length > 0 ? body : null
}
