/**
 * 入力列の下に隠れている設定を、生成ボタンの上に1行で並べる(サイドバー配置)。スクロールバーの
 * かわりに「下に続きがある」ことを示す。見えてきた項目は並びから消え、押すとその項目へ移る。
 * 1行に入らない分は「ほか N」にまとめる。
 *
 * 対象は、スクロールする枠の中の `data-summary-label` を持つ要素(`settingSummary.ts`)。
 * 枠があふれている間は、中身が空でも行の高さを保つ(スクロール中に枠の高さが変わらないように)。
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { fmt, useI18n } from '../../i18n'
import { isBelowFold } from './settingSummary'
import styles from './HiddenSettingsRow.module.css'

/** 行の高さ(px)。`HiddenSettingsRow.module.css` の `.row` と合わせる。 */
const ROW_HEIGHT = 32

interface HiddenSetting {
  key: string
  label: string
  value: string
  bare: boolean
  element: HTMLElement
}

function collectHidden(scroll: HTMLElement): HiddenSetting[] {
  const bottom = scroll.getBoundingClientRect().bottom
  return [...scroll.querySelectorAll<HTMLElement>('[data-summary-label]')]
    .filter((el) => {
      // 畳んだ「その他」の中身は数えない(「その他」の見出しが代わりに出る)。
      const details = el.closest('details')
      if (details && !details.open && !el.matches('summary')) return false
      return isBelowFold(el.getBoundingClientRect(), bottom)
    })
    .map((element, index) => ({
      key: `${index}:${element.dataset.summaryLabel}`,
      label: element.dataset.summaryLabel ?? '',
      value: element.dataset.summaryValue ?? '',
      bare: element.dataset.summaryBare !== undefined,
      element,
    }))
}

function sameItems(a: HiddenSetting[], b: HiddenSetting[]): boolean {
  return (
    a.length === b.length &&
    a.every((x, i) => x.element === b[i].element && x.label === b[i].label && x.value === b[i].value)
  )
}

export function HiddenSettingsRow({ scrollRef }: { scrollRef: RefObject<HTMLElement | null> }) {
  const { t } = useI18n()
  const hs = t.workspace.inputPane.hiddenSettings
  const [items, setItems] = useState<HiddenSetting[]>([])
  const [overflowing, setOverflowing] = useState(false)
  const [fitCount, setFitCount] = useState(0)
  const rowRef = useRef<HTMLDivElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return
    let frame = 0
    function update() {
      frame = 0
      if (!scroll) return
      const reserved = rowRef.current ? ROW_HEIGHT : 0
      setOverflowing(scroll.scrollHeight > scroll.clientHeight + reserved + 1)
      const next = collectHidden(scroll)
      setItems((prev) => (sameItems(prev, next) ? prev : next))
    }
    function schedule() {
      if (frame === 0) frame = requestAnimationFrame(update)
    }
    schedule()
    scroll.addEventListener('scroll', schedule, { passive: true })
    const resize = new ResizeObserver(schedule)
    resize.observe(scroll)
    for (const child of scroll.children) resize.observe(child)
    const mutation = new MutationObserver(() => {
      for (const child of scroll.children) resize.observe(child)
      schedule()
    })
    mutation.observe(scroll, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-summary-label', 'data-summary-value', 'open'],
    })
    return () => {
      cancelAnimationFrame(frame)
      scroll.removeEventListener('scroll', schedule)
      resize.disconnect()
      mutation.disconnect()
    }
  }, [scrollRef])

  // 1行目に入った数を数える(入らない分は折り返して、行の外に隠れている)。
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    function measure() {
      if (!list) return
      const chips = [...list.children] as HTMLElement[]
      setFitCount(chips.filter((chip) => chip.offsetTop === chips[0].offsetTop).length)
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(list)
    return () => resize.disconnect()
  }, [items, overflowing])

  function reveal(element: HTMLElement) {
    const scroll = scrollRef.current
    if (!scroll) return
    const offset = element.getBoundingClientRect().top - scroll.getBoundingClientRect().top
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // 「その他」は見出し自体が操作の対象。
    const control = element.tagName === 'SUMMARY' ? null : element.querySelector<HTMLElement>('select, input, textarea, button')
    ;(control ?? element).focus({ preventScroll: true })
    scroll.scrollTo({
      top: scroll.scrollTop + offset - scroll.clientHeight / 2,
      behavior: smooth ? 'smooth' : 'auto',
    })
  }

  if (!overflowing) return null
  const rest = items.length - fitCount
  return (
    <div ref={rowRef} className={styles.row} role="group" aria-label={hs.label}>
      <div ref={listRef} className={styles.list}>
        {items.map((item, index) => (
          <button
            key={item.key}
            type="button"
            className={styles.chip}
            tabIndex={index < fitCount ? undefined : -1}
            aria-hidden={index < fitCount ? undefined : true}
            title={item.value ? `${item.label}: ${item.value}` : item.label}
            onClick={() => reveal(item.element)}
          >
            {(!item.bare || item.value === '') && <span className={styles.name}>{item.label}</span>}
            {item.value !== '' && <span className={styles.value}>{item.value}</span>}
          </button>
        ))}
      </div>
      {rest > 0 && (
        <button type="button" className={styles.more} onClick={() => reveal(items[fitCount].element)}>
          {fmt(hs.more, { count: rest })}
        </button>
      )}
    </div>
  )
}
