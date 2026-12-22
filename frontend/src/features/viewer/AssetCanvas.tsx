/**
 * 画像のパン/ズーム表示(react-zoom-pan-pinch)。ビューア(`/assets/:id`)とスタジオの結果
 * プレビュー(`ResultPane`)で共用する。
 * 初期表示は「画面に合わせる」(contain)。ただしコンテナより小さい画像は拡大せず等倍で中央に置く
 * (computeFitScale が常に 1 を上限にする)。
 * 表示倍率(× devicePixelRatio)が preview の実解像度(長辺2048px、
 * backend/app/domain/derivatives.py の PREVIEW_LONG_EDGE)を超えたら original に差し替える。
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  TransformComponent,
  TransformWrapper,
  useControls,
  type ReactZoomPanPinchRef,
} from 'react-zoom-pan-pinch'
import { assetUrl } from '../../api/assetUrl'
import type { ContentRatingLevel } from '../../api/client'
import { computeFitScale, type Size } from '../../lib/geometry'
import { useI18n } from '../../i18n'
import { shouldUseOriginal } from './viewerScale'
import { useAssetMaskState } from '../content-rating/useAssetMasked'
import { RatingBadge } from '../content-rating/RatingBadge'
import { CanvasRemaskButton } from '../content-rating/CanvasRemaskButton'
import { hideAsset, revealAsset } from '../content-rating/revealStore'
import { WithheldPlaceholder } from '../mods/WithheldPlaceholder'
import styles from './AssetCanvas.module.css'
import ratingStyles from '../content-rating/ContentRating.module.css'

// ADR-0004 / backend/app/domain/derivatives.py の PREVIEW_LONG_EDGE と合わせる。
const PREVIEW_LONG_EDGE = 2048

// ホイール1ノッチ、および +/− ボタン1回あたりの倍率の変化(10%)。
const ZOOM_STEP = 0.1

/** 表示に要るのは id と大きさだけ(`AssetDetail` のほか、共有のページの画像も渡せる)。 */
export interface CanvasImage {
  id: string
  width: number
  height: number
  /** 原本の形式。GIF なら最初から原本を出して再生する(ADR-0061 5章)。省くと静止画として扱う。 */
  mime?: string
}

interface AssetCanvasProps {
  asset: CanvasImage
  /** ズームツールバーの左に横並びで置く要素(ビューアの「← 戻る」など)。 */
  toolbarLeading?: ReactNode
  /** 画像の URL。既定は本人向けの配信 URL。共有のページは公開の URL を渡す(ADR-0029)。 */
  urlFor?: (variant: 'preview' | 'original') => string
  /** false なら拡大しても original に差し替えない(共有で原本を許していないとき。ADR-0029 4章)。 */
  allowOriginal?: boolean
  /**
   * レーティング(ADR-0049 5章)。ユーザー設定でマスクする段階なら、画像をぼかして「表示する」の
   * ボタンを重ねる(クリックはパン・ズームに使うので、どこを押しても外れる形にはしない)。
   * 外したあとは右下に「マスクする」のボタンを出す(2026-10-15)。
   * 省く(undefined)とマスクしない(共有のページ。ADR-0049 5章「出さない場所」)。
   */
  contentRating?: ContentRatingLevel | null
  /**
   * true なら、画像が枠に収まっている(全体表示の倍率以下の)あいだは、1本指の動きをパンに使わず
   * ページのスクロールに任せる(`touch-action: pan-y`)。狭い幅のビューアは画像の枠の下に情報欄が
   * 続くので、枠の上でもページを縦にスクロールできるようにする。ピンチでの拡大と、拡大したあとの
   * 1本指のパンは今までどおり。既定(false)は今までどおり(スタジオの結果エリアなど)。
   */
  pageScrollWhenFit?: boolean
  /**
   * 画像を残さなかった Asset(ADR-0051 4章)。true なら画像を読みに行かず、枠いっぱいに
   * 「画像なし(拒否)」の表示を出す(パン・ズームのツールバーも出さない。`toolbarLeading` は残す)。
   */
  withheld?: boolean
  /** 置き換えの表示に添える判定の label と message。 */
  withheldLabel?: string | null
  withheldMessage?: string | null
  /**
   * 画像を読めなかったとき(後から判定で画像を消された 410 など)。呼び出し側が詳細を取り直し、
   * 画像なしなら置き換えの表示に切り替える。
   */
  onImageError?: () => void
}

