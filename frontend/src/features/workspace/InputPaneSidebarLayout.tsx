/**
 * サイドバー配置(左列。ADR-0009 1章・2026-09-26 追記、2026-12-22 改訂)の並べ方。`InputPane` が
 * 組み立てたスロット(`InputPaneSlots`、`InputPaneBottomLayout` と共有)を受け、入力の枠
 * (入力画像・プロンプト・道具)→ モデル → サイズ・主なパラメーター → グループ → その他(畳む)の順に
 * 縦へ並べ、生成ボタン(`submitControls`)は列の下端(`.footer`)に固定する。列自体が縦に
 * スクロールし(`.scroll`。バーは出さず、下に隠れた設定を `HiddenSettingsRow` が並べる)、`InputPane.module.css` 側で `.pane[data-layout='sidebar']` の
 * padding/gap を 0 にして代わりにこの列が余白を持つ。状態・ハンドラは持たない。
 */
import { useRef } from 'react'
import { ComposerCard } from './ComposerCard'
import type { InputPaneSlots } from './InputPaneBottomLayout'
import { HiddenSettingsRow } from './HiddenSettingsRow'
import { useScrollEdges } from './useScrollEdges'
import styles from './InputPaneSidebarLayout.module.css'

/**
 * 続きがある向きの印。横線2本の先に、斜辺が45度の三角を1枚置く。画面の端に付ける
 * (飾り。上向きは CSS で反転する)。
 */
function ScrollMark({ direction }: { direction: 'up' | 'down' }) {
  return (
    <svg className={styles.scrollMark} data-direction={direction} width="11" height="23" viewBox="0 0 11 23" aria-hidden="true">
      <path d="M0 0H11V3H0zM0 6H11V9H0zM0 12H11L0 23z" />
    </svg>
  )
}

export function InputPaneSidebarLayout({
  inputImages,
  inputTools,
  onDropInputs,
  promptEditor,
  promptAssist,
  promptTools,
  submitControls,
  notices,
  modelField,
  paramFields,
  groupField,
  otherParams,
  importNotice,
}: InputPaneSlots) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const edges = useScrollEdges(scrollRef)
  return (
    <div className={styles.column}>
      <div
        className={styles.scrollArea}
        data-more-above={edges.above || undefined}
        data-more-below={edges.below || undefined}
      >
        <div className={styles.scroll} ref={scrollRef}>
          {importNotice}
          <ComposerCard onDropInputs={onDropInputs}>
            {inputImages}
            {promptAssist}
            {promptEditor}
            <div className={styles.tools}>
              {inputTools}
              <span className={styles.toolsSpacer} />
              {promptTools}
            </div>
          </ComposerCard>
          <div className={styles.params}>
            {modelField}
            {paramFields}
            {groupField}
            {otherParams}
          </div>
        </div>
        <ScrollMark direction="up" />
        <ScrollMark direction="down" />
      </div>

      <HiddenSettingsRow scrollRef={scrollRef} />
      <div className={styles.footer}>
        {notices}
        {submitControls}
      </div>
    </div>
  )
}
