import { describe, expect, it } from 'vitest'
import type { ParamDef } from '../../api/client'
import { UNSPECIFIED } from '../run-form/paramsBuilder'
import { isBelowFold, paramSummary, summaryAttrs } from './settingSummary'

function def(over: Partial<ParamDef>): ParamDef {
  return { name: 'x', label: '項目', type: 'enum', ...over } as ParamDef
}

describe('paramSummary', () => {
  it('選択肢は表示名で出し、ファイル形式は名前を省く', () => {
    const d = def({ name: 'output_format', choices: ['png'], choice_labels: { png: 'PNG' } })
    expect(paramSummary(d, 'png')).toEqual({ label: '項目', value: 'PNG', bare: true })
  })
  it('未指定なら、使われる既定値を出す。既定も無ければ名前だけ', () => {
    expect(paramSummary(def({ choices: ['a'], default: 'a' }), UNSPECIFIED).value).toBe('a')
    expect(paramSummary(def({ choices: ['a'] }), UNSPECIFIED).value).toBe('')
    expect(paramSummary(def({ type: 'int', default: 4 }), '').value).toBe('4')
    expect(paramSummary(def({ type: 'int', default: 4 }), '7').value).toBe('7')
  })
  it('文章は名前だけにする', () => {
    expect(paramSummary(def({ type: 'text' }), '長い文章').value).toBe('')
  })
  it('値が無いときは名前を省かない', () => {
    expect(summaryAttrs({ label: 'a', value: '', bare: true })['data-summary-bare']).toBeUndefined()
  })
})

describe('isBelowFold', () => {
  it('見出しの高さまで見えていれば隠れていない', () => {
    expect(isBelowFold({ top: 100, height: 200 }, 130)).toBe(false)
    expect(isBelowFold({ top: 110, height: 200 }, 130)).toBe(true)
    expect(isBelowFold({ top: 110, height: 20 }, 130)).toBe(false)
  })
})
