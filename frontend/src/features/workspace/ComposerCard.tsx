/**
 * 左の列の入力の枠(ADR-0009 1章・2026-12-22 追記)。入力画像、プロンプト、道具の列を1つの枠にまとめる。
 * 画像のドロップは枠のどこでも受け、その間は枠を強調する(列のほかの場所へのドロップは `InputPane` が受ける)。
 */
import { useState, type DragEvent, type ReactNode } from 'react'
import { isRelevantDragTypes } from '../run-form/dragDropAssets'
import styles from './InputPaneSidebarLayout.module.css'

interface ComposerCardProps {
  onDropInputs: (e: DragEvent<HTMLElement>) => void
  children: ReactNode
}

export function ComposerCard({ onDropInputs, children }: ComposerCardProps) {
  const [isDragOver, setIsDragOver] = useState(false)
  return (
    <div
      className={styles.composer}
      data-drag-over={isDragOver}
      onDragOver={(e) => {
        if (!isRelevantDragTypes(Array.from(e.dataTransfer.types))) return
        e.preventDefault()
        setIsDragOver(true)
      }}
      onDragLeave={(e) => {
        // 枠の中の要素をまたいだだけのときは消さない。
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return
        setIsDragOver(false)
      }}
      onDrop={(e) => {
        if (!isRelevantDragTypes(Array.from(e.dataTransfer.types))) return
        // 列全体(InputPane)も保険としてドロップを受けるので、ここで処理したら伝播を止める。
        e.stopPropagation()
        setIsDragOver(false)
        onDropInputs(e)
      }}
    >
      {children}
    </div>
  )
}
