import { describe, expect, it } from 'vitest'
import type { ParamDef } from '../../api/client'
import { REPEAT_FIELD_NAME } from './repeat'
import { isStepperParam, stepValue } from './stepper'

const def: ParamDef = {
  name: 'n', type: 'int', label: '枚数', minimum: 1, maximum: 10, default: 1, required: false, description: '',
}

describe('stepper', () => {
  it('枚数と繰り返しだけを対象にする', () => {
    expect(isStepperParam(def)).toBe(true)
    expect(isStepperParam({ ...def, name: REPEAT_FIELD_NAME })).toBe(true)
    expect(isStepperParam({ ...def, name: 'steps' })).toBe(false)
  })

  it('空欄は既定値から数える', () => {
    expect(stepValue(def, '', 'up')).toBe('2')
    expect(stepValue(def, '', 'down')).toBeNull()
    expect(stepValue({ ...def, default: null }, '', 'up')).toBe('2')
  })

  it('上限と下限で止まり、範囲外の値は範囲に戻す', () => {
    expect(stepValue(def, '3', 'down')).toBe('2')
    expect(stepValue(def, '10', 'up')).toBeNull()
    expect(stepValue(def, '99', 'down')).toBe('10')
    expect(stepValue(def, 'abc', 'up')).toBeNull()
  })
})
