/**
 * ボタンから開く小さなメニューの表示位置を追跡するフック。メニューは `document.body` 直下に
 * `position: fixed` で描く(入力エリアのスクロール領域の中に置くと、端で切れるため)。
 * 位置の決め方は `@` の候補リストと同じ(`mentionPlacement.ts`。既定は上、空きが無ければ下)。
 * スクロールや可視領域の変化に追従する。
 */
import { useLayoutEffect, useState, type RefObject } from 'react'
import { computeMentionPlacement, type MentionPlacement } from '../prompt-sets/mentionPlacement'
import { getAppBarHeight, getViewportBounds } from '../prompt-sets/useMentionPlacement'

export function useMenuPlacement(
  triggerRef: RefObject<HTMLElement | null>,
  menuRef: RefObject<HTMLElement | null>,
  open: boolean,
): MentionPlacement | null {
  const [placement, setPlacement] = useState<MentionPlacement | null>(null)

  useLayoutEffect(() => {
    if (!open) return

    function recompute() {
      const trigger = triggerRef.current
      const menu = menuRef.current
      if (!trigger || !menu) return
      const rect = trigger.getBoundingClientRect()
      const viewport = getViewportBounds()
      setPlacement(
        computeMentionPlacement({
          caretTop: rect.top,
          caretBottom: rect.bottom,
          caretLeft: rect.left,
          contentWidth: menu.offsetWidth,
          viewport,
          minTop: Math.max(viewport.top, getAppBarHeight()),
        }),
      )
    }

    recompute()

    const vv = window.visualViewport
    window.addEventListener('resize', recompute)
    vv?.addEventListener('resize', recompute)
    vv?.addEventListener('scroll', recompute)
    // scroll はバブルしないため、capture で祖先のどのスクロールも拾う。
    window.addEventListener('scroll', recompute, true)
    return () => {
      window.removeEventListener('resize', recompute)
      vv?.removeEventListener('resize', recompute)
      vv?.removeEventListener('scroll', recompute)
      window.removeEventListener('scroll', recompute, true)
    }
  }, [triggerRef, menuRef, open])

  return placement
}
