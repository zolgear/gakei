/**
 * 生成・編集フォームの状態とロジック(見た目を持たない)。ADR-0009(2026-09-22 承認)で
 * スタジオが上段/下段レイアウトに変わったのに伴い、旧 `RunForm.tsx` から見た目を分離した。
 * `InputPane.tsx` がこれを使って下段(入力エリア)を描く。
 *
 * operation は利用者に選ばせない。入力画像(role=image)の枚数から `deriveOperation` で
 * 導出し、0枚なら generate、1枚以上なら edit として capabilities を引く。
 *
 * フォームの状態は RunFormContext(model/prompt/params/inputs)を「書き込み先」として
 * 常に反映するが、読み戻すのはマウント時の初期値としてだけにする(そうしないと、他ページからの
 * プリフィルと、このフォーム自身の書き込みが競合して無限ループになる)。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ApiError,
  createRun,
  getCapabilities,
  type CapabilitiesResponse,
  type ModelCapabilities,
  type OperationCapabilities,
  type AssetGroupRow,
  type ProviderEntry,
  type PromptTemplateResponse,
} from '../../api/client'
import { useRunFormContext } from '../../context/useRunFormContext'
import { fmt, msg } from '../../i18n'
import { findProvider, isProviderModelValid } from '../../lib/capabilities'
import { deriveOperation } from './deriveOperation'
import { computeInitialFormValues } from './initialFormState'
import {
  findDroppedParamNames,
  sanitizeRawValues,
  toRawParamValues,
  withSizeParam,
  type RawParamValues,
} from './paramsBuilder'
import {
  paramToSizeState,
  roundSizeStateToMultiple,
  sizeStateForEditInputs,
  sizeToParam,
  validateSizeState,
  type SizeState,
} from './sizeValidation'
import { activeRawParams, buildEnabledParams, findIncompatibleViolations, isFieldEnabled } from './dependencies'
import { fillSeedDefaults } from './seedDefaults'
import { loadSeedMode } from './seedModePrefs'
import { replaceRedrawnInput, switchModel } from './modelSwitch'
import { loadModelSwitchMemory, saveModelSwitchMemory } from './modelSwitchStorage'
import {
  compositeRedrawBlockReason,
  inputCountRequirementMessage,
  isInputCountSatisfied,
  isMaskSatisfied,
  isMaskSupported,
  isOperationSupported,
  isProviderUsable,
  providerUnavailableMessage,
  imageInputsBlockReason,
} from './submitChecks'
import { useUnusableInputAssetIds } from './useDeletedInputAssetIds'
import { computePromptInsertion, type PromptInsertMode } from './promptInsertion'
import { applyMention } from '../prompt-sets/mentionQuery'
import { useAssetGroups } from '../stock/groups/assetGroupQueries'
import { resolveAssetGroupId, withAssetGroupId } from './assetGroupSelection'
import { loadLastAssetGroupId } from '../../context/lastAssetGroupStorage'
import type { RunInputItem } from './types'
import { runFormContentKey, useFormBoundMessage } from './formBoundMessage'
import { droppedParamsText, droppedParamsReason } from './droppedParamsNotice'
import type { RegionBox, RegionKind } from '../../api/client'
import {
  allowedRegionKinds,
  areRegionBoxesValid,
  regionExtraInputCount,
  regionsFollowAction,
  effectiveRegionFrame,
  defaultRegionFrame,
  type RegionFrame,
  regionsSupportedFor,
} from '../regions/regions'
import {
  buildImportedRawParams,
  importTargetDefs,
  resolveImportedFormValues,
  toImportNotice,
  type ImportNotice,
} from '../sdwebui/importParams'
import { buildParameterSetRawParams, resolveParameterSetLoad } from '../parameter-sets/parameterSets'
import { resolveImageSettingsLoad, toSdWebuiResponse } from '../image-settings/imageSettings'
import { resolveRunFormLoad } from './runFormLoad'
import { useIpDeclaration, type IpDeclaration } from '../ip/useIpDeclaration'
import { loadRepeatRaw, parseRepeat, saveRepeatRaw } from './repeat'
import {
  initialSelectionState,
  toPromptSelections,
  type TemplateSelectionState,
} from '../prompt-templates/promptTemplates'

export interface RunFormLogic {
  caps: CapabilitiesResponse | undefined
  capsLoading: boolean
  capsError: boolean

  /** 現在選ばれているプロバイダーの capabilities(未解決の間は undefined)。 */
  providerEntry: ProviderEntry | undefined
  /** サイズ欄の制約。GIF のときは1コマの制約(ADR-0061 2章)。size を取らないプロバイダーは無し。 */
  sizeConstraints: ProviderEntry['size']

  provider: string
  model: string
  /**
   * モデルを選ぶと provider も決まる(ADR-0013: `<optgroup>` はプロバイダー単位)。使えない設定は
   * 新しいモデルに合わせ、そのまま元のモデルに戻せば元の設定に戻す(`modelSwitch.ts`)。変えたことの
   * 短い知らせを返す(無ければ null)。
   */
  selectModel: (provider: string, model: string) => string | null
  prompt: string
  setPrompt: (prompt: string) => void
  /** 現在のプロンプトの文字数。 */
  promptLength: number
  promptMax: number
  /**
   * 系列インスペクターの「プロンプトに挿入/置き換え」用。textarea は制御コンポーネント
   * (`value={prompt}`)なので、DOM を直接書き換えても次の描画で元に戻る。必ずこれ経由で
   * ローカルの `prompt` state を更新する。
   */
  insertPrompt: (text: string, mode: PromptInsertMode, cursorPos: number | null) => void
  /**
   * `@` メンション確定用。`[start, end)` の範囲(`@query` の位置)を `text` で置き換える。
   * `insertPrompt` と同じく `pendingCursor` にカーソル位置(挿入直後)を積む。
   */
  replacePromptRange: (start: number, end: number, text: string) => void
  /**
   * 「新規生成」用。フォーム全体(prompt・provider・model・sizeState・rawParams)を
   * capabilities の初期値(`computeInitialFormValues`)に戻し、`droppedParamsNotice`・
   * `submitError` も消す。inputs はここでは触らない(AppBar が context 側を空にする。
   * ADR-0009「送信後のフォーム」2026-09-24 改訂)。
   */
  resetForm: () => void
  /** `insertPrompt` / `replacePromptRange` 後、state 反映(再描画)を待ってから textarea の
   * カーソル/フォーカスを合わせるための位置。適用したら `clearPendingCursor` で消す。 */
  pendingCursor: number | null
  clearPendingCursor: () => void

  rawParams: RawParamValues
  handleParamChange: (name: string, value: string) => void
  defs: import('../../api/client').ParamDef[]
  conditionalParams: import('../../api/client').ConditionalParam[]
  /** 送る値(無効の項目を未指定にした rawParams)。表示の判定と参考価格に使う。 */
  activeRawParams: RawParamValues
  isFieldEnabledFor: (name: string) => boolean

  sizeState: SizeState
  /** 利用者がサイズ欄で変えたとき用(以後、入力画像を足してもサイズを自動では変えない)。 */
  setSizeState: (state: SizeState) => void

  /**
   * ADR-0022: 出力を入れるグループ。覚えている id をグループ一覧に照らして解決した値
   * (`resolveAssetGroupId`。削除済みなら null=「なし」)で、送信にもこの値を使う。
   */
  assetGroupId: string | null
  setAssetGroupId: (id: string | null) => void
  /** グループ一覧(`updated_at` の新しい順。未取得の間は空)。 */
  assetGroups: AssetGroupRow[]

  /**
   * 繰り返し回数(ADR-0042)の欄の生の値(空欄は 1)。パラメーターセットや「同じ設定で開く」には
   * 入れず、ブラウザのフォームの状態としてだけ覚える(`repeat.ts`)。
   */
  repeatRaw: string
  setRepeatRaw: (raw: string) => void
  /** 送る繰り返し回数。欄の値が範囲外・整数でなければ null(送信できない)。 */
  repeat: number | null

  droppedParamsNotice: string | null
  /**
   * 画像の生成情報を読み込んだ後の「読み込めなかった項目」と注意(ADR-0038 9章)。閉じるか
   * 「新規生成」で消える。
   */
  importNotice: ImportNotice | null
  dismissImportNotice: () => void
  incompatibleErrors: string[]
  sizeValid: boolean
  sizeErrors: string[]

  operation: 'generate' | 'edit'
  /** 選んだモデルが今の operation(入力画像の枚数から導出)に対応していないか。 */
  operationSupported: boolean
  /** 選んだモデルが requires_mask で、マスクの入力が無いか。 */
  maskRequired: boolean
  hasMask: boolean
  /** 選んだモデルの edit がマスクの差し込み先を持つか(supports_mask)。ComfyUI の一部の
   * ワークフローは持たない。false のときはマスクを付けても送信できない。 */
  maskSupported: boolean
  /** 選んだモデルの edit が1枚目に重ねる印(markup)を受けるか。受ければスケッチの線を印で送る
   * (ADR-0010、2026-11-05 追記)。 */
  markupSupported: boolean
  /** 選んだプロバイダーが今使えるか(接続できない等)。使えなければ理由を持つ。 */
  providerAvailable: boolean
  providerUnavailableReason: string | null
  maxInputImages: number
  /** 選んだモデルが入力画像を受けるか(edit を持つか。capabilities を読めていない間は true)。 */
  inputsUsable: boolean
  /** 入力画像の枚数で送信を止める理由(受けないモデルに画像が残っている、上限を超えている)。 */
  inputsBlockReason: string | null
  maxInputImageBytes: number
  maxMaskBytes: number
  imageInputCount: number
  hasDeletedInputs: boolean
  /** 入力に、Mod の判定で使えない画像(画像なし、または deny)がある(ADR-0051 4章)。 */
  hasBlockedInputs: boolean
  /** 入力にアニメーション GIF がある(ADR-0061 6章)。 */
  hasAnimatedInputs: boolean
  /**
   * 選んだモデルの edit が「ちょうどN枚」を要求するときの N(min_input_images === max_input_images
   * かつ 1 より大きいとき。ComfyUI の画像の枠)。それ以外(OpenAI/Fake 等、枚数に幅がある)は null。
   * 入力ストリップ付近の「入力画像 k / N 枚」表示に使う。
   */
  exactInputImagesRequired: number | null
  /** ちょうどの枚数が必要なモデルで枚数が足りないときのブロック理由(足りていれば null)。 */
  inputCountRequirementReason: string | null

  inputs: RunInputItem[]
  setInputs: (inputs: RunInputItem[]) => void

  /**
   * 領域の指示(ADR-0053)。主たる入力に付けた四角(API の形)。主たる入力が変わる、または
   * 四角を受けないプロバイダー・モデルに切り替えると、自動で外して `regionsNotice` で知らせる。
   */
  regions: RegionBox[]
  /**
   * 四角を付ける(空の配列なら外す)。`frame` は四角を描いた土台(省けば今の土台。ADR-0053 1章
   * 「四角の土台を選ぶ」)。
   */
  setRegions: (regions: RegionBox[], frame?: RegionFrame) => void
  clearRegions: () => void
  /**
   * 今の操作で四角を付けられるか(受けなければ「領域」を出さない)。入力画像があれば Edit が受けるか、
   * 無ければ入力画像の要らない操作(ComfyUI)が受けるか。
   */
  regionsSupported: boolean
  /**
   * 四角の今の土台(ADR-0053 1章「四角の土台を選ぶ」)。四角が無ければ、新しく描くときの既定
   * (入力画像があれば1枚目、無ければ白紙)。
   */
  regionsFrame: RegionFrame
  /**
   * 四角を白紙(出力の大きさ)に描くか(`regionsFrame` が `output`。入力画像の無い Run と、入力画像が
   * あって白紙を選んだ Run。ADR-0053 6章・1章)。true なら主たる入力に付かない(`regionsAssetId` は null)。
   */
  regionsBlank: boolean
  /**
   * 出力の大きさの決まり方(capabilities の `output_size`。ComfyUI。ADR-0053 6章)。白紙の大きさを
   * フォームの今の値から計算するのに使う。分からなければ null。
   */
  regionsOutputSize: import('../../api/client').OutputSizeRule | null
  /** 四角の渡し方(`image_and_text` なら、画面に「画像と文で送る」ことを示す)。 */
  regionsDelivery: string | null
  /** 札で選べる種類(capabilities の `regions_kinds`。白紙の土台では「変える」「足す」だけ)。 */
  regionsKinds: Record<RegionFrame, readonly RegionKind[]>
  /** 四角ごとの参照画像を使えるか。 */
  regionsReferenceImages: boolean
  /** 四角を自動で外したときの案内。 */
  regionsNotice: string | null
  /** 四角を付けたときにサーバーが入力に足す画像の数(四角を描いた画像と、入力に無い参照画像)。 */
  regionExtraInputs: number
  /** 送信を止める、四角についての理由(無ければ null)。 */
  regionsBlockReason: string | null
  /** 配置の結果を出力サイズに合わせて描き直している間の、送信を止める理由(ADR-0050 5章)。 */
  compositeRedrawReason: string | null
  /** 配置の描き直しの開始・終了を知らせる(入力画像の側から呼ぶ)。 */
  setCompositeRedrawing: (redrawing: boolean) => void
  /** 配置の描き直しで入力の画像を差し替えたことを知らせる(利用者の変更と区別するため)。 */
  noteCompositeRedrawn: (inputId: string, previousAssetId: string, assetId: string) => void

  /**
   * プロンプトテンプレート(実験)。テンプレートを選んでいる間は「テンプレートモード」で、
   * プロンプト欄の代わりにスロットの選択を出し、`POST /api/runs` には `prompt` ではなく
   * `prompt_template` を送る(排他)。null なら今までどおり。
   */
  promptTemplate: PromptTemplateMode | null
  setTemplateSelections: (selections: TemplateSelectionState) => void
  clearPromptTemplate: () => void
  /**
   * テンプレートの組み立ての結果(プレビュー)。選択の UI が build を呼んで報告する。
   * 送信できるか(空のプロンプトを送らない)と参考価格の文字数に使う。
   */
  templatePreview: TemplatePreview | null
  setTemplatePreview: (preview: TemplatePreview | null) => void

  canSubmit: boolean
  /** IP 素材と派生物を入力にするときの申告(ADR-0059 5章)。 */
  ipDeclaration: IpDeclaration
  submitError: string | null
  isSubmitting: boolean
  submit: () => void
}

