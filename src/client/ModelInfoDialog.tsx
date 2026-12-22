import * as React from 'react'
import type { ModelInfo, Translate } from '../shared/types.ts'
import { Glyph } from './Console.tsx'
import { Info, Modal } from './ui.tsx'
import { parseWindowInput } from './contextWindow.ts'
import type { DetailResult } from './overlays.ts'

interface Props {
  t: Translate
  model: string
  lookup?: DetailResult
  saved?: ModelInfo
  persistent: boolean
  waiting: boolean
  error: string
  close: () => void
  refresh: () => void
  apply: (local?: number) => Promise<void>
  reload: () => Promise<boolean>
}

export function ModelInfoDialog({
  t,
  model,
  lookup,
  saved,
  persistent,
  waiting,
  error,
  close,
  refresh,
  apply,
  reload,
}: Props) {
  const info = lookup?.info ?? { id: model }
  const [input, edit] = React.useState<string>()
  const [busy, setBusy] = React.useState(false)
  const [done, setDone] = React.useState(false)
  const [failure, setFailure] = React.useState('')
  const [reloaded, setReloaded] = React.useState('')
  const editor = React.useId()
  const label = t('本地上下文窗口', 'Local context window')
  const follow = t('跟随服务端', 'Follow server')
  const value = input === undefined ? info.localContext : parseWindowInput(input)
  const changed = value !== info.localContext || (persistent && info.context !== saved?.context)
  function change(text: string | undefined) {
    edit(text)
    setDone(false)
    setFailure('')
    setReloaded('')
  }
  async function reloadLibrary() {
    setBusy(true)
    try {
      const attached = await reload()
      setFailure('')
      setReloaded(
        attached
          ? t(
              '已重新加载模型库。请核对当前模型和窗口值，再保存。',
              'Library reloaded. Check the model and window values before saving again.',
            )
          : t(
              '原记录或连接已变更，已保留为临时草稿。请重新选择模型。',
              'The record or connection changed. Your test is now a temporary draft. Select the model again.',
            ),
      )
    } catch (e) {
      setFailure((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function submit() {
    if (busy || waiting || !changed || value === null) return
    setBusy(true)
    setFailure('')
    setReloaded('')
    try {
      await apply(value)
      edit(undefined)
      setDone(true)
    } catch (e) {
      setFailure((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal t={t} title={t('模型信息', 'Model info')} close={close} busy={busy}>
      {error && (
        <div className="mat-error" role="alert">
          {t('模型资料查询失败：', 'Model metadata lookup failed: ')}
          {error}
        </div>
      )}
      {waiting && <progress />}
      <Info info={info} t={t} status={lookup?.status} cached={lookup?.cached}>
        <dt>{label}</dt>
        <dd className="mat-contextControl">
          {input === undefined ? (
            <button
              className="mat-contextEdit"
              disabled={busy}
              onClick={() => change(String(info.localContext ?? ''))}
              title={t('编辑本地上下文窗口', 'Edit local context window')}
            >
              {info.localContext?.toLocaleString('en-US') ?? follow}
              {info.localContext !== undefined && (
                <span className="mat-fieldSource">{t('手填', 'Manual')}</span>
              )}
              <Glyph name="edit" size={14} />
              <span>{t('编辑', 'Edit')}</span>
            </button>
          ) : (
            <>
              <input
                autoFocus
                id={editor}
                aria-label={label}
                inputMode="numeric"
                type="text"
                value={input}
                placeholder={follow}
                disabled={busy}
                aria-invalid={value === null}
                aria-describedby={`${editor}-hint`}
                onChange={(e) => change(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    void submit()
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    e.stopPropagation()
                    change(undefined)
                  }
                }}
              />
              <button disabled={busy} onClick={() => change(undefined)}>
                {t('取消', 'Cancel')}
              </button>
            </>
          )}
          {(info.localContext !== undefined || !!input) && input !== '' && (
            <button disabled={busy} className="mat-contextReset" onClick={() => change('')}>
              {t('恢复跟随服务端', 'Reset to server')}
            </button>
          )}
        </dd>
      </Info>
      <small
        id={`${editor}-hint`}
        className={value === null ? 'mat-warn' : undefined}
        role={value === null ? 'alert' : undefined}
      >
        {value === null
          ? t(
              '请输入正整数，例如 262144；留空跟随服务端。',
              'Enter a positive integer such as 262144, or leave blank to follow the server.',
            )
          : t(
              '本地值仅供显示，不改变服务端限制或请求参数。',
              'For display only. This does not change server limits or request parameters.',
            )}
        {!persistent &&
          t(
            ' 仅应用于当前草稿，需保存模型才能长期保留。',
            ' Applies only to this draft. Save the model to keep it.',
          )}
      </small>
      {failure && (
        <div className="mat-error" role="alert">
          {t('未能保存窗口设置：', 'Could not save window settings: ')}
          {failure}{' '}
          {persistent && (
            <button disabled={busy || waiting} onClick={() => void reloadLibrary()}>
              {t('重新加载模型库', 'Reload library')}
            </button>
          )}
        </div>
      )}
      {reloaded && <small role="status">{reloaded}</small>}
      <div className="mat-actions mat-infoFooter">
        {done && (
          <small role="status">
            {persistent
              ? t('窗口设置已保存', 'Window settings saved')
              : t('已应用到当前草稿', 'Applied to this draft')}
          </small>
        )}
        <button
          onClick={() => {
            setDone(false)
            refresh()
          }}
          disabled={waiting || busy}
        >
          <Glyph name="refresh" size={15} />
          {waiting ? t('刷新中…', 'Refreshing…') : t('刷新信息', 'Refresh')}
        </button>
        <button
          className="primary"
          disabled={waiting || busy || !changed || value === null}
          onClick={() => void submit()}
        >
          {busy
            ? t('保存中…', 'Saving…')
            : persistent
              ? t('保存设置', 'Save settings')
              : t('应用到草稿', 'Apply to draft')}
        </button>
      </div>
    </Modal>
  )
}
