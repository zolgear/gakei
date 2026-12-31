import { describe, expect, it } from 'vitest'
import { regionToolTarget } from './regionTool'

const base = { supported: true, blank: false, count: 0, imageCount: 1, primaryUsable: true, modelTakesPrimary: true }

describe('regionToolTarget', () => {
  it('入力画像があれば1枚目、無ければ白紙', () => {
    expect(regionToolTarget(base)).toBe('primary')
    expect(regionToolTarget({ ...base, blank: true, imageCount: 0, primaryUsable: false })).toBe('blank')
  })

  it('入力画像があっても、白紙に付けた四角があるか、モデルが1枚目を受けなければ白紙', () => {
    expect(regionToolTarget({ ...base, blank: true, count: 2 })).toBe('blank')
    expect(regionToolTarget({ ...base, blank: true, primaryUsable: false, modelTakesPrimary: false })).toBe('blank')
  })

  it('対応しないモデルや、1枚目が使えないときは出さない', () => {
    expect(regionToolTarget({ ...base, supported: false })).toBeNull()
    expect(regionToolTarget({ ...base, primaryUsable: false })).toBeNull()
  })
})