/** テンプレートモードの状態(選んだテンプレートと、スロット・組み合わせの選択)。 */
export interface PromptTemplateMode {
  template: PromptTemplateResponse
  selections: TemplateSelectionState
}

/** 組み立ての結果のうち、フォームが判断に使う分。 */
export interface TemplatePreview {
  prompt: string
}

export function useRunFormLogic(
  /** 作った Run の id(積んだ順。繰り返し回数が 1 なら1件)。 */
  onRunCreated: (runIds: string[]) => void,
  onSubmitSuccess?: () => void,
): RunFormLogic {
  const queryClient = useQueryClient()
  const {
    formState,
    setFormState,
    pendingPromptInsert,
    clearPendingPromptInsert,
    pendingFormLoad,
    clearPendingFormLoad,
  } = useRunFormContext()

  // マウント時点の値だけを初期値として使う(以降 context から読み戻さない)。
  const initialRef = useRef(formState)

  const capsQuery = useQuery({ queryKey: ['capabilities'], queryFn: getCapabilities })
  const caps = capsQuery.data

  const [provider, setProvider] = useState<string>(initialRef.current.provider)
  const [model, setModel] = useState<string>(initialRef.current.model)
  const [prompt, setPrompt] = useState<string>(initialRef.current.prompt)
  // ref は insertPrompt/replacePromptRange(useCallback([]) で identity を固定している)から
  // 最新値を読むために持つ。
  const promptRef = useRef(prompt)
  promptRef.current = prompt
  const [pendingCursor, setPendingCursor] = useState<number | null>(null)
  const [rawParams, setRawParams] = useState<RawParamValues>({})
  // パラメーターセットの読み込み(ADR-0040)で、今の seed の欄の値を引き継ぐために最新値を読む。
  const rawParamsRef = useRef(rawParams)
  rawParamsRef.current = rawParams
  const [sizeState, setSizeState] = useState<SizeState>(() =>
    paramToSizeState(initialRef.current.params.size),
  )
  // 利用者がサイズ欄で自分で変えたか。変えた後は、入力画像を足したときの自動の切り替え
  // (`sizeStateForEditInputs`)をしない。「新規生成」で戻す。
  const [sizeTouchedByUser, setSizeTouchedByUser] = useState(false)
  const setSizeStateByUser = useCallback((state: SizeState) => {
    setSizeTouchedByUser(true)
    setSizeState(state)
  }, [])
  // ADR-0022: 覚えているグループ id(削除済みかもしれない)。表示・送信には一覧で解決した
  // resolvedAssetGroupId を使い、ここは書き換えない(effect で掃除すると setState-in-effect になる)。
  const [assetGroupId, setAssetGroupId] = useState<string | null>(initialRef.current.assetGroupId ?? null)
  const assetGroupsQuery = useAssetGroups()
  // 一覧が未取得の間は undefined のままにする(resolveAssetGroupId が「確かめられない」と扱う)。
  const loadedAssetGroups = assetGroupsQuery.data ? (assetGroupsQuery.data.items ?? []) : undefined
  const assetGroups = loadedAssetGroups ?? []
  const resolvedAssetGroupId = resolveAssetGroupId(assetGroupId, loadedAssetGroups)
  const [repeatRaw, setRepeatRawState] = useState<string>(loadRepeatRaw)
  const setRepeatRaw = useCallback((raw: string) => {
    setRepeatRawState(raw)
    saveRepeatRaw(raw)
  }, [])
  const repeat = parseRepeat(repeatRaw)
  // プロンプトテンプレート(実験)。サイドバーのパネルから `requestFormLoad` で入る。
  const [promptTemplate, setPromptTemplate] = useState<PromptTemplateMode | null>(null)
  const [templatePreview, setTemplatePreview] = useState<TemplatePreview | null>(null)
  // 送信して断られたエラー、モデルの切り替えなどで外した項目・四角の知らせは、フォームの内容が
  // 変わったら消す(送信できない理由は状態から毎回計算する)。
  const formContentKey = runFormContentKey({
    provider,
    model,
    prompt,
    rawParams,
    sizeState,
    inputs: formState.inputs,
    regions: formState.regions,
    repeatRaw,
    assetGroupId,
    promptTemplate,
  })
  const [submitError, setSubmitError] = useFormBoundMessage<string>(formContentKey)
  const [droppedParamsNotice, setDroppedParamsNotice] = useFormBoundMessage<string>(formContentKey)
  const [regionsNotice, setRegionsNotice] = useFormBoundMessage<string>(formContentKey)
  const [importNotice, setImportNotice] = useState<ImportNotice | null>(null)
  const didInitParamsRef = useRef(false)

  const hasMask = formState.inputs.some((i) => i.role === 'mask')

  // ADR-0013: capabilities はプロバイダーの一覧になった。まず今選んでいる provider の
  // capabilities(providerEntry)を引き、その中からモデルを探す。
  const providerEntry: ProviderEntry | undefined = findProvider(caps, provider)
  const modelCaps: ModelCapabilities | undefined = providerEntry?.models.find((m) => m.model === model)
  // operation は入力画像の枚数から導出する(利用者には選ばせない)。edit を持たないモデル(入力画像を
  // 受けない)では、入力画像が残っていても generate(送信は入力画像の理由で止める)。
  const operation = deriveOperation(formState.inputs, modelCaps)
  const opCaps: OperationCapabilities | undefined = modelCaps?.operations.find(
    (o) => o.operation === operation,
  )
  const defs = useMemo(() => opCaps?.params ?? [], [opCaps])

  // 入力画像パネルの上限は常に edit の枚数を使う(0枚の時点でも「追加できる」必要があるため、
  // 導出後の operation=generate の上限(0枚)を使ってはいけない)。
  const editOpCaps = modelCaps?.operations.find((o) => o.operation === 'edit')
  const maxInputImages = editOpCaps?.max_input_images ?? 0
  // 入力画像を受けるモデルか(capabilities を読めていない間は受けるとみなす)。
  const inputsUsable = !modelCaps || maxInputImages > 0
  // ちょうどの枚数が必要なワークフロー(ComfyUI の画像の枠)だけ N を持つ。OpenAI/Fake のように
  // 1〜16枚の幅がある場合や、edit 自体が無いモデルでは null(表示側は通常の上限表示のままにする)。
  const exactInputImagesRequired =
    editOpCaps && editOpCaps.min_input_images > 1 && editOpCaps.min_input_images === editOpCaps.max_input_images
      ? editOpCaps.min_input_images
      : null

  // capabilities 読み込み後、provider/model が未選択、または選ばれているが現在の capabilities
  // に存在しない(localStorage から復元した値が古い・別環境のものだった、選んでいたプロバイダーが
  // 無効化された等)なら、capabilities の初期値(default_provider / default_model / default_size /
  // form_default)を適用する。
  useEffect(() => {
    if (!caps) return
    if (isProviderModelValid(caps, provider, model)) return
    const initial = computeInitialFormValues(caps)
    initialRef.current = {
      ...initialRef.current,
      provider: initial.provider,
      model: initial.model,
      params: initial.params,
    }
    setProvider(initial.provider)
    setModel(initial.model)
    setSizeState(paramToSizeState(initial.params.size))
  }, [caps, provider, model])

  // defs が初めて揃ったら初期値(プリフィル。localStorage からの復元や「同じ設定で再実行」等)
  // から rawParams を作る。sanitizeRawValues を通すことで、現在の capabilities に無いキー・
  // 選択肢(モデル切り替えや環境差で古くなった値)はここで落とす。続けて fillSeedDefaults で、
  // 記憶している seed モード(seedModePrefs、ワークフローに依存しない)が「固定」かつ値がまだ
  // 無い(新規フォーム、seed 付きモデル/ワークフローへの切り替え直後、seed の無い下書きの復元)
  // seed 欄に乱数を埋める。値が既にある(「同じ設定で再実行」で固定された seed、seed 入りの
  // 下書き)場合やモードが「ランダム」の場合は何もしない。
  // 前に defs を当てたときのプロバイダー・モデル。外した項目の知らせで、モデルの切り替えと
  // 入力の変化(同じモデルで操作が変わった)を分ける。
  const defsScopeRef = useRef({ provider, model })
  useEffect(() => {
    if (defs.length === 0) return
    const seedMode = loadSeedMode()
    const reason = droppedParamsReason(defsScopeRef.current, { provider, model })
    defsScopeRef.current = { provider, model }
    if (!didInitParamsRef.current) {
      const initialRaw = toRawParamValues(defs, initialRef.current.params)
      const sanitized = sanitizeRawValues(defs, initialRaw)
      const notice = droppedParamsText(findDroppedParamNames(initialRaw, sanitized), 'settings')
      if (notice !== null) setDroppedParamsNotice(notice)
      setRawParams(fillSeedDefaults(defs, sanitized, seedMode))
      didInitParamsRef.current = true
      return
    }
    setRawParams((prevRawParams) => {
      const next = sanitizeRawValues(defs, prevRawParams)
      setDroppedParamsNotice(droppedParamsText(findDroppedParamNames(prevRawParams, next), reason))
      return fillSeedDefaults(defs, next, seedMode)
    })
    // defs は model/operation が変わった時だけ中身が変わる想定。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defs])

  // ローカルの状態を context へ書き込む(他ページから読める最新値にしておく)。inputs は
  // このフックでは触らず、setInputs 経由で呼び出し側が直接 context に書き込む。
  // 無効の項目(マスクが無いときの mask_only、高解像度補助がオフのときの hr_*、conditional_params
  // など)は送らない。値は rawParams に残すので、有効に戻せば元の値で使える。
  const conditionalParams = useMemo(() => providerEntry?.conditional_params ?? [], [providerEntry])
  useEffect(() => {
    const params = withSizeParam(
      buildEnabledParams(defs, rawParams, conditionalParams, hasMask),
      sizeToParam(sizeState),
    )
    setFormState({
      provider,
      model,
      prompt,
      params,
      inputs: formState.inputs,
      assetGroupId,
      regions: formState.regions,
      regionsAssetId: formState.regionsAssetId,
      regionsFrame: formState.regionsFrame,
    })
    // formState.inputs・regions はここでは変更しないので依存に含めない(無限ループ回避)。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, model, prompt, rawParams, sizeState, defs, assetGroupId, hasMask, conditionalParams])

  const activeRaw = useMemo(
    () => activeRawParams(defs, rawParams, conditionalParams, { hasMask }),
    [defs, rawParams, conditionalParams, hasMask],
  )
  const incompatibleErrors = providerEntry
    ? findIncompatibleViolations(defs, activeRaw, providerEntry.incompatible_pairs ?? [])
    : []
  // 16の倍数への丸めは blur・送信時に自動で行われるため、検証も「丸めた後」の値に対して行う
  // (丸めれば解消される「16の倍数でない」エラーを、丸める前の一時的な入力値で出さないため)。
  // size が null のプロバイダー(ComfyUI 等)は size パラメータを取らない(SizeInput 自体を
  // 呼び出し側が隠す)ので、常に有効とする。
  // ADR-0061 2章: GIF のときのサイズは1コマの大きさなので、1コマの制約で確かめる。
  const sizeConstraints =
    activeRaw.output_format === 'gif' && providerEntry?.gif_frame_size
      ? providerEntry.gif_frame_size
      : providerEntry?.size
  const sizeValidation = sizeConstraints
    ? validateSizeState(sizeConstraints, roundSizeStateToMultiple(sizeConstraints, sizeState))
    : { valid: true, errors: [] as string[] }
  const promptMax = providerEntry?.prompt_max_length ?? 32_000
  // テンプレートモード(実験)では、プロンプト欄ではなく組み立ての結果を見る。
  const effectivePrompt = promptTemplate !== null ? (templatePreview?.prompt ?? '') : prompt
  const promptLength = effectivePrompt.length
  const promptValid = effectivePrompt.length > 0 && effectivePrompt.length <= promptMax

  const imageInputCount = formState.inputs.filter((i) => i.role === 'image').length
  // 入力画像を足した(0 枚 → 1 枚以上)とき、auto を受け付けないプロバイダー(SD WebUI)で
  // サイズが既定の幅×高さのままなら「未指定」にし、サーバーに入力画像の寸法から決めさせる
  // (ADR-0038 2章)。描画中に前回の値と比べる(effect で setState しない)。初期表示の入力画像
  // (「同じ設定で再実行」など)は「足した」に当たらないので、記録のサイズを変えない。
  const hasImageInputs = imageInputCount > 0
  const [prevHasImageInputs, setPrevHasImageInputs] = useState(hasImageInputs)
  if (hasImageInputs !== prevHasImageInputs) {
    setPrevHasImageInputs(hasImageInputs)
    if (hasImageInputs) {
      const next = sizeStateForEditInputs(providerEntry?.size, sizeState, sizeTouchedByUser)
      if (next) setSizeState(next)
    }
  }
  const editInputsValid = imageInputCount <= maxInputImages
  const inputsBlockReason = modelCaps ? imageInputsBlockReason(imageInputCount, maxInputImages) : null
  const inputCountRequirementReason = inputCountRequirementMessage(opCaps, operation, imageInputCount)
  const unusableInputAssetIds = useUnusableInputAssetIds(formState.inputs)
  const hasDeletedInputs = unusableInputAssetIds.deleted.length > 0
  // Mod の判定で入力に使えない画像(ADR-0051 4章)。サーバーは 409 にするので、送る前に止める。
  const hasBlockedInputs = unusableInputAssetIds.blocked.length > 0
  // アニメーション GIF(ADR-0061 6章)。サーバーは 422 にするので、送る前に止める。
  const hasAnimatedInputs = unusableInputAssetIds.animated.length > 0

  const operationSupported = isOperationSupported(opCaps)
  const maskRequired = opCaps?.requires_mask ?? false
  // opCaps 未解決(読み込み中)の間は妨げない(operationSupported 側で別途止まる)。
  const maskSupported = opCaps?.supports_mask ?? true
  const markupSupported = opCaps?.supports_markup ?? false
  const providerAvailable = isProviderUsable(providerEntry)
  const providerUnavailableReason = providerUnavailableMessage(providerEntry)

  function setInputs(next: RunInputItem[]) {
    setFormState({ ...formState, inputs: next })
  }

  // 領域の指示(ADR-0053)。四角は主たる入力(position 0 の画像)ごとのもの。
  // 入力画像を受けないモデルでは、入力画像が残っていても1枚目は無いものとして白紙に描く。
  const primaryAssetId = inputsUsable
    ? (formState.inputs
        .filter((i) => i.role === 'image')
        .sort((a, b) => a.position - b.position)[0]?.assetId ?? null)
    : null
  // 四角は今の操作の capabilities で決める。入力画像があれば Edit(主たる入力の上)、無ければ
  // Generate(出力の大きさの白紙の上。入力画像を要らないと答える操作だけ。ComfyUI と OpenAI。
  // OpenAI はサーバーが白紙の配置図を作って Edit で送る。ADR-0053 5章・6章)。
  const regionOpCaps = operation === 'edit' ? editOpCaps : opCaps
  const regionsSupported = regionsSupportedFor(operation, regionOpCaps)
  // 四角の土台(ADR-0053 1章「四角の土台を選ぶ」)。四角があればその土台(1枚目が無ければ白紙)、
  // 無ければ新しく描くときの既定。
  const regionsFrame: RegionFrame =
    formState.regions.length > 0
      ? effectiveRegionFrame(formState.regionsFrame, primaryAssetId)
      : defaultRegionFrame(primaryAssetId)
  const regionsBlank = regionsSupported && regionsFrame === 'output'
  // 四角の送り方。印(markup)は1つしか送れず、マスクとも同時に送れないので、マスクかスケッチの線が
  // あればサーバーは「画像と文」に戻す(ADR-0053 5章、ADR-0010。2026-11-05 追記)。
  const capsRegionsDelivery = regionOpCaps?.regions_delivery ?? null
  const regionsDelivery =
    capsRegionsDelivery === 'markup' && formState.inputs.some((i) => i.role === 'mask' || i.role === 'markup')
      ? 'image_and_text'
      : capsRegionsDelivery
  const regionsOutputSize = regionOpCaps?.output_size ?? null
  const regionsKinds = useMemo(
    () => ({ input: allowedRegionKinds(regionOpCaps, 'input'), output: allowedRegionKinds(regionOpCaps, 'output') }),
    [regionOpCaps],
  )
  const regionsReferenceImages = regionOpCaps?.regions_reference_images ?? false
  const [compositeRedrawing, setCompositeRedrawing] = useState(false)
  // 主たる入力が変わっても四角は外さず、割合のまま移す(座標はどちらも 0〜1 の割合。ADR-0053 1章)。
  // 1枚目の上の四角は新しい1枚目の上へ(1枚目を外して白紙になったら白紙へ)、白紙の四角は入力画像を
  // 足しても外しても白紙のまま。外すのは、四角を受けないモデル・選べない種類や参照画像のあるモデルに
  // 切り替えたとき(白紙では「残す」「消す」「動かす」を選べない。capabilities を読めてから判断する)だけ。
  const regionsAction = regionsFollowAction({
    boxes: formState.regions,
    frame: formState.regionsFrame,
    regionsAssetId: formState.regionsAssetId,
    primaryAssetId,
    capsLoaded: Boolean(caps && modelCaps),
    supported: regionsSupported,
    opCaps: regionOpCaps,
    inputsUsable,
  })
  const regionsClearReason: 'unsupported' | null = regionsAction.action === 'clear' ? 'unsupported' : null
  const adoptFrame = regionsAction.action === 'adopt' ? regionsAction.frame : null
  const adoptAssetId = regionsAction.action === 'adopt' ? regionsAction.regionsAssetId : null
  useEffect(() => {
    if (regionsClearReason === null) {
      if (adoptFrame !== null) setFormState({ ...formState, regionsFrame: adoptFrame, regionsAssetId: adoptAssetId })
      return
    }
    setFormState({ ...formState, regions: [], regionsAssetId: null })
    setRegionsNotice(msg().regions.form.clearedUnsupported)
  }, [regionsClearReason, adoptFrame, adoptAssetId, formState, setFormState, setRegionsNotice])

  function setRegions(next: RegionBox[], frame?: RegionFrame) {
    setRegionsNotice(null)
    const nextFrame = effectiveRegionFrame(frame ?? regionsFrame, primaryAssetId)
    setFormState({
      ...formState,
      regions: next,
      regionsFrame: nextFrame,
      regionsAssetId: next.length > 0 && nextFrame === 'input' ? primaryAssetId : null,
    })
  }

  function clearRegions() {
    setRegionsNotice(null)
    setFormState({ ...formState, regions: [], regionsAssetId: null })
  }

  const regionsActive = regionsClearReason === null && formState.regions.length > 0 && regionsSupported
  const imageInputAssetIds = formState.inputs.filter((i) => i.role === 'image').map((i) => i.assetId)
  // 入力に画像を足すのは「画像と文」と印(markup)だけ(ComfyUI は四角をそのまま差し込む)。印は
  // 画像の列に入らないので、参照画像だけを数える。マスクのある Run と白紙の土台では、サーバーが
  // 「画像と文」に戻すので、四角を描いた画像も数える(ADR-0053 5章、2026-11-05 追記)。
  const markupFallsBack = hasMask || regionsBlank
  const regionExtraInputs =
    regionsActive && regionsDelivery === 'image_and_text'
      ? regionExtraInputCount(formState.regions, imageInputAssetIds)
      : regionsActive && regionsDelivery === 'markup'
        ? regionExtraInputCount(formState.regions, imageInputAssetIds, markupFallsBack)
        : 0
  let regionsBlockReason: string | null = null
  if (regionsActive) {
    if (!areRegionBoxesValid(formState.regions)) regionsBlockReason = msg().regions.form.invalid
    // 四角で足す画像が無ければ、枚数の超過は入力画像の理由(`inputsBlockReason`)だけで伝える。
    else if (regionExtraInputs > 0 && imageInputCount + regionExtraInputs > maxInputImages) {
      regionsBlockReason = fmt(msg().regions.form.tooManyInputs, {
        max: maxInputImages,
        extra: regionExtraInputs,
        count: imageInputCount + regionExtraInputs,
      })
    }
  }

  // ref 経由で最新の prompt を読むことで、依存配列を空にして identity を安定させる
  // (呼び出し側(ResultPane)が毎打鍵で再レンダーされないように)。
  const insertPrompt = useCallback((text: string, mode: PromptInsertMode, cursorPos: number | null) => {
    const result = computePromptInsertion(promptRef.current, text, mode, cursorPos)
    setPrompt(result.text)
    setPendingCursor(result.cursor)
  }, [])

  const replacePromptRange = useCallback((start: number, end: number, text: string) => {
    const result = applyMention(promptRef.current, { start, end }, text)
    setPrompt(result.text)
    setPendingCursor(result.cursor)
  }, [])

  const clearPendingCursor = useCallback(() => setPendingCursor(null), [])

  // 「新規生成」用。フォーム全体(provider・model・sizeState・rawParams)を capabilities の
  // 初期値(`computeInitialFormValues`)に戻す(ADR-0009「送信後のフォーム」2026-09-24 改訂)。
  // inputs は AppBar が context 側を直接空にするので、ここでは触らない。caps が未取得
  // (読み込み中に押された場合)なら prompt/エラー類だけ空にしておき、後段(「provider/model
  // 未選択なら初期値を適用する」既存 effect)に委ねる。
  // seed(widget: 'seed')の欄は、defs が変わらない(同じ provider/model に戻る)場合は
  // 「defs が初めて揃ったら初期値を作る」effect が再実行されないため、ここで
  // fillSeedDefaults を直接呼んで記憶している seed モードを反映する。
  function resetForm() {
    setPrompt('')
    // グループは初期値(なし)ではなく、最後に選んだグループに戻す(ADR-0022。削除済みなら
    // resolveAssetGroupId が「なし」にする)。
    setAssetGroupId(loadLastAssetGroupId())
    setSubmitError(null)
    setDroppedParamsNotice(null)
    setImportNotice(null)
    // 繰り返し回数も初期値(1)に戻す。
    setRepeatRaw('')
    if (!caps) return
    const initial = computeInitialFormValues(caps)
    const initialProviderEntry = findProvider(caps, initial.provider)
    const initialModelCaps = initialProviderEntry?.models.find((m) => m.model === initial.model)
    const initialGenerateDefs =
      initialModelCaps?.operations.find((o) => o.operation === 'generate')?.params ?? []
    const initialRaw = sanitizeRawValues(initialGenerateDefs, toRawParamValues(initialGenerateDefs, initial.params))
    initialRef.current = {
      ...initialRef.current,
      provider: initial.provider,
      model: initial.model,
      params: initial.params,
    }
    setProvider(initial.provider)
    setModel(initial.model)
    setSizeState(paramToSizeState(initial.params.size))
    setSizeTouchedByUser(false)
    setRawParams(fillSeedDefaults(initialGenerateDefs, initialRaw, loadSeedMode()))
    // テンプレートモード(実験)も解除する。
    setPromptTemplate(null)
    setTemplatePreview(null)
  }

  // スタジオの外からの挿入・置き換えのリクエスト(サイドバーのプロンプトセットの「末尾に追加」、
  // ビューア・Run 詳細の「最終プロンプト」の挿入・置き換え)を消費する。スタジオが未マウント
  // の間はリクエストが context に残り、マウント後(この effect が初めて走るのは、
  // 同じ render で上の useState 初期化(initialRef からの prompt 復元)が終わった後)に反映する。
  // nonce で同じリクエストの二重消費を防ぐ。
  const consumedInsertNonceRef = useRef<number | null>(null)
  useEffect(() => {
    if (!pendingPromptInsert) return
    if (consumedInsertNonceRef.current === pendingPromptInsert.nonce) return
    consumedInsertNonceRef.current = pendingPromptInsert.nonce
    insertPrompt(pendingPromptInsert.text, pendingPromptInsert.mode, null)
    clearPendingPromptInsert()
  }, [pendingPromptInsert, insertPrompt, clearPendingPromptInsert])

  // フォームへの読み込み。画像の生成情報から SD WebUI のフォームへ(ADR-0038 9章)、
  // パラメーターセットから(ADR-0040)、Run 詳細の「同じ設定で新規作成」から。プロンプトの
  // 置き換えの確認は積む側(読み込みのダイアログ、ビューア、サイドバー)で済んでいる。
  // capabilities が揃うまで待つ。パラメーターは、入れる先のモデル・操作の定義でここで作る
  // (同じモデルのままでは defs の effect が走らないため。「新規生成」の resetForm と同じやり方)。
  // 入力画像は変えない(「同じ設定で新規作成」の入力画像は、積む側が context に書く)。
  const consumedFormLoadNonceRef = useRef<number | null>(null)
  useEffect(() => {
    if (!pendingFormLoad || !caps) return
    if (consumedFormLoadNonceRef.current === pendingFormLoad.nonce) return
    consumedFormLoadNonceRef.current = pendingFormLoad.nonce
    clearPendingFormLoad()
    const pending = pendingFormLoad.request
    // A1111 形式の画像からの読み込み(ADR-0038 11章)は、9章の SD WebUI の読み込みと同じに扱う。
    const request: typeof pending =
      pending.kind === 'imageSettings' && pending.response.source === 'a1111'
        ? { kind: 'sdwebui', response: toSdWebuiResponse(pending.response) }
        : pending

    // プロンプトテンプレート(実験)。テンプレートモードに入る(null は解除)。プロンプト欄の
    // ローカルの値は触らない(解除したら元のプロンプトに戻る)。
    if (request.kind === 'promptTemplate') {
      setPromptTemplate(
        request.template === null
          ? null
          : { template: request.template, selections: initialSelectionState(request.template) },
      )
      setTemplatePreview(null)
      setSubmitError(null)
      return
    }

    // Run 詳細の「同じ設定で新規作成」。フォームがマウントされたまま(スタジオの結果エリアの
    // Run 詳細から押した)でも入るように、ここでローカルの状態を Run の値で作り直す。入力画像は
    // 積む側が context に書いている。パラメーターの定義が見つからない(プロバイダーが無効、
    // モデルが一覧に無い)ときは、マウント時と同じく上の effect が capabilities の初期値に戻す。
    // アシスタントの `update_form` とその「元に戻す」(ADR-0048 11章)も、フォームの全体の値を
    // 積むので同じ扱いにする。
    if (request.kind === 'run' || request.kind === 'assistant') {
      const state = request.state
      const values = resolveRunFormLoad(state, caps, loadSeedMode())
      initialRef.current = { ...initialRef.current, ...state }
      didInitParamsRef.current = values.rawParams !== null
      setProvider(values.provider)
      setModel(values.model)
      setPrompt(values.prompt)
      setSizeState(values.sizeState)
      // Run のサイズは意図したものなので、入力画像があっても自動では変えない。
      setSizeTouchedByUser(true)
      if (values.rawParams !== null) setRawParams(values.rawParams)
      setAssetGroupId(state.assetGroupId)
      setSubmitError(null)
      setImportNotice(null)
      setDroppedParamsNotice(droppedParamsText(values.droppedNames, 'settings'))
      return
    }

    let next: {
      provider: string
      model: string
      prompt: string | null
      sizeState: SizeState
      rawParams: RawParamValues
      params: Record<string, string | number | boolean>
      notice: ImportNotice
    }
    if (request.kind === 'sdwebui') {
      const values = resolveImportedFormValues(request.response, caps, { provider, model })
      if (!values) {
        setSubmitError(msg().sdwebui.importParams.noModels)
        return
      }
      const targetDefs = importTargetDefs(caps, values, operation)
      next = {
        provider: values.provider,
        model: values.model,
        prompt: values.prompt,
        sizeState: paramToSizeState(values.size),
        rawParams: buildImportedRawParams(targetDefs, values.params, loadSeedMode()),
        params: values.params,
        notice: toImportNotice(request.response),
      }
    } else if (request.kind === 'imageSettings') {
      // GAKEI・ComfyUI の画像(ADR-0038 11章)。モデルが選べなければ読み込まない。操作は入れる先の
      // モデルと今の入力画像から決める。
      const resolved = resolveImageSettingsLoad(request.response, caps, formState.inputs)
      if (!resolved.ok) {
        setSubmitError(resolved.reason)
        return
      }
      next = {
        provider: resolved.provider,
        model: resolved.model,
        prompt: resolved.prompt,
        sizeState: resolved.sizeState,
        rawParams: buildImportedRawParams(resolved.targetDefs, resolved.params, loadSeedMode()),
        params: resolved.params,
        notice: resolved.notice,
      }
    } else {
      const resolved = resolveParameterSetLoad(request.set, caps, { provider, model }, operation)
      if (!resolved.ok) {
        setSubmitError(resolved.reason)
        return
      }
      next = {
        provider: resolved.provider,
        model: resolved.model,
        prompt: resolved.prompt,
        sizeState: resolved.sizeState,
        rawParams: buildParameterSetRawParams(
          resolved.targetDefs,
          resolved.params,
          rawParamsRef.current,
          loadSeedMode(),
        ),
        params: resolved.params,
        notice: resolved.notice,
      }
    }

    initialRef.current = {
      ...initialRef.current,
      provider: next.provider,
      model: next.model,
      prompt: next.prompt ?? initialRef.current.prompt,
      params: next.params,
    }
    didInitParamsRef.current = true
    setProvider(next.provider)
    setModel(next.model)
    // null はプロンプトを保存していないパラメーターセット(今のプロンプトのまま)。
    if (next.prompt !== null) setPrompt(next.prompt)
    setSizeState(next.sizeState)
    // 読み込んだサイズは意図したものなので、入力画像を足しても自動では変えない。
    setSizeTouchedByUser(true)
    setRawParams(next.rawParams)
    setSubmitError(null)
    setDroppedParamsNotice(null)
    setImportNotice(next.notice)
    // provider・model・operation は消費した時点の値だけを使う(変わるたびに走らせない)。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingFormLoad, caps, clearPendingFormLoad])

  const mutation = useMutation({
    mutationFn: createRun,
    onSuccess: (res) => {
      setSubmitError(null)
      setDroppedParamsNotice(null)
      setRegionsNotice(null)
      // 生成したら、モデルを切り替える前の設定には戻さない。
      saveModelSwitchMemory(null)
      // 送信してもフォームは何も変えない(ADR-0009「送信後のフォーム」2026-09-24 改訂)。
      // prompt・inputs(マスク含む)・provider・model・params はそのまま残す。
      queryClient.invalidateQueries({ queryKey: ['runs'] })
      onRunCreated(res.runs.length > 0 ? res.runs.map((r) => r.id) : [res.id])
      onSubmitSuccess?.()
    },
    onError: (err: unknown) => {
      setSubmitError(err instanceof ApiError ? err.message : msg().runForm.runFormLogic.submitFailedDefault)
      // 409 は、入力の画像が Mod の判定で使えなくなった(ADR-0051 4章)ことがある。入力の詳細を
      // 取り直し、該当する入力を「画像なし(拒否)」などの表示に切り替える。
      if (err instanceof ApiError && err.status === 409) {
        for (const input of formState.inputs) {
          void queryClient.invalidateQueries({ queryKey: ['asset', input.assetId] })
        }
      }
    },
  })

  const setTemplateSelections = useCallback((selections: TemplateSelectionState) => {
    setPromptTemplate((prev) => (prev === null ? prev : { ...prev, selections }))
  }, [])

  const clearPromptTemplate = useCallback(() => {
    setPromptTemplate(null)
    setTemplatePreview(null)
  }, [])

  function handleParamChange(name: string, value: string) {
    setRawParams((prev) => ({ ...prev, [name]: value }))
  }

  function selectModel(nextProvider: string, nextModel: string): string | null {
    const { settings, memory, message } = switchModel(
      caps,
      {
        provider,
        model,
        rawParams,
        sizeState,
        sizeTouchedByUser,
        inputs: formState.inputs,
        regions: formState.regions,
        regionsAssetId: formState.regionsAssetId,
        regionsFrame: formState.regionsFrame,
      },
      loadModelSwitchMemory(),
      nextProvider,
      nextModel,
      loadSeedMode(),
    )
    saveModelSwitchMemory(memory)
    // 項目の無いモデルで開いた後は、まだ初期化していない。defs の effect に初期値で上書きさせない。
    didInitParamsRef.current = true
    setProvider(settings.provider)
    setModel(settings.model)
    setRawParams(settings.rawParams)
    setSizeState(settings.sizeState)
    setSizeTouchedByUser(settings.sizeTouchedByUser)
    // 入力画像が戻っても「足した」とは扱わない(戻したサイズを変えない)。
    setPrevHasImageInputs(settings.inputs.some((i) => i.role === 'image'))
    setFormState({
      ...formState,
      inputs: settings.inputs,
      regions: settings.regions,
      regionsAssetId: settings.regionsAssetId,
      regionsFrame: settings.regionsFrame,
    })
    return message
  }

  function noteCompositeRedrawn(inputId: string, previousAssetId: string, assetId: string) {
    const memory = loadModelSwitchMemory()
    if (memory) saveModelSwitchMemory(replaceRedrawnInput(memory, inputId, previousAssetId, assetId))
  }

  const compositeRedrawReason = compositeRedrawBlockReason(compositeRedrawing)
  // ADR-0059 5章: 入力が IP を引き継ぐなら、用途を選ぶまで送れない(使えるかはサーバーが確かめる)。
  const ipDeclaration = useIpDeclaration(
    operation === 'edit' ? formState.inputs.map((i) => i.assetId) : [],
    provider,
    model,
  )
  const canSubmit =
    promptValid &&
    sizeValidation.valid &&
    incompatibleErrors.length === 0 &&
    editInputsValid &&
    isInputCountSatisfied(opCaps, operation, imageInputCount) &&
    !hasDeletedInputs &&
    !hasBlockedInputs &&
    !hasAnimatedInputs &&
    provider !== '' &&
    model !== '' &&
    operationSupported &&
    isMaskSatisfied(opCaps, hasMask) &&
    isMaskSupported(opCaps, hasMask) &&
    providerAvailable &&
    regionsBlockReason === null &&
    compositeRedrawReason === null &&
    repeat !== null &&
    ipDeclaration.blockReason === null &&
    !mutation.isPending

  function submit() {
    if (!canSubmit) return
    // size が無いプロバイダーは常に未指定(送らない)。送信直前に16の倍数へ丸める
    // (run.params.size には丸めた後の値を入れる)。
    const roundedSizeState = sizeConstraints
      ? roundSizeStateToMultiple(sizeConstraints, sizeState)
      : sizeState
    const sizeParam = providerEntry?.size ? sizeToParam(roundedSizeState) : undefined
    const params = withSizeParam(buildEnabledParams(defs, rawParams, conditionalParams, hasMask), sizeParam)
    const inputs =
      operation === 'edit'
        ? formState.inputs.map((i) => ({ asset_id: i.assetId, role: i.role, position: i.position }))
        : []
    // プロンプトテンプレート(実験)。`prompt` と `prompt_template` は排他なので、テンプレート
    // モードのときは `prompt` を送らない。組み立ては Run ごとにサーバーが引き直す。
    const promptBody =
      promptTemplate !== null
        ? {
            prompt_template: {
              template_id: promptTemplate.template.id,
              selections: toPromptSelections(promptTemplate.template, promptTemplate.selections),
            },
          }
        : { prompt }
    mutation.mutate(
      withAssetGroupId(
        {
          operation,
          model,
          provider,
          params,
          inputs,
          repeat: repeat ?? 1,
          ...promptBody,
          // 領域の指示(ADR-0053)。今の操作が四角を受け、四角があるときだけ送る。
          // 土台(1枚目・白紙)も送る(ADR-0053 1章「四角の土台を選ぶ」)。
          ...(regionsActive ? { regions: formState.regions, regions_frame: regionsFrame } : {}),
          // IP の利用の申告(ADR-0059 5章)。
          ...(ipDeclaration.body ? { ip_use: ipDeclaration.body } : {}),
        },
        resolvedAssetGroupId,
      ),
    )
  }

  return {
    caps,
    capsLoading: capsQuery.isLoading,
    capsError: capsQuery.isError,
    providerEntry,
    sizeConstraints,
    provider,
    model,
    selectModel,
    prompt,
    setPrompt,
    promptLength,
    promptMax,
    insertPrompt,
    replacePromptRange,
    resetForm,
    pendingCursor,
    clearPendingCursor,
    rawParams,
    handleParamChange,
    defs,
    conditionalParams,
    activeRawParams: activeRaw,
    isFieldEnabledFor: (name: string) => isFieldEnabled(defs, activeRaw, conditionalParams, name, { hasMask }),
    sizeState,
    setSizeState: setSizeStateByUser,
    assetGroupId: resolvedAssetGroupId,
    setAssetGroupId,
    assetGroups,
    repeatRaw,
    setRepeatRaw,
    repeat,
    droppedParamsNotice,
    importNotice,
    dismissImportNotice: () => setImportNotice(null),
    incompatibleErrors,
    sizeValid: sizeValidation.valid,
    sizeErrors: sizeValidation.errors,
    operation,
    operationSupported,
    maskRequired,
    hasMask,
    maskSupported,
    markupSupported,
    providerAvailable,
    providerUnavailableReason,
    maxInputImages,
    inputsBlockReason,
    inputsUsable,
    maxInputImageBytes: providerEntry?.max_input_image_bytes ?? 50 * 1024 * 1024,
    maxMaskBytes: providerEntry?.max_mask_bytes ?? 10 * 1024 * 1024,
    imageInputCount,
    hasDeletedInputs,
    hasBlockedInputs,
    hasAnimatedInputs,
    exactInputImagesRequired,
    inputCountRequirementReason,
    inputs: formState.inputs,
    setInputs,
    regions: regionsClearReason === null ? formState.regions : [],
    setRegions,
    clearRegions,
    regionsSupported,
    regionsFrame,
    regionsBlank,
    regionsOutputSize,
    regionsDelivery,
    regionsKinds,
    regionsReferenceImages,
    regionsNotice,
    regionExtraInputs,
    regionsBlockReason,
    compositeRedrawReason,
    setCompositeRedrawing,
    noteCompositeRedrawn,
    promptTemplate,
    setTemplateSelections,
    clearPromptTemplate,
    templatePreview,
    setTemplatePreview,
    canSubmit,
    ipDeclaration,
    submitError,
    isSubmitting: mutation.isPending,
    submit,
  }
}
