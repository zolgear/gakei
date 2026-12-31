/**
 * 下段配置(既定、ADR-0009 1章・2026-09-22 承認分)の並べ方。`InputPane` が組み立てた
 * スロット(ReactNode)を受けて、チップ行 → 2列グリッド(左: プロンプト、右: 設定)を
 * 現行の DOM のまま組み立てるだけで、状態・ハンドラは持たない。サイドバー配置
 * (`InputPaneSidebarLayout`、予定)も同じ `InputPaneSlots` を受ける。
 */
import type { DragEvent, ReactNode } from 'react'
import styles from './InputPane.module.css'

/** `InputPane` が組み立てた各部分の受け渡し口。配置(bottom/sidebar)ごとの並べ方が使う。 */
export interface InputPaneSlots {
  inputImages: ReactNode
  /** 入力画像の道具(追加・スケッチ・領域・配置)。下段ではチップ行に含むので null。 */
  inputTools: ReactNode
  /** 入力の枠へのドロップ(サイドバー配置だけ。下段ではチップ行と `InputPane` が受ける)。 */
  onDropInputs: (e: DragEvent<HTMLElement>) => void
  promptEditor: ReactNode
  /** プロンプトの上に出す、領域の入力の補助(ADR-0053)。無ければ null。 */
  promptAssist: ReactNode
  promptTools: ReactNode
  submitControls: ReactNode
  notices: ReactNode
  modelField: ReactNode
  paramFields: ReactNode
  /** 出力を入れるグループ(ADR-0022)。主なパラメーターの後に1行で置く。 */
  groupField: ReactNode
  otherParams: ReactNode
  /** 画像の生成情報を読み込んだ後の通知(ADR-0038 9章)。無ければ null。先頭に置く。 */
  importNotice: ReactNode
}

export function InputPaneBottomLayout({
  inputImages,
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
    <>
      {importNotice}
      {inputImages}

      <div className={styles.grid}>
        <div className={styles.promptColumn}>
          {promptAssist}
          {promptEditor}
          <div className={styles.promptActionsRow}>
            {promptTools}
            <span className={styles.actionsSpacer} />
            {submitControls}
          </div>
          {notices}
        </div>

        <div className={styles.settingsColumn}>
          <div className={styles.settingsGrid}>
            {modelField}
            {paramFields}
            {groupField}
            {otherParams}
          </div>
        </div>
      </div>
    </>
  )
}
