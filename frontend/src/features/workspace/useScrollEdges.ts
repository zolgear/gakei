/** スクロールする枠の上・下に続きがあるか(端のぼかしを出すため)を追跡するフック。 */
import { useEffect, useState, type RefObject } from 'react'

export interface ScrollEdges {
  above: boolean
  below: boolean
}

export function useScrollEdges(scrollRef: RefObject<HTMLElement | null>): ScrollEdges {
  const [edges, setEdges] = useState<ScrollEdges>({ above: false, below: false })

  useEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return
    function update() {
      if (!scroll) return
      const above = scroll.scrollTop > 1
      const below = scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight - 1
      setEdges((prev) => (prev.above === above && prev.below === below ? prev : { above, below }))
    }
    const resize = new ResizeObserver(update)
    function observe() {
      if (!scroll) return
      resize.observe(scroll)
      for (const child of scroll.children) resize.observe(child)
    }
    observe()
    // 取り込みの知らせなど、後から増える子も見る。
    const mutation = new MutationObserver(() => {
      observe()
      update()
    })
    mutation.observe(scroll, { childList: true })
    scroll.addEventListener('scroll', update, { passive: true })
    return () => {
      scroll.removeEventListener('scroll', update)
      resize.disconnect()
      mutation.disconnect()
    }
  }, [scrollRef])

  return edges
}
