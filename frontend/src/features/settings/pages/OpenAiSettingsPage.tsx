/**
 * `/settings/openai` (admins; ADR-0012, ADR-0017, ADR-0031).
 * - Connection: the API key and the base URL. Cards show their state; changes are entered in a dialog and
 *   registered after connecting to OpenAI to check them (up to about 15 seconds). They are not part of the
 *   page's save. No part of the key is ever shown (ADR-0019 section 5). Input lives only in the dialog's
 *   state and is dropped when it closes. Values from the environment (`.env`) win over the ones set here
 *   and cannot be changed or deleted from the page.
 * - Applied on save: moderation (Generate only, so it affects only generation without input images;
 *   ADR-0009 section 1, 2026-09-24). Sends only `moderation` with `PATCH /api/settings/general`. "Reset to
 *   default" puts null in the draft. The field is not locked when the value comes from the environment
 *   (`MODERATION`), because a value saved here wins; only a note is shown.
 * - Applied on save: the model that writes SVGs (ADR-0062 section 2). Models keep being added, so the name
 *   is typed in rather than chosen. Saving it empty goes back to the built-in default, which is shown as the
 *   placeholder.
 * - Applied on save: the models to use (ADR-0017 section 4). Removes models the endpoint cannot use from the
 *   choices: whether to drop the ones missing from the endpoint's model list automatically, and the ones the
 *   admin turns off. Sent with `PATCH /api/settings/openai-models`, after which the choices (capabilities)
 *   are reloaded.
 * - Applied on save: the number of concurrent Runs and the requests and images per minute (ADR-0065), shared
 *   and per model (empty uses the shared value). `PATCH /api/settings/openai-run-limits`.
 * - Connection: where it goes (`locality`; ADR-0051 section 3, `ProviderLocalityCard`). It is a separate API,
 *   so it is sent from its dialog right away instead of being part of the page's save.
 */
import { useCallback, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ApiError,
  deleteOpenAiBaseUrl,
  deleteOpenAiKey,
  getGeneralSettings,
  getOpenAiBaseUrlStatus,
  getOpenAiKeyStatus,
  getOpenAiModelsSettings,
  getOpenAiRunLimits,
  setOpenAiBaseUrl,
  setOpenAiKey,
  updateGeneralSettings,
  updateOpenAiModelsSettings,
  updateOpenAiRunLimits,
  type ModerationSetting,
  type OpenAIBaseUrlStatus,
  type OpenAIKeyStatus,
} from '../../../api/client'
import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { Modal } from '../../../components/Modal'
import { fmt, useI18n } from '../../../i18n'
import { originChanges } from '../../../lib/urlOrigin'
import { apiKeyStatusView, canDeleteKey, isEnvLocked } from '../apiKeyStatus'
import { baseUrlStatusView, canClearBaseUrl, isBaseUrlEnvLocked } from '../baseUrlStatus'
import { canResetToDefault, isFromEnv } from '../generalSettings'
import { ProviderLocalityCard } from '../LocalityParts'
import {
  GENERAL_SETTINGS_QUERY_KEY,
  LLM_CONNECTIONS_QUERY_KEY,
  OPENAI_BASE_URL_STATUS_QUERY_KEY,
  OPENAI_KEY_STATUS_QUERY_KEY,
  OPENAI_MODELS_SETTINGS_QUERY_KEY,
  OPENAI_RUN_LIMITS_QUERY_KEY,
} from '../queryKeys'
import {
  MAX_CONCURRENT_MAX,
  PER_MINUTE_MAX,
  isValidMaxConcurrent,
  isValidPerMinute,
  isValidPerMinuteRow,
  runLimitsDraft,
  runLimitsPatch,
  type PerMinuteDraft,
  type RunLimitsDraft,
} from '../runLimits'
import { SettingsPageFrame } from '../SettingsPageFrame'
import { ConnectionCard, QueryStatus, SettingsRow, SettingsSection, SettingsSwitch } from '../SettingsParts'
import { useSettingsShell } from '../settingsShell'
import type { DraftErrors } from '../settingsDraft'
import { useSettingsDraft } from '../useSettingsDraft'
import styles from '../settings.module.css'
import limitStyles from './OpenAiSettingsPage.module.css'

