/**
 * 設定グリッドに主に出すパラメーターと、「その他」に畳むパラメーターの振り分け。
 * 純粋関数のみ(副作用なし)。capabilities 駆動(label / choice_labels / 依存条件 / form_default)
 * はそのまま。ここで決めるのは「表示位置」だけ。
 */
import type { ParamDef } from '../../api/client'

/**
 * 主に出すパラメーター名(この順で並べる)。それ以外は「その他」の `<details>` に畳む。
 * `complexity`(計画の深さ)は GPT Image 2.6 だけにあり、結果を大きく変えるので主に出す。
 * GIF のコマ数と1コマの時間(ADR-0061)、SVG の書き手(ADR-0062)は、その形式を選んだときだけ主に
 * 出す(`HIDDEN_WHEN_DISABLED`)。SVG は1枚だけなので、枚数も隠す。
 */
export const PRIMARY_PARAMS = [
  'quality',
  'n',
  'output_format',
  'background',
  'complexity',
  'frame_count',
  'frame_duration_ms',
  'svg_effort',
]

/**
 * 主に出すパラメーターのうち、無効のあいだは欄ごと隠すもの。ほかの形式では意味が無く、
 * 無効の欄を並べると邪魔になるため(ADR-0009)。
 */
export const HIDDEN_WHEN_DISABLED = ['n', 'frame_count', 'frame_duration_ms', 'svg_effort']

/**
 * 「名前 …… 今の値」の1行で出す選択肢(ADR-0009 1章・2026-12-22 追記)。画質やサイズほど頻繁には変えないので、
 * 選択肢を並べずに高さを抑える。
 */
const ROW_PARAMS = ['output_format', 'background', 'complexity']

export function isRowParam(def: ParamDef): boolean {
  return def.type === 'enum' && ROW_PARAMS.includes(def.name)
}

export interface GroupedParams {
  primary: ParamDef[]
  other: ParamDef[]
}

export function splitPrimaryParams(
  defs: ParamDef[],
  primaryNames: string[] = PRIMARY_PARAMS,
): GroupedParams {
  const primarySet = new Set(primaryNames)
  const primary: ParamDef[] = []
  const other: ParamDef[] = []
  for (const def of defs) {
    if (primarySet.has(def.name)) primary.push(def)
    else other.push(def)
  }
  primary.sort((a, b) => primaryNames.indexOf(a.name) - primaryNames.indexOf(b.name))
  return { primary, other }
}

/** SD WebUI でサイズ欄のすぐ上の段に並べるパラメーター(この順。ADR-0038 2章)。 */
const SDWEBUI_ABOVE_SIZE = ['n', 'n_iter']

/** プロバイダーごとの振り分け。`aboveSize` はサイズ欄のすぐ上の段に出す(グリッドの並びには入れない)。 */
export interface ProviderGroupedParams extends GroupedParams {
  aboveSize: ParamDef[]
}

/**
 * プロバイダーに応じて振り分ける。
 * - ComfyUI のパラメーターは、利用者がワークフローの登録時にフォームへ出すと選んだものだけなので、
 *   畳まずに登録順のまま全部を主に出す。
 * - SD WebUI(ADR-0038)のパラメーターは8つほどで、ネガティブプロンプト・サンプラー・ステップ数・
 *   CFG・seed・VAE のどれも毎回のように見て変えるものなので、畳まずにサーバーの順のまま全部を主に出す。
 *   枚数(`n`)とバッチ回数(`n_iter`)だけはグリッドの並びから外し、サイズ欄のすぐ上の段に
 *   この順で並べる(`aboveSize`)。
 * - それ以外(OpenAI)は `splitPrimaryParams`。
 */
export function groupParamsForProvider(provider: string | undefined, defs: ParamDef[]): ProviderGroupedParams {
  if (provider === 'sdwebui') {
    return {
      primary: defs.filter((d) => !SDWEBUI_ABOVE_SIZE.includes(d.name)),
      other: [],
      aboveSize: SDWEBUI_ABOVE_SIZE.flatMap((name) => defs.filter((d) => d.name === name)),
    }
  }
  if (provider === 'comfyui') return { primary: [...defs], other: [], aboveSize: [] }
  return { ...splitPrimaryParams(defs), aboveSize: [] }
}

/** 設定グリッドで2マス分を使うパラメーター(文章の欄と seed の欄)。 */
export function isWideParam(def: ParamDef): boolean {
  if (isRowParam(def)) return true
  // 選択肢が4つ以上のスイッチ(GIF を足したファイル形式)は、半分の幅では文字が切れる。
  if (def.widget === 'segmented' && (def.choices?.length ?? 0) >= 4) return true
  return def.type === 'text' || def.widget === 'seed'
}
