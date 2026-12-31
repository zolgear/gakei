/**
 * スタジオの入力エリア。下段配置(1行目に入力画像のチップ行、2列グリッド(左: プロンプト、
 * 右: 設定)を横に展開。ADR-0009 1章・2026-09-22 承認分)。狭い幅では縦積みにする。
 * サイドバー配置(ADR-0009 1章・2026-09-26 追記。2026-09-27 から既定)では、モデル → 入力画像(タイル)→
 * プロンプト → サイズ・主なパラメーター → その他(畳む)を1列に並べ、参考価格と生成ボタンを
 * 列の下端に固定する(`layout` prop の実効値で切り替え。狭い幅では常に下段)。
 * Ctrl+Enter(Mac は Cmd+Enter)はこのコンテナで keydown を拾う(グローバルにはしない)。
 *
 * 表示部品は `ModelSelect` / `ParamFields`(`PrimaryParamFields` / `OtherParamsDetails`)/
 * `PromptToolsRow` / `SubmitControls` / `InputPaneNotices` に分け、並べ方は
 * `InputPaneBottomLayout` / `InputPaneSidebarLayout` が担う。入力画像は下段が
 * `InputChipsRow`、サイドバーが `InputImageTiles`(同じ `InputImagesProps` / `EditInputsLogic`)。
 * 状態(フォーム・メンション・マスク/スケッチ編集)とハンドラはこのファイルに残す。
 * 「+ 追加」で開く `AddInputImagesDialog`(ADR-0009 1章・2026-09-26 追加)の開閉状態もここで持つ。
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { useQuery } from '@tanstack/react-query'
import { useI18n } from '../../i18n'
import { ToastHost, useToast } from '../../components/Toast'
import { isMobileViewport } from '../../lib/viewport'
import { listPromptSets, type AssetDetail } from '../../api/client'
import { useRunFormLogic } from '../run-form/useRunFormLogic'
import { useEditInputsLogic } from '../run-form/useEditInputsLogic'
import type { InsertPromptFn } from '../run-form/promptInsertion'
import { UNSPECIFIED } from '../run-form/paramsBuilder'
import { groupParamsForProvider } from '../run-form/paramGrouping'
import { MaskEditor } from '../mask/MaskEditor'
import { SketchEditor, type SketchSaveOptions } from '../sketch/SketchEditor'
import { SketchLoadingDialog } from '../sketch/SketchLoadingDialog'
import { CompositeEditor } from '../composite/CompositeEditor'
import { compositeCanvasSizeFor } from '../composite/compositeInputs'
import { RegionEditor, type RegionCanvas } from '../regions/RegionEditor'
import { blankCanvasSize } from '../run-form/dependencies'
import { RegionPromptAssist } from '../regions/RegionPromptAssist'
import { setRegionAssistOpen, useRegionAssistOpen } from '../regions/regionAssistStore'
import { useDetectionHistory } from '../regions/useRegionDetection'
import { recommendedSketchPrompt } from '../sketch/recommendedPrompt'
import { MentionPopover } from '../prompt-sets/MentionPopover'
import {
  filterPromptSetItems,
  findMentionAtCursor,
  type MentionCandidate,
  type MentionMatch,
} from '../prompt-sets/mentionQuery'
import { useMentionPlacement } from '../prompt-sets/useMentionPlacement'
import { AddInputImagesDialog } from './AddInputImagesDialog'
import { InputChipsRow, type InputImagesProps } from './InputChipsRow'
import { InputImageTiles } from './InputImageTiles'
import { InputImageTools } from './InputImageTools'
import { ModelSelect } from './ModelSelect'
import { OtherParamsDetails, PrimaryParamFields } from './ParamFields'
import { AssetGroupField } from '../run-form/AssetGroupField'
import { PromptToolsRow } from './PromptToolsRow'
import { LoraPickerButton } from '../sdwebui/LoraPickerButton'
import { ImportNoticePanel } from '../sdwebui/ImportNoticePanel'
import { FormSettingsMenu } from './FormSettingsMenu'
import { IpDeclarationPanel } from '../ip/IpDeclarationPanel'
import { PromptTemplateForm } from '../prompt-templates/PromptTemplateForm'
import { SubmitControls } from './SubmitControls'
import { InputPaneNotices } from './InputPaneNotices'
import { InputPaneBottomLayout } from './InputPaneBottomLayout'
import { InputPaneSidebarLayout } from './InputPaneSidebarLayout'
import type { StudioLayout } from './studioLayout'
import { isSubmitShortcut } from './submitShortcut'
import { isRelevantDragTypes } from '../run-form/dragDropAssets'
import { paramToSizeState, sizeToParam } from '../run-form/sizeValidation'
import { usePromptEditMode } from '../prompt-tags/usePromptEditMode'
import { PromptTagEditor } from '../prompt-tags/PromptTagEditor'
import { PromptEditModeToggle } from '../prompt-tags/PromptEditModeToggle'
import { PromptEditScopeContext } from '../prompt-tags/PromptEditScope'
import { shouldEscapeParens } from '../prompt-tags/promptTags'
import { shouldAssistTextPrompt, useTagCompletionMode } from '../tag-dictionary/tagCompletionPrefs'
import { useTextTagAssist } from '../tag-dictionary/useTextTagAssist'
import styles from './InputPane.module.css'

const MENTION_POPOVER_ID = 'prompt-mention-popover'
const TAG_ASSIST_POPOVER_ID = 'prompt-tag-assist-popover'
/** ↑↓ Enter Tab Esc のうち、メンション候補の操作として奪うキー(Ctrl/Cmd+Enter の送信は除く)。 */
const MENTION_NAV_KEYS = new Set(['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'])
// caret 行の上に開くため上方向の空きに余裕ができることが多く、1件2行だった頃の 8 件より
// 増やせる(見た目は1行/件に詰めてある。MentionPopover.module.css 参照)。
const MENTION_CANDIDATE_LIMIT = 20