type ModerationValue = ModerationSetting['value']

interface OpenAiDraft extends RunLimitsDraft {
  /** null は「既定値に戻す」(保存すると画面の設定を消す)。 */
  moderation: ModerationValue | null
  /** SVG を書くモデル。空文字は未設定(組み込みの既定を使う)。 */
  svgAuthorModel: string
  /** 選択肢から外すモデル(定義の順)。 */
  hiddenModels: string[]
  /** 接続先のモデル一覧に無いモデルを外すか。 */
  filterByConnection: boolean
}

export function OpenAiSettingsPage() {
  const { t } = useI18n()
  const o = t.settings.openai
  const g = t.settings.general
  const queryClient = useQueryClient()
  const generalQuery = useQuery({ queryKey: GENERAL_SETTINGS_QUERY_KEY, queryFn: getGeneralSettings })
  const moderation = generalQuery.data?.moderation
  const svgAuthorModel = generalQuery.data?.svg_author_model
  const modelsQuery = useQuery({ queryKey: OPENAI_MODELS_SETTINGS_QUERY_KEY, queryFn: getOpenAiModelsSettings })
  const models = modelsQuery.data
  const limitsQuery = useQuery({ queryKey: OPENAI_RUN_LIMITS_QUERY_KEY, queryFn: getOpenAiRunLimits })
  const limits = limitsQuery.data
  const savedLimits = limits && runLimitsDraft(limits)

  const saved = useMemo<OpenAiDraft | undefined>(
    () =>
      moderation && svgAuthorModel && models && limits
        ? {
            ...runLimitsDraft(limits),
            moderation: moderation.value,
            svgAuthorModel: svgAuthorModel.source === 'setting' ? svgAuthorModel.value : '',
            hiddenModels: models.models.filter((m) => m.hidden).map((m) => m.model),
            filterByConnection: models.filter_by_connection,
          }
        : undefined,
    [moderation, svgAuthorModel, models, limits],
  )
  const draft = useSettingsDraft<OpenAiDraft>({
    saved,
    validate: (values) => {
      const errors: DraftErrors<OpenAiDraft> = {}
      if (models && values.hiddenModels.length >= models.models.length) errors.hiddenModels = o.models.needOne
      if (!isValidMaxConcurrent(values.maxConcurrent)) {
        errors.maxConcurrent = fmt(o.limits.invalidMaxConcurrent, { max: MAX_CONCURRENT_MAX })
      }
      const invalidPerMinute = fmt(o.limits.invalidPerMinute, { max: PER_MINUTE_MAX })
      if (!isValidPerMinuteRow(values.common)) errors.common = invalidPerMinute
      if (!values.models.every(isValidPerMinuteRow)) errors.models = invalidPerMinute
      return errors
    },
    save: async (patch) => {
      const body: Parameters<typeof updateGeneralSettings>[0] = {}
      if (patch.moderation !== undefined) body.moderation = patch.moderation
      if (patch.svgAuthorModel !== undefined) body.svg_author_model = patch.svgAuthorModel.trim() || null
      if (Object.keys(body).length > 0) {
        const next = await updateGeneralSettings(body)
        queryClient.setQueryData(GENERAL_SETTINGS_QUERY_KEY, next)
      }
      if (patch.hiddenModels !== undefined || patch.filterByConnection !== undefined) {
        const next = await updateOpenAiModelsSettings({
          hidden_models: patch.hiddenModels,
          filter_by_connection: patch.filterByConnection,
        })
        queryClient.setQueryData(OPENAI_MODELS_SETTINGS_QUERY_KEY, next)
        // モデルの選択肢が変わる
        void queryClient.invalidateQueries({ queryKey: ['capabilities'] })
      }
      const limitsBody = runLimitsPatch(patch)
      if (limitsBody) queryClient.setQueryData(OPENAI_RUN_LIMITS_QUERY_KEY, await updateOpenAiRunLimits(limitsBody))
    },
  })

  const toggleModel = (model: string, use: boolean) => {
    if (!models || !draft.values) return
    const hidden = new Set(draft.values.hiddenModels)
    if (use) hidden.delete(model)
    else hidden.add(model)
    draft.set(
      'hiddenModels',
      models.models.map((m) => m.model).filter((m) => hidden.has(m)),
    )
  }

  const resetPending = draft.values?.moderation === null
  const shownModeration = draft.values ? (draft.values.moderation ?? moderation?.default) : undefined

  return (
    <SettingsPageFrame pageId="openai" title={t.settings.pages.openai} draft={draft}>
      <SettingsSection heading={o.connectionHeading}>
        <OpenAiKeyCard />
        <OpenAiBaseUrlCard />
        <ProviderLocalityCard provider="openai" />
      </SettingsSection>

      <SettingsSection heading={o.modelsHeading}>
        <QueryStatus
          isLoading={modelsQuery.isLoading}
          isError={modelsQuery.isError}
          loadingText={o.models.loading}
          errorText={o.models.loadFailed}
          retryText={o.models.retry}
          onRetry={() => void modelsQuery.refetch()}
        />
        {models && draft.values && (
          <>
            <SettingsRow label={o.models.label} description={o.models.help} changed={draft.isChanged('hiddenModels')}>
              <div className={styles.checkboxList} role="group" aria-label={o.models.label}>
                {models.models.map((m) => (
                  <label key={m.model} className={styles.checkboxRow}>
                    <input
                      type="checkbox"
                      checked={!draft.values?.hiddenModels.includes(m.model)}
                      disabled={draft.saving}
                      onChange={(e) => toggleModel(m.model, e.target.checked)}
                    />
                    <span>{m.label}</span>
                    {m.listed === false && draft.values?.filterByConnection && (
                      <span className={styles.checkboxNote}>{o.models.notListed}</span>
                    )}
                  </label>
                ))}
              </div>
              {draft.errors.hiddenModels && <p className={styles.errorText}>{draft.errors.hiddenModels}</p>}
            </SettingsRow>
            <SettingsRow
              label={o.models.filterLabel}
              htmlFor="gakei-openai-filter-models"
              description={o.models.filterHelp}
              changed={draft.isChanged('filterByConnection')}
            >
              <SettingsSwitch
                id="gakei-openai-filter-models"
                checked={draft.values.filterByConnection}
                disabled={draft.saving}
                onChange={(checked) => draft.set('filterByConnection', checked)}
              />
            </SettingsRow>
          </>
        )}
      </SettingsSection>

      <SettingsSection heading={o.limits.heading}>
        <QueryStatus
          isLoading={limitsQuery.isLoading}
          isError={limitsQuery.isError}
          loadingText={g.loading}
          errorText={g.loadFailed}
          retryText={g.retry}
          onRetry={() => void limitsQuery.refetch()}
        />
        {limits && draft.values && (
          <>
            <SettingsRow
              label={o.limits.maxConcurrentLabel}
              htmlFor="gakei-openai-max-concurrent"
              changed={draft.isChanged('maxConcurrent')}
            >
              <input
                id="gakei-openai-max-concurrent"
                type="number"
                className={`${styles.input} ${styles.numberInput}`}
                min={1}
                max={MAX_CONCURRENT_MAX}
                step={1}
                inputMode="numeric"
                value={draft.values.maxConcurrent}
                aria-invalid={draft.errors.maxConcurrent ? true : undefined}
                disabled={draft.saving}
                onChange={(e) => draft.set('maxConcurrent', e.target.value)}
              />
              {draft.errors.maxConcurrent && <p className={styles.errorText}>{draft.errors.maxConcurrent}</p>}
            </SettingsRow>
            <SettingsRow
              label={o.limits.perMinuteLabel}
              description={
                <>
                  {o.limits.perMinuteHelp}{' '}
                  <a href="https://platform.openai.com/settings/organization/limits" target="_blank" rel="noreferrer">
                    {o.limits.openAiLimitsLink}
                  </a>
                </>
              }
            >
              <table className={limitStyles.table}>
                <thead>
                  <tr>
                    <td />
                    <th scope="col">{o.limits.requests}</th>
                    <th scope="col">{o.limits.images}</th>
                  </tr>
                </thead>
                <tbody>
                  <PerMinuteRow
                    label={o.limits.common}
                    placeholder={o.limits.unlimited}
                    value={draft.values.common}
                    saved={savedLimits?.common}
                    disabled={draft.saving}
                    onChange={(next) => draft.set('common', next)}
                  />
                  {draft.values.models.map((row, index) => (
                    <PerMinuteRow
                      key={row.model}
                      label={limits.models[index]?.label ?? row.model}
                      placeholder={o.limits.useCommon}
                      value={row}
                      saved={savedLimits?.models[index]}
                      disabled={draft.saving}
                      onChange={(next) =>
                        draft.set(
                          'models',
                          draft.values!.models.map((m) => (m.model === row.model ? { ...next, model: m.model } : m)),
                        )
                      }
                    />
                  ))}
                </tbody>
              </table>
              {(draft.errors.common ?? draft.errors.models) && (
                <p className={styles.errorText}>{draft.errors.common ?? draft.errors.models}</p>
              )}
            </SettingsRow>
          </>
        )}
      </SettingsSection>

      <SettingsSection heading={o.generationHeading}>
        <QueryStatus
          isLoading={generalQuery.isLoading}
          isError={generalQuery.isError}
          loadingText={g.loading}
          errorText={g.loadFailed}
          retryText={g.retry}
          onRetry={() => void generalQuery.refetch()}
        />
        {moderation && draft.values && (
          <SettingsRow
            label={g.moderation.label}
            htmlFor="gakei-moderation"
            description={g.moderation.help}
            changed={draft.isChanged('moderation')}
          >
            <select
              id="gakei-moderation"
              className={styles.select}
              value={shownModeration}
              disabled={draft.saving}
              onChange={(e) => draft.set('moderation', e.target.value as ModerationValue)}
            >
              <option value="low">{g.moderation.optionLow}</option>
              <option value="auto">{g.moderation.optionAuto}</option>
            </select>
            {resetPending && <p className={styles.noteText}>{fmt(g.resetPending, { default: moderation.default })}</p>}
            {!resetPending && isFromEnv(moderation) && <p className={styles.helpText}>{g.envNote}</p>}
            {!resetPending && canResetToDefault(moderation) && (
              <button
                type="button"
                className={styles.textButton}
                disabled={draft.saving}
                onClick={() => draft.set('moderation', null)}
              >
                {fmt(g.moderation.resetToDefault, { default: moderation.default })}
              </button>
            )}
          </SettingsRow>
        )}
        {svgAuthorModel && draft.values && (
          <SettingsRow
            label={o.svgAuthorModel.label}
            htmlFor="gakei-svg-author-model"
            description={o.svgAuthorModel.help}
            changed={draft.isChanged('svgAuthorModel')}
          >
            <input
              id="gakei-svg-author-model"
              className={styles.input}
              value={draft.values.svgAuthorModel}
              placeholder={svgAuthorModel.default}
              spellCheck={false}
              autoComplete="off"
              maxLength={100}
              disabled={draft.saving}
              onChange={(e) => draft.set('svgAuthorModel', e.target.value)}
            />
          </SettingsRow>
        )}
      </SettingsSection>
    </SettingsPageFrame>
  )
}

