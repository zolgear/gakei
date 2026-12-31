/**
 * `/settings/gemini` (admins; ADR-0064 section 4, ADR-0031).
 * - "Use": turns the provider on or off. Off by default. Sending data to Google and billing are
 *   decided here. The switch is sent immediately and applies without a restart (not part of the
 *   page's save).
 * - "API key": shows only whether a key is set and its source. No part of the value is shown (the
 *   server does not return it either). Setting or replacing it happens in a dialog, and the server
 *   checks the key with a free API before saving. While the environment variable (`GEMINI_API_KEY`)
 *   takes precedence, it cannot be changed or deleted.
 * - While a Gemini Run is queued or running (`locked`), neither can be changed.
 */
import { useCallback, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ApiError,
  deleteGeminiKey,
  getGeminiStatus,
  setGeminiEnabled,
  setGeminiKey,
  type GeminiStatus,
} from '../../../api/client'
import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { Modal } from '../../../components/Modal'
import { useI18n } from '../../../i18n'
import { GEMINI_STATUS_QUERY_KEY } from '../queryKeys'
import { SettingsPageFrame } from '../SettingsPageFrame'
import { ConnectionCard, QueryStatus, SettingsSection } from '../SettingsParts'
import { useSettingsShell } from '../settingsShell'
import styles from '../settings.module.css'

function errorMessageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback
}

