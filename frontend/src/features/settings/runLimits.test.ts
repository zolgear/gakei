import { describe, expect, it } from 'vitest'
import { isValidMaxConcurrent, isValidPerMinute, runLimitsDraft, runLimitsPatch } from './runLimits'

const limits = {
  max_concurrent: 4,
  requests_per_minute: null,
  images_per_minute: 20,
  models: [{ model: 'a', label: 'A', requests_per_minute: 9, images_per_minute: null }],
}

describe('runLimits', () => {
  it('shows null as empty', () => {
    expect(runLimitsDraft(limits)).toEqual({
      maxConcurrent: '4',
      common: { requests: '', images: '20' },
      models: [{ model: 'a', requests: '9', images: '' }],
    })
  })

  it('sends only changed fields, with empty as null', () => {
    expect(runLimitsPatch({})).toBeNull()
    expect(runLimitsPatch({ maxConcurrent: ' 8 ' })).toEqual({ max_concurrent: 8 })
    expect(runLimitsPatch({ common: { requests: '60', images: ' ' } })).toEqual({
      requests_per_minute: 60,
      images_per_minute: null,
    })
    expect(runLimitsPatch({ models: [{ model: 'a', requests: '', images: '5' }] })).toEqual({
      models: [{ model: 'a', requests_per_minute: null, images_per_minute: 5 }],
    })
  })

  it('checks ranges and allows empty only for per-minute limits', () => {
    expect(['1', '100'].every(isValidMaxConcurrent)).toBe(true)
    expect(['', '0', '101', '1.5', '-1'].some(isValidMaxConcurrent)).toBe(false)
    expect(['', '1', '100000'].every(isValidPerMinute)).toBe(true)
    expect(['0', '100001', '2.5', 'x'].some(isValidPerMinute)).toBe(false)
  })
})