interface PerMinuteRowProps {
  label: string
  placeholder: string
  value: PerMinuteDraft
  /** The saved values, to mark the changed inputs. */
  saved: PerMinuteDraft | undefined
  disabled: boolean
  onChange: (next: PerMinuteDraft) => void
}

/** One row of the per-minute limits (shared, or a model). */
function PerMinuteRow({ label, placeholder, value, saved, disabled, onChange }: PerMinuteRowProps) {
  const { t } = useI18n()
  const l = t.settings.openai.limits
  return (
    <tr>
      <th scope="row">{label}</th>
      {(['requests', 'images'] as const).map((unit) => (
        <td key={unit}>
          <input
            type="number"
            className={styles.input}
            data-changed={saved && saved[unit] !== value[unit] ? 'true' : undefined}
            min={1}
            max={PER_MINUTE_MAX}
            step={1}
            inputMode="numeric"
            aria-label={`${label} ${l[unit]}`}
            placeholder={placeholder}
            value={value[unit]}
            aria-invalid={isValidPerMinute(value[unit]) ? undefined : true}
            disabled={disabled}
            onChange={(e) => onChange({ requests: value.requests, images: value.images, [unit]: e.target.value })}
          />
        </td>
      ))}
    </tr>
  )
}

function errorText(err: unknown, fallback: string): string | null {
  if (!err) return null
  return err instanceof ApiError ? err.message : fallback
}