export function GeminiSettingsPage() {
  const { t } = useI18n()
  const s = t.settings.gemini
  const g = t.settings.general
  const { toast } = useSettingsShell()
  const queryClient = useQueryClient()
  const statusQuery = useQuery({ queryKey: GEMINI_STATUS_QUERY_KEY, queryFn: getGeminiStatus })
  const [keyDialogOpen, setKeyDialogOpen] = useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const applyStatus = useCallback(
    (data: GeminiStatus) => {
      queryClient.setQueryData(GEMINI_STATUS_QUERY_KEY, data)
      void queryClient.invalidateQueries({ queryKey: ['capabilities'] })
    },
    [queryClient],
  )
  const onConflict = (err: unknown) => {
    if (err instanceof ApiError && err.status === 409) {
      void queryClient.invalidateQueries({ queryKey: GEMINI_STATUS_QUERY_KEY })
    }
  }

  const enabledMutation = useMutation({
    mutationFn: setGeminiEnabled,
    onSuccess: (data) => {
      applyStatus(data)
      setErrorMessage(null)
      toast.show({ message: data.enabled ? s.enabledToast : s.disabledToast })
    },
    onError: (err: unknown) => {
      setErrorMessage(errorMessageOf(err, s.saveFailed))
      onConflict(err)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: deleteGeminiKey,
    onSuccess: (data) => {
      applyStatus(data)
      setDeleteConfirmOpen(false)
      setErrorMessage(null)
      toast.show({ message: s.key.deleted })
    },
    onError: (err: unknown) => {
      setDeleteConfirmOpen(false)
      setErrorMessage(errorMessageOf(err, s.saveFailed))
      onConflict(err)
    },
  })

  const status = statusQuery.data
  const envKey = status?.key_source === 'env'
  const busy = enabledMutation.isPending || deleteMutation.isPending

  return (
    <SettingsPageFrame pageId="gemini" title={t.settings.pages.gemini} intro={s.intro}>
      <QueryStatus
        isLoading={statusQuery.isLoading}
        isError={statusQuery.isError}
        loadingText={g.loading}
        errorText={g.loadFailed}
        retryText={g.retry}
        onRetry={() => void statusQuery.refetch()}
      />
      {status && (
        <>
          <SettingsSection heading={s.useHeading}>
            <ConnectionCard
              title={s.useCardTitle}
              state={status.enabled && !status.available ? 'warning' : 'ok'}
              status={status.enabled ? (status.available ? s.enabledStatus : s.enabledNoKeyStatus) : s.disabledStatus}
              notes={
                <>
                  <p className={styles.warningText}>{s.externalNotice}</p>
                  {status.locked && <p className={styles.helpText}>{s.locked}</p>}
                  {errorMessage && <p className={styles.errorText}>{errorMessage}</p>}
                </>
              }
              actions={
                <button
                  type="button"
                  className={status.enabled ? styles.secondaryButton : styles.primaryButton}
                  disabled={status.locked || busy}
                  onClick={() => enabledMutation.mutate(!status.enabled)}
                >
                  {status.enabled ? s.disable : s.enable}
                </button>
              }
            />
          </SettingsSection>

          <SettingsSection heading={s.key.heading}>
            <ConnectionCard
              title={s.key.cardTitle}
              state={status.key_configured ? 'ok' : 'warning'}
              status={status.key_configured ? (envKey ? s.key.setFromEnv : s.key.setFromScreen) : s.key.unset}
              notes={<p className={styles.helpText}>{envKey ? s.key.envHelp : s.key.help}</p>}
              actions={
                <>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    disabled={envKey || status.locked || busy}
                    onClick={() => setKeyDialogOpen(true)}
                  >
                    {status.key_configured && !envKey ? s.key.replace : s.key.set}
                  </button>
                  {status.key_configured && !envKey && (
                    <button
                      type="button"
                      className={styles.dangerButton}
                      disabled={status.locked || busy}
                      onClick={() => setDeleteConfirmOpen(true)}
                    >
                      {s.key.delete}
                    </button>
                  )}
                </>
              }
            />
          </SettingsSection>

          {keyDialogOpen && (
            <KeyDialog
              locked={status.locked}
              onClose={() => setKeyDialogOpen(false)}
              onSaved={(data) => {
                applyStatus(data)
                setErrorMessage(null)
              }}
            />
          )}
          <ConfirmDialog
            open={deleteConfirmOpen}
            message={s.key.deleteConfirmMessage}
            warning={status.enabled ? s.key.deleteConfirmWarning : undefined}
            confirmLabel={s.key.delete}
            cancelLabel={s.cancel}
            onConfirm={() => deleteMutation.mutate()}
            onCancel={() => setDeleteConfirmOpen(false)}
          />
        </>
      )}
    </SettingsPageFrame>
  )
}

interface KeyDialogProps {
  locked: boolean
  onClose: () => void
  onSaved: (status: GeminiStatus) => void
}

function KeyDialog({ locked, onClose, onSaved }: KeyDialogProps) {
  const { t } = useI18n()
  const s = t.settings.gemini
  const { toast } = useSettingsShell()
  const queryClient = useQueryClient()
  const [apiKey, setApiKey] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const saveMutation = useMutation({
    mutationFn: setGeminiKey,
    onSuccess: (data) => {
      onSaved(data)
      toast.show({ message: s.key.saved })
      onClose()
    },
    onError: (err: unknown) => {
      setErrorMessage(errorMessageOf(err, s.saveFailed))
      if (err instanceof ApiError && err.status === 409) {
        void queryClient.invalidateQueries({ queryKey: GEMINI_STATUS_QUERY_KEY })
      }
    },
  })

  const pending = saveMutation.isPending
  const close = useCallback(() => {
    if (!pending) onClose()
  }, [pending, onClose])
  const trimmed = apiKey.trim()
  const canSave = !locked && !pending && trimmed !== ''

  return (
    <Modal open title={s.key.dialogTitle} onClose={close}>
      <form
        className={styles.dialogForm}
        onSubmit={(e) => {
          e.preventDefault()
          if (canSave) saveMutation.mutate(trimmed)
        }}
      >
        <p className={styles.helpText}>{s.key.dialogHelp}</p>
        <label className={styles.rowLabel} htmlFor="gakei-gemini-api-key">
          {s.key.inputLabel}
        </label>
        <input
          id="gakei-gemini-api-key"
          type="password"
          className={styles.input}
          autoComplete="off"
          spellCheck={false}
          value={apiKey}
          disabled={pending}
          onChange={(e) => {
            setApiKey(e.target.value)
            setErrorMessage(null)
          }}
        />
        {locked && <p className={styles.helpText}>{s.locked}</p>}
        {errorMessage && <p className={styles.errorText}>{errorMessage}</p>}
        <div className={styles.dialogActions}>
          <button type="button" className={styles.secondaryButton} onClick={close} disabled={pending}>
            {s.cancel}
          </button>
          <button type="submit" className={styles.primaryButton} disabled={!canSave}>
            {pending ? s.key.saving : s.key.submit}
          </button>
        </div>
      </form>
    </Modal>
  )
}
