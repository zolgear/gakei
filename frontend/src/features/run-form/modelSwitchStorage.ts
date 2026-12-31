/**
 * モデルを切り替える前の設定(`modelSwitch.ts`)の保存。フォーム(`context/runFormStorage.ts`)と同じく
 * localStorage に置き、画面の移動やリロードの後でも、元のモデルに戻せば設定が戻るようにする。
 * 今のフォームと合わない古い値は、使うときの比較で捨てられる。
 */
import type { ModelSwitchMemory } from './modelSwitch'

const STORAGE_KEY = 'gakei.modelSwitch.v1'

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseModelSwitchMemory(raw: string | null): ModelSwitchMemory | null {
  if (raw === null) return null
  try {
    const data: unknown = JSON.parse(raw)
    if (!isObject(data) || !isObject(data.base) || !isObject(data.applied)) return null
    const { base, applied } = data
    const valid =
      typeof base.provider === 'string' &&
      typeof base.model === 'string' &&
      isObject(base.rawParams) &&
      isObject(base.sizeState) &&
      Array.isArray(base.inputs) &&
      Array.isArray(base.regions) &&
      Array.isArray(applied.inputs)
    return valid ? (data as unknown as ModelSwitchMemory) : null
  } catch {
    return null
  }
}

export function loadModelSwitchMemory(): ModelSwitchMemory | null {
  try {
    return parseModelSwitchMemory(localStorage.getItem(STORAGE_KEY))
  } catch {
    return null
  }
}

export function saveModelSwitchMemory(memory: ModelSwitchMemory | null): void {
  try {
    if (memory === null) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(memory))
  } catch {
    // 保存できない環境では、覚えずに動く。
  }
}
