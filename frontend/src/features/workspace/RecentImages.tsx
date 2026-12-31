/**
 * 結果エリアの空の状態に並べる、最近の生成画像(ADR-0009 1章・2026-12-22 追記)。押すと結果エリアに
 * 表示し、そこから「入力に使う」などへ進める。まだ1枚も無ければ `fallback` の案内文を出す。
 */
import { Link } from 'react-router'
import type { AssetSummary } from '../../api/client'
import { useI18n } from '../../i18n'
import { focalStyle } from '../../lib/focalPoint'
import { AssetThumb } from '../content-rating/AssetThumb'
import styles from './RecentImages.module.css'

interface RecentImagesProps {
  /** 取得中は undefined(案内文をちらつかせない)。 */
  items: AssetSummary[] | undefined
  fallback: string
  onSelect: (assetId: string) => void
}

export function RecentImages({ items, fallback, onSelect }: RecentImagesProps) {
  const { t } = useI18n()
  const rp = t.workspace.resultPane
  if (items === undefined) return <div className={styles.root} />
  if (items.length === 0) return <p className={styles.fallback}>{fallback}</p>
  return (
    <div className={styles.root}>
      <div className={styles.inner}>
        <div className={styles.head}>
          <h2 className={styles.heading}>{rp.recentHeading}</h2>
          <Link to="/" className={styles.link}>
            {rp.openHistory}
          </Link>
        </div>
        <div className={styles.grid}>
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className={styles.tile}
              aria-label={rp.showThisOutputAria}
              onClick={() => onSelect(item.id)}
            >
              <AssetThumb
                assetId={item.id}
                rating={item.content_rating}
                badge
                withheld={item.content_withheld}
                className={styles.image}
                style={focalStyle(item.focal_point)}
                alt=""
                draggable={false}
              />
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