function CanvasToolbar({ scalePercent, leading }: { scalePercent: number; leading?: ReactNode }) {
  const controls = useControls()
  const { t } = useI18n()
  return (
    <div className={styles.toolbarRow}>
      {leading}
      <div className={styles.toolbar}>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t.viewer.zoomOut}
          title={t.viewer.zoomOutTitle}
          onClick={() => controls.zoomOut(ZOOM_STEP)}
        >
          −
        </button>
        <span className={styles.scaleLabel}>{scalePercent}%</span>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t.viewer.zoomIn}
          title={t.viewer.zoomInTitle}
          onClick={() => controls.zoomIn(ZOOM_STEP)}
        >
          +
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t.viewer.fitToScreen}
          title={t.viewer.fitToScreen}
          onClick={() => controls.fitToView({ mode: 'contain' })}
        >
          {/* 四隅の角: 画面に収める */}
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t.viewer.actualSize}
          title={t.viewer.actualSize}
          onClick={() => controls.centerView(1)}
        >
          {/* 1:1 */}
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M3.5 4.5l1.5-1v9M11 4.5l1.5-1v9M8 6.5v.5M8 9.5v.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
    </div>
  )
}

/** 市松模様(index.css の `.checkerboard`。20px 角)を、表示倍率によらず画面で同じ大きさにする。 */
function checkerboardScale(scalePercent: number): { backgroundSize: string; backgroundPosition: string } {
  const cell = 2000 / Math.max(1, scalePercent)
  const half = cell / 2
  return {
    backgroundSize: `${cell}px ${cell}px`,
    backgroundPosition: `0 0, 0 ${half}px, ${half}px -${half}px, -${half}px 0px`,
  }
}

export function AssetCanvas({
  asset,
  toolbarLeading,
  urlFor,
  allowOriginal = true,
  contentRating,
  pageScrollWhenFit = false,
  withheld = false,
  withheldLabel,
  withheldMessage,
  onImageError,
}: AssetCanvasProps) {
  if (withheld) {
    return (
      <div className={`${styles.canvasArea} ${styles.withheldArea}`}>
        {toolbarLeading && <div className={styles.toolbarRow}>{toolbarLeading}</div>}
        <WithheldPlaceholder variant="canvas" label={withheldLabel} message={withheldMessage} />
      </div>
    )
  }
  return (
    <ImageCanvas
      asset={asset}
      toolbarLeading={toolbarLeading}
      urlFor={urlFor}
      allowOriginal={allowOriginal}
      contentRating={contentRating}
      pageScrollWhenFit={pageScrollWhenFit}
      onImageError={onImageError}
    />
  )
}

