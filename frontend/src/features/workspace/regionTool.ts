/**
 * 道具の列に「領域」のボタン(ADR-0053)を出すか、出すなら何の上に描くか(純粋関数)。
 * 白紙に付けた四角があるときはタイルのプレビューから開くが、道具の列のボタンも残す(同じ画面を開く)。
 */
export interface RegionToolInput {
  supported: boolean
  /** 四角の土台が白紙か。 */
  blank: boolean
  count: number
  imageCount: number
  /** 1枚目の画像の上に描けるか(モデルが受け、画像も使える)。 */
  primaryUsable: boolean
  /** モデルが1枚目の画像の上の四角を受けるか。 */
  modelTakesPrimary: boolean
}

export function regionToolTarget(input: RegionToolInput): 'primary' | 'blank' | null {
  if (input.blank && (input.count > 0 || input.imageCount === 0 || !input.modelTakesPrimary)) return 'blank'
  if (input.supported && input.primaryUsable) return 'primary'
  return null
}