/** API キーの接続のカード。キーは一部も出さず、設定済みかと出どころだけを見せる。 */
function OpenAiKeyCard() {
  const { t } = useI18n()
  const k = t.settings.apiKey
  const { toast } = useSettingsShell()
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: OPENAI_KEY_STATUS_QUERY_KEY, queryFn: getOpenAiKeyStatus })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)

  const deleteMutation = useMutation({
    mutationFn: deleteOpenAiKey,
    onSuccess: (data) => {
      queryClient.setQueryData(OPENAI_KEY_STATUS_QUERY_KEY, data)
      toast.show({ message: k.deletedToast })
    },
  })

  const status = query.data
  if (!status) {
    return (
      <QueryStatus
        isLoading={query.isLoading}
        isError={query.isError}
        loadingText={k.loading}
        errorText={k.loadFailed}
        retryText={k.retry}
        onRetry={() => void query.refetch()}
      />
    )
  }

  const view = apiKeyStatusView(status)
  const locked = isEnvLocked(status)
  const deleteError = errorText(deleteMutation.error, k.communicationFailed)

  return (
    <>
      <ConnectionCard
        title={k.heading}
        state={view.state === 'configured' ? 'ok' : 'warning'}
        status={view.title}
        details={view.detail ? [{ label: k.sourceLabel, value: view.detail }] : undefined}
        notes={
          <>
            {locked && <p className={styles.helpText}>{k.envLocked}</p>}
            {!status.required && <p className={styles.helpText}>{k.notRequired}</p>}
            {deleteError && <p className={styles.errorText}>{deleteError}</p>}
            <p className={styles.helpText}>
              {k.helpTextBefore}{' '}
              <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">
                {k.helpTextLink}
              </a>{' '}
              {k.helpTextAfter}
            </p>
          </>
        }
        actions={
          !locked && (
            <>
              <button type="button" className={styles.secondaryButton} onClick={() => setDialogOpen(true)}>
                {status.configured ? k.replace : k.register}
              </button>
              {canDeleteKey(status) && (
                <button
                  type="button"
                  className={styles.dangerButton}
                  disabled={deleteMutation.isPending}
                  onClick={() => setDeleteConfirmOpen(true)}
                >
                  {k.delete}
                </button>
              )}
            </>
          )
        }
      />

      {dialogOpen && <OpenAiKeyDialog status={status} onClose={() => setDialogOpen(false)} />}

      <ConfirmDialog
        open={deleteConfirmOpen}
        message={k.deleteConfirm.message}
        confirmLabel={k.deleteConfirm.confirmLabel}
        onConfirm={() => {
          setDeleteConfirmOpen(false)
          deleteMutation.mutate()
        }}
        onCancel={() => setDeleteConfirmOpen(false)}
      />
    </>
  )
}