interface InputPaneProps {
  /** 作った Run の id(積んだ順。繰り返し回数が 1 なら1件。ADR-0042)。 */
  onRunCreated: (runIds: string[]) => void
  /**
   * `form.insertPrompt` をスタジオの `ResultPane`(系列インスペクター)へ渡すための窓口。
   * `StudioWorkspace` がこれを受け取り、そのまま `ResultPane` へ渡す(兄弟コンポーネント間の
   * 受け渡し)。関数は `useCallback([])` で identity が安定しているため、実質マウント時に
   * 一度だけ呼ばれる。
   */
  onExposeInsertPrompt?: (fn: InsertPromptFn) => void
  /**
   * 「新規生成」(AppBar)の合図(`navigate` の `state.resetAt`)。値が変わるたびフォーム全体を
   * 初期値に戻し(`form.resetForm()`)、送信直後の案内も消す。
   */
  resetAt: number | undefined
  /** 入力画像のチップを押したとき、その Asset を上段のプレビューに表示する(`?asset=` を変える)。 */
  onPreviewAsset: (assetId: string) => void
  /**
   * 実効の配置(`effectiveStudioLayout` の結果。狭い幅では常に 'bottom')。並べ方だけが変わり、
   * 状態とハンドラは共通(ADR-0009 1章・2026-09-26 追記)。
   */
  layout: StudioLayout
}

/** 文字数を出し始める割合(上限に対する)。 */
const CHAR_COUNT_FROM = 0.8

