/**
 * サイズ入力。比率のボタン(`sizeRatios.ts`)+ プリセット選択 + 任意の幅×高さ。
 * 幅×高さの欄は「任意の幅 × 高さ」を選んだとき(とプリセットに無いサイズのとき)だけ出す。
 * 「◯の倍数に丸める」ボタンは廃止し、代わりに入力欄の blur 時と送信時に自動で丸める
 * (RunForm.tsx の送信処理側。ここでは blur 時の丸めと、丸めたことを知らせる一時的な注記を持つ)。
 */
import { useEffect, useRef, useState } from 'react'
import type { SizeConstraints } from '../../api/client'
import { fmt, useI18n } from '../../i18n'
import {
  customSizeLabel,
  hasExperimentalSizes,
  isExperimentalSize,
  roundSizeStateToMultiple,
  roundDimension,
  sizePresetsFor,
  swapSizeState,
  validateSizeState,
  type SizeState,
} from './sizeValidation'
import { activeSizeRatio, sizeRatioOptions, sizeStateForRatio } from './sizeRatios'
import { summaryAttrs } from '../workspace/settingSummary'
import styles from './ParamField.module.css'
import sizeStyles from './SizeInput.module.css'

interface SizeInputProps {
  constraints: SizeConstraints
  value: SizeState
  onChange: (next: SizeState) => void
}

interface RoundNote {
  field: 'width' | 'height'
  from: number
  to: number
}

// 一時的な注記を消すまでの時間(ミリ秒)。
const ROUND_NOTE_TIMEOUT_MS = 4000

function findPresetIndex(presets: ReturnType<typeof sizePresetsFor>, value: SizeState): number {
  return presets.findIndex((p) => {
    if (p.value.mode !== value.mode) return false
    if (p.value.mode !== 'custom') return true
    return p.value.width === value.width && p.value.height === value.height
  })
}