function OpenAiKeyDialog({ status, onClose }: { status: OpenAIKeyStatus; onClose: () => void }) {
  const { t } = useI18n()
  const k = t.settings.apiKey
  const { toast } = useSettingsShell()
  const queryClient = useQueryClient()
  const [input, setInput] = useState('')

  const mutation = useMutation({
    mutationFn: setOpenAiKey,
    onSuccess: (data) => {
      queryClient.setQueryData(OPENAI_KEY_STATUS_QUERY_KEY, data)
      toast.show({ message: k.savedToast })
      onClose()
    },
  })
  const close = useCallback(() => {
    if (!mutation.isPending) onClose()
  }, [mutation.isPending, onClose])

  const value = input.trim()
  const error = errorText(mutation.error, k.communicationFailed)

  return (
    <Modal open title={status.configured ? k.replaceDialogTitle : k.registerDialogTitle} onClose={close}>
      <form
        className={styles.dialogForm}
        onSubmit={(e) => {
          e.preventDefault()
          if (value) mutation.mutate(value)
        }}
      >
        <label htmlFor="gakei-openai-key-input" className={styles.rowLabel}>
          {k.inputLabel}
        </label>
        <input
          id="gakei-openai-key-input"
          type="password"
          className={styles.input}
          value={input}
          onChange={(e) => {
            setInput(e.target.value)
            mutation.reset()
          }}
          placeholder={k.inputPlaceholder}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          disabled={mutation.isPending}
        />
        <p className={styles.helpText}>{k.verifyHelp}</p>
        {error && <p className={styles.errorText}>{error}</p>}
        <div className={styles.dialogActions}>
          <button type="button" className={styles.secondaryButton} onClick={close} disabled={mutation.isPending}>
            {t.common.cancel}
          </button>
          <button type="submit" className={styles.primaryButton} disabled={value === '' || mutation.isPending}>
            {mutation.isPending ? k.verifying : k.verifyAndRegister}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** 接続先(Base URL)の接続のカード。値は秘密ではないので全文を見せる。 */
function OpenAiBaseUrlCard() {
  const { t } = useI18n()
  const b = t.settings.apiKey.baseUrl
  const { toast } = useSettingsShell()
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: OPENAI_BASE_URL_STATUS_QUERY_KEY, queryFn: getOpenAiBaseUrlStatus })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)

  const clearMutation = useMutation({
    mutationFn: deleteOpenAiBaseUrl,
    onSuccess: (data) => {
      queryClient.setQueryData(OPENAI_BASE_URL_STATUS_QUERY_KEY, data)
      void queryClient.invalidateQueries({ queryKey: LLM_CONNECTIONS_QUERY_KEY })
      toast.show({ message: b.clearedToast })
    },
  })

  const status = query.data
  if (!status) {
    return (
      <QueryStatus
        isLoading={query.isLoading}
        isError={query.isError}
        loadingText={b.loading}
        errorText={b.loadFailed}
        retryText={b.retry}
        onRetry={() => void query.refetch()}
      />
    )
  }

  const view = baseUrlStatusView(status)
  const locked = isBaseUrlEnvLocked(status)
  const clearError = errorText(clearMutation.error, b.communicationFailed)

  return (
    <>
      <ConnectionCard
        title={b.heading}
        state="ok"
        status={status.value ? b.customStatus : b.status.default}
        details={[
          { label: b.urlLabel, value: status.value ?? b.defaultUrl, mono: true },
          ...(view.detail ? [{ label: b.sourceLabel, value: view.detail }] : []),
        ]}
        notes={
          <>
            {locked && <p className={styles.helpText}>{b.envLocked}</p>}
            {clearError && <p className={styles.errorText}>{clearError}</p>}
            <p className={styles.helpText}>{b.helpText}</p>
          </>
        }
        actions={
          !locked && (
            <>
              <button type="button" className={styles.secondaryButton} onClick={() => setDialogOpen(true)}>
                {b.change}
              </button>
              {canClearBaseUrl(status) && (
                <button
                  type="button"
                  className={styles.dangerButton}
                  disabled={clearMutation.isPending}
                  onClick={() => setClearConfirmOpen(true)}
                >
                  {b.clear}
                </button>
              )}
            </>
          )
        }
      />

      {dialogOpen && <OpenAiBaseUrlDialog status={status} onClose={() => setDialogOpen(false)} />}

      <ConfirmDialog
        open={clearConfirmOpen}
        message={b.clearConfirm.message}
        confirmLabel={b.clearConfirm.confirmLabel}
        onConfirm={() => {
          setClearConfirmOpen(false)
          clearMutation.mutate()
        }}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </>
  )
}

