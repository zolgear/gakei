import { describe, expect, it } from 'vitest'
import type { ParamDef } from '../../api/client'
import { UNSPECIFIED } from '../run-form/paramsBuilder'
import { changedParamCount } from './changedParams'

const def = (name: string, extra: Partial<ParamDef> = {}): ParamDef => ({
  name, type: 'int', label: name, required: false, description: '', ...extra,
})

describe('changedParamCount', () => {
  it('未指定と既定値と同じ値は数えない', () => {
    const defs = [def('a', { default: 0 }), def('b'), def('c', { type: 'enum', default: 'x' })]
    expect(changedParamCount(defs, {})).toBe(0)
    expect(changedParamCount(defs, { a: '0', b: '', c: UNSPECIFIED })).toBe(0)
    expect(changedParamCount(defs, { a: '2', b: '80', c: 'x' })).toBe(2)
  })
})