/** 比率の図形の大きさ(px)。どの比率でも見た目の面積がおよそ同じになるようにする。 */
function ratioShapeSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.sqrt(260 / (width * height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

export function SizeInput({ constraints, value, onChange }: SizeInputProps) {
  const { t } = useI18n()
  const si = t.runForm.sizeInput
  // プロバイダーの制約で選べるものだけ(auto を受け付けない・長辺が短いプロバイダーなど)。
  const presets = sizePresetsFor(constraints)
  const presetIndex = findPresetIndex(presets, value)
  // 「任意の幅 × 高さ」を選んだら、値がプリセットと同じでも幅×高さの欄を出したままにする
  // (打っている途中でプリセットと一致しても、欄が消えないように)。
  const [customOpen, setCustomOpen] = useState(false)
  const isCustom = value.mode === 'custom' && (customOpen || presetIndex < 0)
  const selectValue = isCustom || presetIndex < 0 ? 'custom' : String(presetIndex)
  const activeRatio = activeSizeRatio(value)

  // 表示中の値に対して丸めた後の状態で検証する(丸めは blur・送信時に自動で行われるため、
  // 「16の倍数でない」エラーは実質常に解消される想定。それでも残る制約だけをここで示す)。
  const effectiveState = roundSizeStateToMultiple(constraints, value)
  const validation = validateSizeState(constraints, effectiveState)
  const experimental =
    value.mode === 'custom' &&
    hasExperimentalSizes(constraints) &&
    isExperimentalSize(effectiveState.width, effectiveState.height)

  const [roundNote, setRoundNote] = useState<RoundNote | null>(null)
  const noteTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (noteTimeoutRef.current) clearTimeout(noteTimeoutRef.current)
    }
  }, [])

  function showRoundNote(note: RoundNote) {
    setRoundNote(note)
    if (noteTimeoutRef.current) clearTimeout(noteTimeoutRef.current)
    noteTimeoutRef.current = setTimeout(() => setRoundNote(null), ROUND_NOTE_TIMEOUT_MS)
  }

  function handlePresetChange(raw: string) {
    setCustomOpen(raw === 'custom')
    if (raw === 'custom') {
      onChange({ mode: 'custom', width: value.width || 1024, height: value.height || 1024 })
      return
    }
    const preset = presets[Number(raw)].value
    onChange({ mode: preset.mode, width: preset.width ?? 1024, height: preset.height ?? 1024 })
  }

  // 「×」ボタン: 幅と高さを入れ替える。丸めは swapSizeState が blur 時と同じ規則で行う。
  function handleSwap() {
    onChange(swapSizeState(constraints, value))
  }

  function handleWidthBlur() {
    const rounded = roundDimension(constraints, value.width)
    if (rounded !== value.width) {
      showRoundNote({ field: 'width', from: value.width, to: rounded })
      onChange({ ...value, width: rounded })
    }
  }

  function handleHeightBlur() {
    const rounded = roundDimension(constraints, value.height)
    if (rounded !== value.height) {
      showRoundNote({ field: 'height', from: value.height, to: rounded })
      onChange({ ...value, height: rounded })
    }
  }

  return (
    <div
      className={sizeStyles.sizeField}
      {...summaryAttrs(
        value.mode === 'custom'
          ? { label: si.label, value: `${effectiveState.width} × ${effectiveState.height}`, bare: true }
          : { label: si.label, value: presets[presetIndex]?.label ?? '' },
      )}
    >
      <div className={sizeStyles.headRow}>
        <label htmlFor="size-preset" title="size">
          {si.label}
        </label>
        <select
          id="size-preset"
          className={sizeStyles.presetSelect}
          value={selectValue}
          onChange={(e) => handlePresetChange(e.target.value)}
        >
          {presets.map((preset, index) => (
            <option key={preset.label} value={index}>
              {preset.label}
            </option>
          ))}
          <option value="custom">{customSizeLabel()}</option>
        </select>
      </div>

      <div className={sizeStyles.ratios} role="group" aria-label={si.ratioGroup}>
        {sizeRatioOptions(constraints).map((ratio) => (
          <button
            key={ratio.key}
            type="button"
            className={sizeStyles.ratio}
            aria-pressed={activeRatio === ratio.key}
            onClick={() => {
              setCustomOpen(false)
              onChange(sizeStateForRatio(constraints, value, ratio.key))
            }}
          >
            <span className={sizeStyles.ratioIcon} aria-hidden="true">
              <span
                className={sizeStyles.ratioShape}
                data-auto={ratio.key === 'auto' || undefined}
                style={ratioShapeSize(ratio.width, ratio.height)}
              />
            </span>
            {ratio.key === 'auto' ? si.ratioAuto : ratio.key}
          </button>
        ))}
      </div>

      <div className={sizeStyles.sizeRow}>
        {isCustom && (
          // 幅・×・高さは1つのまとまりにし、行に収まらないときはまとめて次の行へ折り返す
          // (数値欄が潰れて4桁が欠けないように)。
          <div className={sizeStyles.dimensions}>
            <input
              id="size-width"
              type="number"
              inputMode="numeric"
              aria-label={si.widthAria}
              className={sizeStyles.dimensionInput}
              value={value.width}
              onChange={(e) => {
                setCustomOpen(true)
                onChange({ ...value, width: Number(e.target.value) })
              }}
              onBlur={handleWidthBlur}
            />
            <button
              type="button"
              className={sizeStyles.swapButton}
              aria-label={si.swapLabel}
              title={si.swapLabel}
              onClick={handleSwap}
            >
              ×
            </button>
            <input
              id="size-height"
              type="number"
              inputMode="numeric"
              aria-label={si.heightAria}
              className={sizeStyles.dimensionInput}
              value={value.height}
              onChange={(e) => {
                setCustomOpen(true)
                onChange({ ...value, height: Number(e.target.value) })
              }}
              onBlur={handleHeightBlur}
            />
          </div>
        )}
      </div>

      {roundNote && (
        <p className={styles.hint}>
          {fmt(constraints.round_down ? si.roundedDownNote : si.roundedNote, {
            multipleOf: constraints.multiple_of,
            field: roundNote.field === 'width' ? si.fieldWidth : si.fieldHeight,
            from: roundNote.from,
            to: roundNote.to,
          })}
        </p>
      )}

      {value.mode === 'custom' && experimental && (
        <p className={styles.hint}>{si.experimentalNote}</p>
      )}

      {!validation.valid && (
        <ul className={sizeStyles.errors}>
          {validation.errors.map((err) => (
            <li key={err}>{err}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
