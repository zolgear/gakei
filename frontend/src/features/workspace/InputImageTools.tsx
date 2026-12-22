/**
 * 左の列のプロンプトの下に並べる、入力画像の道具(画像を追加・スケッチ・領域・配置)。
 * 以前は入力画像のタイルと同じ大きさの点線のタイルだったが、画像が無いときに列の上を占めて
 * プロンプトと設定が下へ押されるので、小さなボタンにした(ADR-0009 1章・2026-12-22 追記)。
 * 追加だけは文字を添え、ほかはツールチップで説明する。
 */
import { fmt, useI18n } from '../../i18n'
import { ArrangeIcon } from '../composite/compositeIcons'
import { RegionsIcon } from '../regions/regionIcons'
import { AddIcon, PencilIcon } from './inputIcons'
import type { InputImagesProps } from './InputChipsRow'
import { regionToolTarget } from './regionTool'
import styles from './InputImageTools.module.css'

export function InputImageTools({
  logic,
  maxInputImages,
  blankSketchSize,
  onOpenAddDialog,
  regions,
}: InputImagesProps) {
  const { t } = useI18n()
  const c = t.workspace.inputChips
  const { images } = logic
  const primary = images[0]
  const full = images.length >= maxInputImages
  const regionTarget = regionToolTarget({
    supported: regions.supported,
    blank: regions.blank === true,
    count: regions.count,
    imageCount: images.length,
    primaryUsable:
      primary !== undefined &&
      regions.primaryUsable !== false &&
      logic.detailsByAssetId.get(primary.assetId)?.content_withheld !== true &&
      !logic.notFoundAssetIds.has(primary.assetId) &&
      !logic.deletedAssetIds.has(primary.assetId) &&
      !logic.blockedAssetIds.has(primary.assetId),
    modelTakesPrimary: regions.primaryUsable !== false,
  })
  const regionLabel = regions.count > 0 ? t.regions.form.chipTitle : t.regions.button

  return (
    <>
      <button
        type="button"
        className={`${styles.tool} ${styles.withLabel}`}
        disabled={logic.isUploading || full}
        aria-label={c.addAria}
        title={fmt(c.addTitle, { max: maxInputImages })}
        onClick={onOpenAddDialog}
      >
        <AddIcon />
        {logic.isUploading ? c.uploading : t.workspace.inputTiles.addImage}
      </button>
      <button
        type="button"
        className={styles.tool}
        disabled={full}
        aria-label={c.sketch}
        title={`${c.sketch}: ${fmt(c.sketchTitle, { width: blankSketchSize.width, height: blankSketchSize.height })}`}
        onClick={() => logic.openSketchEditor({ mode: 'blank' })}
      >
        <PencilIcon />
      </button>
      {regionTarget !== null && (
        <button
          type="button"
          className={styles.tool}
          aria-label={regionLabel}
          title={
            regions.count > 0
              ? t.regions.form.chipTitle
              : `${t.regions.button}: ${regionTarget === 'blank' ? t.regions.blankButtonTitle : t.regions.buttonTitle}`
          }
          onClick={regions.onOpen}
        >
          <RegionsIcon />
        </button>
      )}
      <button
        type="button"
        className={styles.tool}
        aria-label={t.composite.button}
        title={`${t.composite.button}: ${t.composite.buttonTitle}`}
        onClick={() => logic.startComposite()}
      >
        <ArrangeIcon />
      </button>
    </>
  )
}