export function InputPane({ onRunCreated, onExposeInsertPrompt, resetAt, onPreviewAsset, layout }: InputPaneProps) {
  const { t } = useI18n()
  const ip = t.workspace.inputPane
  const promptTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  // プロンプトの欄で最後にカーソルがあった位置(領域の名前のチップで、フォーカスが外れていても
  // その位置へ入れるため。ADR-0053)。
  const lastPromptCursorRef = useRef<number | null>(null)
  const regionAssistOpen = useRegionAssistOpen()
  // 送信直後の案内。フォームは送信しても変わらない(ADR-0009「送信後のフォーム」2026-09-24
  // 改訂)ので、ここは「実行を開始した」ことだけ短く伝える。
  const [submittedNotice, setSubmittedNotice] = useState<string | null>(null)
  // 「+ 追加」で開く入力画像追加ダイアログ(ADR-0009 1章・2026-09-26 追加)。
  const [addDialogOpen, setAddDialogOpen] = useState(false)
  // 領域の指示(ADR-0053)の編集画面。
  const [regionEditorOpen, setRegionEditorOpen] = useState(false)
  // モデルの切り替えで変えた設定の知らせ。
  const modelToast = useToast()
  const form = useRunFormLogic(onRunCreated, () => {
    setSubmittedNotice(ip.submittedNotice)
    // 送信後もフォームは変わらないので、テキストエリアの内容やカーソル位置はそのまま。
    // ボタンクリックで送信した場合でも、続けて Ctrl+Enter で送信できるようフォーカスだけ戻す
    // (モバイルでは自動フォーカスでキーボードが出てしまうので行わない)。
    if (!isMobileViewport()) promptTextareaRef.current?.focus()
  })
  // プロンプト欄の「テキスト / タグ」(ADR-0039 2章)。(プロバイダー, モデル)ごとに覚える。
  const [promptEditMode, setPromptEditMode] = usePromptEditMode(form.provider, form.model, 'prompt')
  // 配置(ADR-0050)のキャンバスが従う出力サイズ(auto・未指定・入力途中の不正な値なら null)。
  // 変わったら、入力の1枚目の配置の結果を描き直す(5章、2026-10-24 追記)。
  const compositeCanvasSize = compositeCanvasSizeFor(form.sizeState, form.providerEntry?.size)
  const editLogic = useEditInputsLogic(
    form.inputs,
    form.setInputs,
    form.maxInputImages,
    form.maxInputImageBytes,
    compositeCanvasSize,
    form.setCompositeRedrawing,
    form.noteCompositeRedrawn,
  )

  // 1枚目の入力の検出の候補(プレビューの重ね描きを出せるか。`RegionPromptAssist` と同じキャッシュ)。
  const primaryDetections = useDetectionHistory(editLogic.images[0]?.assetId ?? null, form.regionsSupported)

  // 1枚目の入力が無くなったら、領域の編集画面は閉じる(後で入力を足したときに勝手に開かないように)。
  // 入力画像が無くなったら閉じる(入力画像の無い Run で白紙に描けるモデルなら、白紙のまま開いておく)。
  if (regionEditorOpen && editLogic.images.length === 0 && !form.regionsBlank) setRegionEditorOpen(false)

  // `@` メンション呼び出し(プロンプトセット)。プロンプトセットの一覧はここでは
  // メンション中だけ取得すればよい(サイドバーのパネルが既に取得済みならキャッシュを共有する)。
  const [mention, setMention] = useState<MentionMatch | null>(null)
  const [mentionActiveIndex, setMentionActiveIndex] = useState(0)
  const promptSetsQuery = useQuery({
    queryKey: ['prompt-sets'],
    queryFn: listPromptSets,
    enabled: mention !== null,
  })
  const mentionCandidates: MentionCandidate[] = mention
    ? filterPromptSetItems(promptSetsQuery.data?.items ?? [], mention.query, MENTION_CANDIDATE_LIMIT)
    : []
  const mentionPlacement = useMentionPlacement(promptTextareaRef, mention?.start ?? null, mentionCandidates.length)

  // テキストモードのタグの入力アシスト(ADR-0041 3章)。`@` の呼び出しが開いている間は使わない。
  const tagCompletionMode = useTagCompletionMode()
  const tagAssist = useTextTagAssist({
    textareaRef: promptTextareaRef,
    value: form.prompt,
    onChange: (next) => {
      setSubmittedNotice(null)
      form.setPrompt(next)
    },
    enabled: promptEditMode === 'text' && shouldAssistTextPrompt(tagCompletionMode, form.provider),
    loraEnabled: form.provider === 'sdwebui',
    escapeParens: shouldEscapeParens(form.provider),
    popoverId: TAG_ASSIST_POPOVER_ID,
  })

  // 「新規生成」(resetAt の変化)でフォーム全体(prompt・model・パラメーター)を初期値に戻し、
  // 案内も空にする。マウント時の値では動かさない(location.state は履歴に残るので、
  // 「新規生成」後に書いたプロンプトがリロードや戻る/進むで消えてしまう。他ページからの
  // 「新規生成」は AppBar が context を空にしてから来る)。
  const lastHandledResetAtRef = useRef(resetAt)
  useEffect(() => {
    if (resetAt === undefined || resetAt === lastHandledResetAtRef.current) return
    lastHandledResetAtRef.current = resetAt
    form.resetForm()
    setSubmittedNotice(null)
    setMention(null)
    // form.resetForm は毎レンダー新しい関数になるため依存に含めない。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetAt])

  // query が変わるたび(打鍵のたび)に選択位置を先頭へ戻す。
  useEffect(() => {
    setMentionActiveIndex(0)
  }, [mention])

  function updateMentionFromCursor(el: HTMLTextAreaElement) {
    const found = findMentionAtCursor(el.value, el.selectionStart)
    setMention(found)
    // `@` の呼び出しが優先。開いていなければタグの入力アシストを見る。
    if (found) tagAssist.close()
    else tagAssist.refresh(el)
  }

  function confirmMention(candidate: MentionCandidate) {
    if (!mention) return
    const end = mention.start + 1 + mention.query.length
    form.replacePromptRange(mention.start, end, candidate.text)
    setMention(null)
  }

  // Escape はテキストを変えない(`@query` はそのまま残る)ため、閉じた直後の keyup で
  // カーソル位置を再スキャンすると同じメンションを見つけて即座に再度開いてしまう。
  // Escape で閉じたことを一度だけ覚えておき、直後の keyup(のみ)でその再スキャンを止める。
  const suppressMentionRescanRef = useRef(false)

  function closeMentionFromEscape() {
    suppressMentionRescanRef.current = true
    setMention(null)
  }

  function handlePromptKeyDown(e: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (!mention) {
      tagAssist.handleKeyDown(e)
      return
    }
    if (isSubmitShortcut(e)) return
    if (!MENTION_NAV_KEYS.has(e.key)) return
    if (mentionCandidates.length === 0) {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeMentionFromEscape()
      }
      return
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setMentionActiveIndex((i) => (i + 1) % mentionCandidates.length)
        break
      case 'ArrowUp':
        e.preventDefault()
        setMentionActiveIndex((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length)
        break
      case 'Enter':
      case 'Tab':
        e.preventDefault()
        confirmMention(mentionCandidates[mentionActiveIndex])
        break
      case 'Escape':
        e.preventDefault()
        closeMentionFromEscape()
        break
    }
  }

  useEffect(() => {
    onExposeInsertPrompt?.(form.insertPrompt)
  }, [onExposeInsertPrompt, form.insertPrompt])

  // 系列インスペクターからの挿入/置き換え(`form.insertPrompt`)や `@` メンションの確定
  // (`form.replacePromptRange`)で state(prompt)が更新された後、そのコミットを待ってから
  // カーソル位置とフォーカスを合わせる。value を直接 DOM で書き換えるわけではない
  // (あくまで React が描画した後の selectionRange 操作)。どちらの経路でもメンション候補は閉じる。
  useLayoutEffect(() => {
    if (form.pendingCursor === null) return
    const cursor = form.pendingCursor
    form.clearPendingCursor()
    setMention(null)
    const el = promptTextareaRef.current
    if (!el) return
    // モバイルではキーボードが出てしまうので自動ではフォーカスしない。ただし、すでにフォーカスがある
    // (領域の名前のチップはフォーカスを奪わない)ときは、カーソル位置だけ合わせる。
    if (isMobileViewport()) {
      if (document.activeElement === el) el.setSelectionRange(cursor, cursor)
      return
    }
    el.focus()
    el.setSelectionRange(cursor, cursor)
    // form 全体を依存に含めると内容変更のたびに走ってしまうため、必要な値だけを見る。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.pendingCursor, form.prompt])

  function handleKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (isSubmitShortcut(e)) {
      e.preventDefault()
      form.submit()
    }
  }

  // 画像の貼り付けはスタジオの画面のどこでも受ける(プロンプトのテキスト欄だけでなく、タグのモードの
  // 入力欄、入力画像のタイル、何も選んでいないとき、「入力画像を追加」のダイアログの中でも)。
  // ほかのダイアログ(配置・スケッチ・マスクなど)の中では受けない。画像を含まない貼り付けは
  // handlePaste が何もしないので、テキストの貼り付けはそのまま入る。
  const handlePasteRef = useRef(editLogic.handlePaste)
  handlePasteRef.current = editLogic.handlePaste
  const addDialogOpenRef = useRef(addDialogOpen)
  addDialogOpenRef.current = addDialogOpen
  useEffect(() => {
    function handleWindowPaste(e: ClipboardEvent) {
      if (e.defaultPrevented) return
      const target = e.target instanceof Element ? e.target : null
      if (target?.closest('[role="dialog"]') && !addDialogOpenRef.current) return
      handlePasteRef.current(e)
    }
    window.addEventListener('paste', handleWindowPaste)
    return () => window.removeEventListener('paste', handleWindowPaste)
  }, [])

  function handlePaneDrop(e: ReactDragEvent<HTMLDivElement>) {
    // 下段全体でもドロップを受ける(チップ行の外にドロップされた場合の保険)。関係ないドラッグ
    // (テキスト選択など)まで奪わないよう、Files・アプリ内マーカー・text/uri-list のときだけ処理する。
    if (!isRelevantDragTypes(Array.from(e.dataTransfer.types))) return
    // 子(チップ行)が処理済みなら二重に処理しない(伝播を止め忘れた場合の保険)。
    if (e.defaultPrevented) return
    e.preventDefault()
    editLogic.handleDrop(e)
  }

  function handlePaneDragOver(e: ReactDragEvent<HTMLDivElement>) {
    if (!isRelevantDragTypes(Array.from(e.dataTransfer.types))) return
    e.preventDefault()
  }

  if (form.capsLoading) {
    return <div className={styles.capsError}>{ip.capsLoading}</div>
  }
  if (form.capsError || !form.caps) {
    return <div className={styles.capsError}>{ip.capsError}</div>
  }

  const caps = form.caps
  const { primary, other, aboveSize } = groupParamsForProvider(form.provider, form.defs)
  const selectedModel = form.providerEntry?.models.find((m) => m.model === form.model)

  // 参考価格(PriceEstimate)に渡す値。API の契約に合わせ、未指定はそれぞれ既定値にする。
  const qualityRaw = form.activeRawParams.quality
  const priceQuality = qualityRaw && qualityRaw !== UNSPECIFIED ? qualityRaw : 'auto'
  const nRaw = form.activeRawParams.n
  const priceN = nRaw && nRaw !== UNSPECIFIED && nRaw !== '' ? Number(nRaw) : 1
  const priceSize = sizeToParam(form.sizeState) ?? 'auto'
  const formatRaw = form.activeRawParams.output_format
  const priceOutputFormat = formatRaw && formatRaw !== UNSPECIFIED ? formatRaw : undefined

  // 参考価格の入力画像トークン計算用: role=image の入力を position 順に並べた asset id。
  const inputAssetIds = form.inputs
    .filter((i) => i.role === 'image')
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((i) => i.assetId)

  // スケッチ(白紙)の Canvas サイズ。出力サイズの設定を解く(auto/未指定は 1024×1024)。
  const blankSketchSize = paramToSizeState(sizeToParam(form.sizeState))

  const sketchEditorState = editLogic.sketchEditor

  // 領域の指示(ADR-0053)を描く下地。主たる入力、または白紙(出力の大きさ。ComfyUI は出力の大きさの
  // 決まり方(幅・高さの項目や Resolution Selector)とフォームの今の値から、ほかは出力サイズの設定から。
  // 6章)。白紙は入力画像の無い Run と、入力画像があって白紙の土台を選んだとき(1章「四角の土台を選ぶ」)。
  const regionBlankCanvas = blankCanvasSize(form.defs, form.rawParams, blankSketchSize, form.regionsOutputSize)
  const regionCanvas: RegionCanvas | null = form.regionsBlank
    ? { kind: 'blank', ...regionBlankCanvas }
    : editLogic.positionZeroAsset
      ? { kind: 'asset', asset: editLogic.positionZeroAsset }
      : null

  const compositeEditorState = editLogic.compositeEditor

  function readPromptCursorPos(): number | null {
    const el = document.getElementById('prompt')
    const hasFocus = el instanceof HTMLTextAreaElement && document.activeElement === el
    return hasFocus ? el.selectionStart : null
  }

  // 領域の名前のチップ(ADR-0053)。テキストのモードではカーソル位置(フォーカスが外れていれば最後の
  // 位置、それも無ければ末尾)へ入れ、タグのモードでは末尾にタグとして足す。
  function insertRegionText(text: string) {
    setSubmittedNotice(null)
    if (promptEditMode === 'tags') {
      form.insertPrompt(text, 'append-tags', null)
      return
    }
    const el = promptTextareaRef.current
    const cursor = el && document.activeElement === el ? el.selectionStart : lastPromptCursorRef.current
    form.insertPrompt(text, 'inline', cursor)
  }

  function handleSketchSave(
    asset: AssetDetail,
    options: SketchSaveOptions,
    replaceInputId?: string,
  ) {
    editLogic.saveSketch(asset, replaceInputId)
    if (options.insertRecommendedPrompt) {
      form.insertPrompt(recommendedSketchPrompt(), 'insert', readPromptCursorPos())
    }
  }

  // 1枚目の上描きは、印(markup)を受けるモデルなら線だけを印で送る(ADR-0010、2026-11-05 追記)。
  const sketchAsMarkup =
    sketchEditorState?.mode === 'over' &&
    form.markupSupported &&
    editLogic.images[0]?.inputId === sketchEditorState.inputId

  function handleSketchMarkupSave(asset: AssetDetail, options: SketchSaveOptions) {
    editLogic.saveSketchMarkup(asset)
    if (options.insertRecommendedPrompt) {
      form.insertPrompt(recommendedSketchPrompt('markup'), 'insert', readPromptCursorPos())
    }
  }

  const promptValid = form.promptLength > 0 && form.promptLength <= form.promptMax

  const blockReasons: string[] = []
  // テンプレートモード(実験)では、プロンプト欄ではなく組み立ての結果を見る(その案内は
  // テンプレートの選択の中に出す)。
  // まだ何も書いていないだけのときは赤字で出さず、押せない生成ボタンのツールチップで伝える。
  const promptMissing = !promptValid && form.promptTemplate === null
  if (!form.sizeValid) blockReasons.push(...form.sizeErrors)
  if (form.incompatibleErrors.length > 0) blockReasons.push(...form.incompatibleErrors)
  if (form.hasDeletedInputs) blockReasons.push(ip.deletedInputsPresent)
  if (form.hasBlockedInputs) blockReasons.push(t.mods.inputsBlockedPresent)
  if (form.hasAnimatedInputs) blockReasons.push(t.runForm.gifInputsPresent)
  // IP の利用の申告(ADR-0059 5章)。用途を選んでいない・使えない理由。
  if (form.ipDeclaration.blockReason) blockReasons.push(form.ipDeclaration.blockReason)
  if (form.inputsBlockReason) blockReasons.push(form.inputsBlockReason)
  if (form.inputCountRequirementReason) blockReasons.push(form.inputCountRequirementReason)
  if (form.providerUnavailableReason) blockReasons.push(form.providerUnavailableReason)
  if (!form.operationSupported) {
    blockReasons.push(ip.operationUnsupported)
  }
  if (form.maskRequired && !form.hasMask) {
    blockReasons.push(ip.maskRequired)
  }
  if (form.hasMask && !form.maskSupported) {
    blockReasons.push(ip.maskUnsupported)
  }
  if (form.regionsBlockReason) blockReasons.push(form.regionsBlockReason)
  if (form.compositeRedrawReason) blockReasons.push(form.compositeRedrawReason)

  // プロンプトテンプレート(実験)。テンプレートを選んでいる間は、プロンプト欄の代わりに
  // スロットの選択と組み立て結果を出す(送るのは prompt ではなく prompt_template)。
  const templateEditor = form.promptTemplate && (
    <PromptTemplateForm
      template={form.promptTemplate.template}
      selections={form.promptTemplate.selections}
      onChange={form.setTemplateSelections}
      onClear={form.clearPromptTemplate}
      onPreview={form.setTemplatePreview}
    />
  )

  // textarea + メンションポップオーバーは mention state と密結合なので、ここで組み立てて
  // スロット(ReactNode)として渡す(コンポーネント化しない)。
  // 文字数はプロンプト欄の右下に重ねる(欄のすぐそばで、操作列を広げない)。
  // 上限に近づいたときだけ出す。
  const charCount = form.promptLength >= form.promptMax * CHAR_COUNT_FROM && (
    <span className={styles.charCount} data-over={form.promptLength > form.promptMax || undefined}>
      {form.promptLength} / {form.promptMax}
    </span>
  )

  const promptEditor = templateEditor || (
    <>
      <label htmlFor="prompt" className={styles.srOnly}>
        {ip.promptLabel}
      </label>
      {promptEditMode === 'tags' ? (
        <div className={styles.textareaWrap}>
          <PromptTagEditor
            id="prompt"
            className={styles.promptTagEditor}
            value={form.prompt}
            onChange={(next) => {
              setSubmittedNotice(null)
              form.setPrompt(next)
            }}
            escapeParens={shouldEscapeParens(form.provider)}
            fieldLabel={ip.promptLabel}
          />
          {charCount}
        </div>
      ) : (
        <div className={styles.textareaWrap}>
          <textarea
            id="prompt"
            ref={promptTextareaRef}
            className={styles.promptTextarea}
            value={form.prompt}
            maxLength={form.promptMax}
            role="combobox"
            aria-expanded={mention !== null || tagAssist.open}
            aria-controls={mention !== null ? MENTION_POPOVER_ID : tagAssist.open ? TAG_ASSIST_POPOVER_ID : undefined}
            aria-activedescendant={
              mention !== null
                ? mentionCandidates.length > 0
                  ? `${MENTION_POPOVER_ID}-option-${mentionActiveIndex}`
                  : undefined
                : tagAssist.activeDescendant
            }
            {...tagAssist.textareaProps}
            onChange={(e) => {
              setSubmittedNotice(null)
              form.setPrompt(e.target.value)
              updateMentionFromCursor(e.target)
            }}
            onKeyDown={handlePromptKeyDown}
            onKeyUp={(e) => {
              if ((mention || tagAssist.open) && MENTION_NAV_KEYS.has(e.key)) return
              if (suppressMentionRescanRef.current) {
                suppressMentionRescanRef.current = false
                return
              }
              updateMentionFromCursor(e.currentTarget)
            }}
            onClick={(e) => updateMentionFromCursor(e.currentTarget)}
            onSelect={(e) => {
              lastPromptCursorRef.current = e.currentTarget.selectionStart
            }}
            placeholder={ip.promptPlaceholder}
          />
          {charCount}
          {mention === null && tagAssist.popover}
          {mention !== null && (
            <MentionPopover
              id={MENTION_POPOVER_ID}
              candidates={mentionCandidates}
              activeIndex={mentionActiveIndex}
              placement={mentionPlacement}
              onSelect={confirmMention}
              onHoverIndex={setMentionActiveIndex}
            />
          )}
        </div>
      )}
    </>
  )

  // 入力画像は下段(チップ行)とサイドバー(タイル)で見た目だけが違い、props 型
  // (`InputImagesProps`)と `EditInputsLogic` は共通(ADR-0009 1章・2026-09-26 追記)。
  const inputImagesProps: InputImagesProps = {
    logic: editLogic,
    maxInputImages: form.maxInputImages,
    exactInputImagesRequired: form.exactInputImagesRequired,
    maskSupported: form.maskSupported,
    onOpenMaskEditor: () => editLogic.setMaskEditorOpen(true),
    blankSketchSize: { width: blankSketchSize.width, height: blankSketchSize.height },
    onPreviewAsset,
    onOpenAddDialog: () => setAddDialogOpen(true),
    regions: {
      supported: form.regionsSupported,
      count: form.regions.length,
      onOpen: () => setRegionEditorOpen(true),
      onClear: form.clearRegions,
      // 白紙の土台の四角は1枚目に重ねない(補助のプレビューも出さない)。
      hasOverlay:
        !form.regionsBlank && (form.regions.length > 0 || (primaryDetections.selected?.regions.length ?? 0) > 0),
      overlayShown: regionAssistOpen,
      onToggleOverlay: () => setRegionAssistOpen(!regionAssistOpen),
      blank: form.regionsBlank,
      boxes: form.regions,
      blankCanvas: regionCanvas?.kind === 'blank' ? { width: regionCanvas.width, height: regionCanvas.height } : undefined,
      primaryUsable: form.inputsUsable,
    },
  }
  const inputImages =
    layout === 'sidebar' ? <InputImageTiles {...inputImagesProps} /> : <InputChipsRow {...inputImagesProps} />

  const promptTools = (
    <PromptToolsRow
      promptText={form.prompt}
      editModeToggle={
        <PromptEditModeToggle
          mode={promptEditMode}
          onChange={(mode) => {
            setMention(null)
            tagAssist.close()
            setPromptEditMode(mode)
          }}
          fieldLabel={ip.promptLabel}
        />
      }
      providerTools={
        form.provider === 'sdwebui' && (
          <LoraPickerButton
            prompt={form.prompt}
            escapeParens={shouldEscapeParens(form.provider)}
            onInsert={(text, mode, cursorPos) => {
              setSubmittedNotice(null)
              form.insertPrompt(text, mode, cursorPos)
            }}
          />
        )
      }
      settingsMenu={
        <FormSettingsMenu
          provider={form.provider}
          model={form.model}
          prompt={form.prompt}
          defs={form.defs}
          rawParams={form.rawParams}
          conditionalParams={form.conditionalParams}
          sizeState={form.sizeState}
          hasSize={Boolean(form.providerEntry?.size)}
          hasMask={form.hasMask}
          caps={caps}
        />
      }
    />
  )

  const submitControls = (
    <SubmitControls
      showPrice={Boolean(form.providerEntry?.supports_pricing)}
      price={{
        model: form.model,
        operation: form.operation,
        size: priceSize,
        quality: priceQuality,
        outputFormat: priceOutputFormat,
        n: priceN,
        promptLength: form.promptLength,
        inputAssetIds,
      }}
      repeat={form.repeat}
      canSubmit={form.canSubmit}
      isSubmitting={form.isSubmitting}
      disabledReason={promptMissing ? ip.promptRequired : null}
      onSubmit={() => form.submit()}
      variant={layout === 'sidebar' ? 'stacked' : 'inline'}
    />
  )

  const notices = (
    <>
      {/* IP の利用の申告(ADR-0059 5章)。入力に IP 素材か派生物があるときだけ出る。 */}
      <IpDeclarationPanel declaration={form.ipDeclaration} />
      <InputPaneNotices
        submittedNotice={submittedNotice}
        droppedParamsNotice={form.droppedParamsNotice}
        regionsNotice={form.regionsNotice}
        blockReasons={blockReasons}
        submitError={form.submitError}
      />
    </>
  )

  const modelField = (
    <ModelSelect
      caps={caps}
      provider={form.provider}
      model={form.model}
      selectedModelDescription={selectedModel?.description}
      onSelect={(provider, model) => {
        const message = form.selectModel(provider, model)
        if (message !== null) modelToast.show({ message })
        else modelToast.dismiss()
      }}
    />
  )

  const paramFields = (
    <PrimaryParamFields
      sizeConstraints={form.sizeConstraints}
      sizeState={form.sizeState}
      onSizeChange={form.setSizeState}
      defs={form.defs}
      rawParams={form.rawParams}
      conditionalParams={form.conditionalParams}
      hasMask={form.hasMask}
      onParamChange={form.handleParamChange}
      primary={primary}
      aboveSize={aboveSize}
      repeatRaw={form.repeatRaw}
      repeat={form.repeat}
      onRepeatChange={(raw) => {
        setSubmittedNotice(null)
        form.setRepeatRaw(raw)
      }}
    />
  )

  const groupField = (
    <AssetGroupField
      value={form.assetGroupId}
      groups={form.assetGroups}
      onChange={form.setAssetGroupId}
      className={`${styles.spanTwo} ${styles.paramRow}`}
    />
  )

  const otherParams = (
    <OtherParamsDetails
      other={other}
      defs={form.defs}
      rawParams={form.rawParams}
      conditionalParams={form.conditionalParams}
      hasMask={form.hasMask}
      onParamChange={form.handleParamChange}
    />
  )

  const slots = {
    inputImages,
    inputTools: layout === 'sidebar' ? <InputImageTools {...inputImagesProps} /> : null,
    onDropInputs: editLogic.handleDrop,
    promptEditor,
    promptAssist: (
      <RegionPromptAssist
        asset={editLogic.positionZeroAsset}
        enabled={form.regionsSupported && !form.regionsBlank}
        regions={form.regions}
        showChips={form.promptTemplate === null}
        onInsert={insertRegionText}
        onRegionsChange={form.setRegions}
      />
    ),
    promptTools,
    submitControls,
    notices,
    modelField,
    paramFields,
    groupField,
    otherParams,
    importNotice: form.importNotice ? (
      <ImportNoticePanel notice={form.importNotice} onDismiss={form.dismissImportNotice} />
    ) : null,
  }

  return (
    <div
      className={styles.pane}
      data-layout={layout}
      onKeyDown={handleKeyDown}
      onDrop={handlePaneDrop}
      onDragOver={handlePaneDragOver}
    >
      <PromptEditScopeContext.Provider value={{ provider: form.provider, model: form.model }}>
        {layout === 'sidebar' ? <InputPaneSidebarLayout {...slots} /> : <InputPaneBottomLayout {...slots} />}
      </PromptEditScopeContext.Provider>

      <ToastHost toast={modelToast.toast} onDismiss={modelToast.dismiss} />

      <AddInputImagesDialog
        open={addDialogOpen}
        onClose={() => setAddDialogOpen(false)}
        logic={editLogic}
        maxInputImages={form.maxInputImages}
      />

      {editLogic.maskEditorOpen && editLogic.positionZeroAsset && (
        <MaskEditor
          baseAsset={editLogic.positionZeroAsset}
          existingMaskAssetId={editLogic.maskInput?.assetId}
          maxMaskBytes={form.maxMaskBytes}
          onCancel={() => editLogic.setMaskEditorOpen(false)}
          onSave={editLogic.saveMask}
        />
      )}

      {sketchEditorState?.mode === 'blank' && (
        <SketchEditor
          base={{ kind: 'blank', width: blankSketchSize.width, height: blankSketchSize.height }}
          onSave={(asset, options) => handleSketchSave(asset, options)}
          onCancel={editLogic.closeSketchEditor}
        />
      )}
      {/* ADR-0010(2026-09-25 追記): used_as_input を古いキャッシュではなく取り直す間、
          既存のスケッチエディタと同じ見た目の「読み込み中」を出す。 */}
      {sketchEditorState?.mode === 'over' && editLogic.sketchOverAssetLoading && (
        <SketchLoadingDialog onCancel={editLogic.closeSketchEditor} />
      )}
      {sketchAsMarkup && editLogic.sketchOverAsset && (
        <SketchEditor
          base={{ kind: 'markup', asset: editLogic.sketchOverAsset, lines: editLogic.sketchMarkupAsset }}
          onSave={handleSketchMarkupSave}
          onCancel={editLogic.closeSketchEditor}
        />
      )}
      {sketchEditorState?.mode === 'over' && !sketchAsMarkup && editLogic.sketchOverAsset && (
        <SketchEditor
          base={{ kind: 'asset', asset: editLogic.sketchOverAsset }}
          onSave={(asset, options) => handleSketchSave(asset, options, sketchEditorState.inputId)}
          onCancel={editLogic.closeSketchEditor}
        />
      )}

      {regionEditorOpen && regionCanvas && (
        <RegionEditor
          canvases={{ input: form.inputsUsable ? (editLogic.positionZeroAsset ?? null) : null, output: regionBlankCanvas }}
          initialFrame={form.regionsFrame}
          initialRegions={form.regions}
          inputAssetIds={editLogic.images.map((i) => i.assetId)}
          maxInputImages={form.maxInputImages}
          delivery={form.regionsDelivery}
          kinds={form.regionsKinds}
          referenceImages={form.regionsReferenceImages}
          onSave={(regions, frame) => {
            form.setRegions(regions, frame)
            setRegionEditorOpen(false)
          }}
          onCancel={() => setRegionEditorOpen(false)}
        />
      )}

      {compositeEditorState && (
        <CompositeEditor
          init={
            compositeEditorState.mode === 'reopen'
              ? { kind: 'reopen', assetId: compositeEditorState.assetId }
              : { kind: 'new', sourceAssetIds: compositeEditorState.sourceAssetIds }
          }
          formSize={compositeCanvasSize}
          inputAssetIds={editLogic.images.map((i) => i.assetId)}
          regions={form.regions}
          onSave={editLogic.saveComposite}
          onCancel={editLogic.closeCompositeEditor}
        />
      )}
    </div>
  )
}
