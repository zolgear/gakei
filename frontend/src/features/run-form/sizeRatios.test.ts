import { describe, expect, it } from 'vitest'
import type { SizeConstraints } from '../../api/client'
import { activeSizeRatio, sizeRatioOptions, sizeStateForRatio } from './sizeRatios'

const openai: SizeConstraints = {
  multiple_of: 16,
  max_long_edge: 3840,
  min_total_pixels: 655_360,
  max_total_pixels: 8_294_400,
  min_aspect_ratio: 1 / 3,
  max_aspect_ratio: 3,
  allow_auto: true,
  round_down: false,
}
const sdwebui: SizeConstraints = {
  ...openai,
  multiple_of: 8,
  max_long_edge: 2048,
  min_total_pixels: 256 * 256,
  max_total_pixels: 2048 * 2048,
  allow_auto: false,
  round_down: true,
}
const custom = (width: number, height: number) => ({ mode: 'custom' as const, width, height })

describe('sizeRatioOptions', () => {
  it('プリセットのある比率を、自動を先頭に出す', () => {
    expect(sizeRatioOptions(openai).map((o) => o.key)).toEqual(['auto', '1:1', '3:2', '2:3', '16:9', '9:16'])
  })

  it('制約で選べるプリセットが無い比率は出さない', () => {
    expect(sizeRatioOptions(sdwebui).map((o) => o.key)).toEqual(['auto', '1:1', '3:2', '2:3'])
  })
})

describe('activeSizeRatio', () => {
  it('未指定と auto は自動、比率に当たらない任意のサイズは null', () => {
    expect(activeSizeRatio({ ...custom(1024, 1024), mode: 'unspecified' })).toBe('auto')
    expect(activeSizeRatio({ ...custom(1024, 1024), mode: 'auto' })).toBe('auto')
    expect(activeSizeRatio(custom(3840, 2160))).toBe('16:9')
    expect(activeSizeRatio(custom(1200, 1000))).toBeNull()
    expect(activeSizeRatio(custom(0, 0))).toBeNull()
  })
})

describe('sizeStateForRatio', () => {
  it('今の総画素数にいちばん近いプリセットを選ぶ', () => {
    expect(sizeStateForRatio(openai, custom(1024, 1024), '16:9')).toEqual(custom(2560, 1440))
    expect(sizeStateForRatio(openai, custom(3840, 2160), '9:16')).toEqual(custom(2160, 3840))
    expect(sizeStateForRatio(openai, custom(2560, 1440), '1:1')).toEqual(custom(2048, 2048))
    expect(sizeStateForRatio(openai, custom(1536, 1024), '1:1')).toEqual(custom(1024, 1024))
  })

  it('すでにその比率なら変えない', () => {
    const state = custom(1280, 1280)
    expect(sizeStateForRatio(openai, state, '1:1')).toBe(state)
  })

  it('自動は、auto を受け付けないプロバイダーでは未指定にする', () => {
    expect(sizeStateForRatio(openai, custom(1024, 1024), 'auto').mode).toBe('auto')
    expect(sizeStateForRatio(sdwebui, custom(1024, 1024), 'auto').mode).toBe('unspecified')
  })
})
