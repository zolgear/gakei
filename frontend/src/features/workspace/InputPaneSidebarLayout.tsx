/**
 * サイドバー配置(左列。ADR-0009 1章・2026-09-26 追記、2026-12-22 改訂)の並べ方。`InputPane` が
 * 組み立てたスロット(`InputPaneSlots`、`InputPaneBottomLayout` と共有)を受け、入力の枠
 * (入力画像・プロンプト・道具)→ モデル → サイズ・主なパラメーター → グループ → その他(畳む)の順に
 * 縦へ並べ、生成ボタン(`submitControls`)は列の下端(`.footer`)に固定する。列自体が縦に
 * スクロールし(`.scroll`)、`InputPane.module.css` 側で `.pane[data-layout='sidebar']` の
 * padding/gap を 0 にして代わりにこの列が余白を持つ。状態・ハンドラは持たない。
 */
import { ComposerCard } from './ComposerCard'
import type { InputPaneSlots } from './InputPaneBottomLayout'
import styles from './InputPaneSidebarLayout.module.css'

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
  return (
    <div className={styles.column}>
      <div className={styles.scroll}>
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

      <div className={styles.footer}>
        {notices}
        {submitControls}
      </div>
    </div>
  )
}