/** Base URL が未設定のときにキーを送っている先(OpenAI 本体。サーバーの `OPENAI_DEFAULT_BASE_URL`)。 */
const OPENAI_DEFAULT_BASE_URL = 'https://api.openai.com/v1'

/**
 * 接続先(Base URL)を変えるダイアログ。保存済みのキーは、保存したときと同じオリジンにだけ送る。
 * オリジンが変わるときは、画面で保存したキーなら入れ直しを必須にし(そのキーで確かめて一緒に登録する)、
 * 環境変数のキーなら画面からは登録できないことを示す。
 */
function OpenAiBaseUrlDialog({ status, onClose }: { status: OpenAIBaseUrlStatus; onClose: () => void }) {
  const { t } = useI18n()
  const b = t.settings.apiKey.baseUrl
  const { toast } = useSettingsShell()
  const queryClient = useQueryClient()
  const [input, setInput] = useState(status.value ?? '')
  const [keyInput, setKeyInput] = useState('')
  const keyQuery = useQuery({ queryKey: OPENAI_KEY_STATUS_QUERY_KEY, queryFn: getOpenAiKeyStatus })

  const mutation = useMutation({
    mutationFn: (vars: { url: string; apiKey?: string }) => setOpenAiBaseUrl(vars.url, vars.apiKey),
    onSuccess: (data) => {
      queryClient.setQueryData(OPENAI_BASE_URL_STATUS_QUERY_KEY, data)
      void queryClient.invalidateQueries({ queryKey: OPENAI_KEY_STATUS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: LLM_CONNECTIONS_QUERY_KEY })
      toast.show({ message: b.savedToast })
      onClose()
    },
  })
  const close = useCallback(() => {
    if (!mutation.isPending) onClose()
  }, [mutation.isPending, onClose])

  const value = input.trim()
  const key = keyInput.trim()
  const error = errorText(mutation.error, b.communicationFailed)
  const keyStatus = keyQuery.data
  const originChanged = value !== '' && originChanges(status.value ?? OPENAI_DEFAULT_BASE_URL, value)
  const keyRequired = originChanged && keyStatus?.configured === true && keyStatus.source === 'file'
  const envKeyBlocked = originChanged && keyStatus?.configured === true && keyStatus.source === 'env'
  const canSubmit = value !== '' && !mutation.isPending && !envKeyBlocked && (!keyRequired || key !== '')

  return (
    <Modal open title={b.dialogTitle} onClose={close}>
      <form
        className={styles.dialogForm}
        onSubmit={(e) => {
          e.preventDefault()
          if (canSubmit) mutation.mutate({ url: value, apiKey: keyRequired ? key : undefined })
        }}
      >
        <label htmlFor="gakei-openai-base-url-input" className={styles.rowLabel}>
          {b.urlLabel}
        </label>
        <input
          id="gakei-openai-base-url-input"
          type="text"
          className={styles.input}
          value={input}
          onChange={(e) => {
            setInput(e.target.value)
            mutation.reset()
          }}
          placeholder={b.inputPlaceholder}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          disabled={mutation.isPending}
        />
        <p className={styles.helpText}>{b.verifyHelp}</p>
        {envKeyBlocked && <p className={styles.errorText}>{b.envKeyOriginLocked}</p>}
        {keyRequired && (
          <>
            <label htmlFor="gakei-openai-base-url-key-input" className={styles.rowLabel}>
              {b.keyRequiredLabel}
            </label>
            <input
              id="gakei-openai-base-url-key-input"
              type="password"
              className={styles.input}
              value={keyInput}
              onChange={(e) => {
                setKeyInput(e.target.value)
                mutation.reset()
              }}
              placeholder={t.settings.apiKey.inputPlaceholder}
              autoComplete="off"
              spellCheck={false}
              required
              aria-invalid={key === '' ? true : undefined}
              aria-describedby="gakei-openai-base-url-key-help"
              disabled={mutation.isPending}
            />
            <p className={styles.warningText} id="gakei-openai-base-url-key-help">
              {b.keyRequiredHelp}
            </p>
          </>
        )}
        {error && <p className={styles.errorText}>{error}</p>}
        <div className={styles.dialogActions}>
          <button type="button" className={styles.secondaryButton} onClick={close} disabled={mutation.isPending}>
            {t.common.cancel}
          </button>
          <button type="submit" className={styles.primaryButton} disabled={!canSubmit}>
            {mutation.isPending ? b.verifying : b.verifyAndRegister}
          </button>
        </div>
      </form>
    </Modal>
  )
}
