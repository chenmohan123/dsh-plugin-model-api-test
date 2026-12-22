import * as React from 'react'
import type { ModelInfo, Translate, WireRequest } from '../shared/types.ts'
import { curl } from '../shared/jobs.ts'
import { JsonView } from '../editor/index.tsx'
import { Glyph } from './Console.tsx'
import { modelDetails, type DetailResult, type SourceBadge } from './overlays.ts'

export function Modal({
  title,
  children,
  close,
  t,
  busy = false,
}: {
  title: string
  children: React.ReactNode
  close: () => void
  t: Translate
  busy?: boolean
}) {
  const ref = React.useRef<HTMLDialogElement>(null)
  const heading = React.useId()
  React.useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="mat-dialog"
      aria-labelledby={heading}
      aria-busy={busy}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (!busy && e.target === ref.current) close()
      }}
    >
      <div className="mat-modalBody">
        <div className="mat-line mat-dialogHead">
          <h2 id={heading}>{title}</h2>
          <button className="mat-close" disabled={busy} aria-label={t('关闭', 'Close')} onClick={close}>
            <Glyph name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Copy({ text, t, name }: { text: string; t: Translate; name?: string }) {
  const [status, set] = React.useState('')
  const timer = React.useRef<number>(0)
  React.useEffect(() => () => clearTimeout(timer.current), [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      set(t('已复制', 'Copied'))
    } catch {
      set(t('复制失败', 'Copy failed'))
    }
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => set(''), 1600)
  }
  return (
    <button disabled={!text} onClick={copy}>
      {status || name || t('复制', 'Copy')}
    </button>
  )
}

export function RequestView({ request, t }: { request: WireRequest; t: Translate }) {
  const [expand, setExpand] = React.useState(false)
  const all = JSON.stringify(request, null, 2)
  const hasImages = all.includes('base64,') || all.includes('"base64"')
  const compact =
    hasImages && !expand
      ? JSON.stringify(
          request,
          (_k, v) =>
            typeof v === 'string' && (v.startsWith('data:image/') || (_k === 'data' && v.length > 200))
              ? `${v.slice(0, 24)}… [${v.length}]`
              : v,
          2,
        )
      : all
  return (
    <div className="mat-stack">
      <div className="mat-actions">
        <Copy text={all} t={t} name={t('复制请求', 'Copy request')} />
        <Copy text={curl(request)} t={t} name={t('复制 cURL', 'Copy cURL')} />
        {hasImages && (
          <button onClick={() => setExpand(!expand)}>
            {expand ? t('折叠图片', 'Collapse images') : t('展开图片', 'Expand images')}
          </button>
        )}
      </div>
      <small>
        {t(
          '密钥已隐藏。复制将包含提示词及所附图片。',
          'Keys masked. Copies include the prompt and attached images.',
        )}
      </small>
      <JsonView text={compact} t={t} />
    </div>
  )
}

function FieldSource({ badge }: { badge: SourceBadge }) {
  return (
    <span className="mat-fieldSource" title={badge.hint} aria-description={badge.hint}>
      {badge.label}
    </span>
  )
}

export function Info({
  info,
  t,
  status,
  cached,
  children,
}: {
  info: ModelInfo
  t: Translate
  status?: DetailResult['status']
  cached?: DetailResult['cached']
  children: React.ReactNode
}) {
  const { title, subtitle, titleBadge, known, headerRows, missing, notice, server } = modelDetails(
    info,
    t,
    status,
    cached,
  )
  const rows = known.map(([label, value, badge]) => (
    <React.Fragment key={label}>
      <dt>{label}</dt>
      <dd>
        <span>{value}</span>
        {badge && <FieldSource badge={badge} />}
      </dd>
    </React.Fragment>
  ))
  return (
    <div className="mat-modelInfo">
      <h3>
        <span>{title}</span>
        {titleBadge && <FieldSource badge={titleBadge} />}
      </h3>
      {subtitle && <code>{subtitle}</code>}
      {notice && <small role="status">{notice}</small>}
      <dl className="mat-data" aria-label={t('基本信息', 'Model details')}>
        {rows.slice(0, headerRows)}
        {server === undefined && (
          <>
            <dt>{t('服务端上下文窗口', 'Server context window')}</dt>
            <dd>
              <small>{status === 'loading' ? t('查询中…', 'Loading…') : t('未提供', 'Not provided')}</small>
            </dd>
          </>
        )}
        {children}
        {rows.slice(headerRows)}
      </dl>
      {missing.length > 0 && (
        <details>
          <summary>{t(`未提供的信息（${missing.length}）`, `Not provided (${missing.length})`)}</summary>
          <ul>
            {missing.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