function ImageCanvas({
  asset,
  toolbarLeading,
  urlFor,
  allowOriginal = true,
  contentRating,
  pageScrollWhenFit = false,
  onImageError,
}: Omit<AssetCanvasProps, 'withheld' | 'withheldLabel' | 'withheldMessage'>) {
  const { t } = useI18n()
  const { masked, revealed } = useAssetMaskState(asset.id, contentRating)
  // asset が切り替わったら preview から見直す(差し替え前の倍率を引きずらない)。
  // effect ではなく、レンダー中に「直前に見ていた asset.id」とズレていたらその場で補正する
  // (React 公式が薦める「props から派生した state をリセットする」書き方)。
  // ADR-0061 5章: アニメーション GIF の派生は1コマ目の静止画なので、原本を出して再生する。
  // GIF は動かすため、SVG(ADR-0062)は拡大しても粗くならないように、最初から原本を出す。
  const initialVariant: 'preview' | 'original' =
    (asset.mime === 'image/gif' || asset.mime === 'image/svg+xml') && allowOriginal ? 'original' : 'preview'
  const [variantState, setVariantState] = useState<{ assetId: string; variant: 'preview' | 'original' }>(
    () => ({ assetId: asset.id, variant: initialVariant }),
  )
  if (variantState.assetId !== asset.id) {
    setVariantState({ assetId: asset.id, variant: initialVariant })
  }
  const variant = variantState.variant
  function setVariant(next: 'preview' | 'original') {
    setVariantState((s) => ({ ...s, variant: next }))
  }

  const [scalePercent, setScalePercent] = useState(100)
  // 画像全体が枠に収まっているか(pageScrollWhenFit のときだけ使う)。初期表示は全体表示なので true。
  // asset が変わったら、上の variantState と同じ書き方で true に戻す。
  const [fitState, setFitState] = useState<{ assetId: string; fits: boolean }>(() => ({ assetId: asset.id, fits: true }))
  if (fitState.assetId !== asset.id) {
    setFitState({ assetId: asset.id, fits: true })
  }
  const scrollPage = pageScrollWhenFit && fitState.fits
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [containerSize, setContainerSize] = useState<Size | null>(null)

  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    const update = () => setContainerSize({ width: el.clientWidth, height: el.clientHeight })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  function handleTransform(_ref: ReactZoomPanPinchRef, state: { scale: number }) {
    setScalePercent(Math.round(state.scale * 100))
    if (pageScrollWhenFit && containerSize) {
      // 拡大の倍率そのものではなく「画像が枠に収まるか」で決める(画面に合わせるボタンの倍率と
      // computeFitScale のわずかな差や、枠より小さい画像を等倍で出す場合も同じに扱える)。
      const fits =
        asset.width * state.scale <= containerSize.width + 1 && asset.height * state.scale <= containerSize.height + 1
      setFitState((s) => (s.fits === fits ? s : { ...s, fits }))
    }
    if (variant === 'original' || !allowOriginal) return
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    if (shouldUseOriginal(state.scale, asset, PREVIEW_LONG_EDGE, dpr)) {
      setVariant('original')
    }
  }

  return (
    <div
      ref={containerRef}
      className={styles.canvasArea}
      // 収まっているあいだは縦のスワイプをページのスクロールに渡し(ピンチはページを拡大せず
      // ライブラリに届く)、拡大中はパンとピンチを全部ライブラリに任せる。
      style={pageScrollWhenFit ? { touchAction: scrollPage ? 'pan-y' : 'none' } : undefined}
    >
      {containerSize && (
        <TransformWrapper
          // asset が変わるたびに作り直し、パン/ズーム状態をリセットする(前の画像の倍率を
          // 引きずらない)。
          key={asset.id}
          initialScale={computeFitScale(containerSize, asset)}
          minScale={0.05}
          maxScale={16}
          // 既定の smooth=true は step に deltaY(マウスは1ノッチ100)を掛けるため、
          // 1ノッチで 150% 動いてしまう。固定の 10% 刻みにする。
          smooth={false}
          wheel={{ step: ZOOM_STEP }}
          centerOnInit
          onTransform={handleTransform}
          // 収まっているあいだは1本指のパンを止める。ライブラリが touchmove を preventDefault しなく
          // なり、ブラウザがページをスクロールする(ピンチは panning と別の扱いなので効く)。
          panning={{ disabled: scrollPage }}
        >
          <CanvasToolbar scalePercent={scalePercent} leading={toolbarLeading} />
          <TransformComponent
            wrapperClass={styles.wrapper}
            // ライブラリが注入する <style> の `width/height: fit-content` が .wrapper と同じ詳細度で
            // 後勝ちし、ラッパーが画像の等倍サイズに縮む。パン境界(getComponentsSizes)がその
            // 誤った高さで計算され、縦長画像を等倍にすると上下の可動範囲が 0 になる。
            // インラインスタイルで読み込み順に依存せず 100% にする。
            wrapperStyle={{ width: '100%', height: '100%' }}
            contentClass={styles.content}
          >
            <img
              src={urlFor ? urlFor(variant) : assetUrl(asset.id, variant)}
              // 市松模様は画像の下だけに敷く(透過の部分だけに見える)。画像ごと縮むので、模様は逆に広げて
              // 画面での大きさをそろえる。
              className="checkerboard"
              alt={t.viewer.imageAlt}
              width={asset.width}
              height={asset.height}
              style={{
                width: asset.width,
                height: asset.height,
                ...checkerboardScale(scalePercent),
                // 画像は transform で縮めて出すので、ぼかしの強さは画像の大きさに比べて決める。
                ...(masked
                  ? { filter: `blur(${Math.max(16, Math.round(Math.max(asset.width, asset.height) / 30))}px)`, clipPath: 'inset(0)' }
                  : null),
              }}
              // 明示的に draggable=false にする(既定は true)。react-zoom-pan-pinch は
              // draggable="true" な要素の上ではパン用の mousedown を横取りしない仕様のため、
              // ここをドラッグ元にすると「画像上をドラッグして移動する」パン操作が壊れる。
              // 「入力に使う」ボタンが同じ用途を安全に提供しているので、ここはドラッグ元にしない。
              draggable={false}
              onError={onImageError}
            />
          </TransformComponent>
        </TransformWrapper>
      )}
      {masked && (
        <div className={ratingStyles.canvasMask}>
          {contentRating ? (
            <RatingBadge level={contentRating} size="mask" />
          ) : (
            <span className={ratingStyles.badge} data-size="mask" data-level="unrated">
              {t.contentRating.unrated}
            </span>
          )}
          <button type="button" className={ratingStyles.revealButton} onClick={() => revealAsset(asset.id)}>
            {t.contentRating.reveal}
          </button>
        </div>
      )}
      {revealed && <CanvasRemaskButton onRemask={() => hideAsset(asset.id)} />}
    </div>
  )
}
