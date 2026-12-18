import * as React from 'react'
import type { ModelInfo, Translate, WireRequest } from '../shared/types.ts'
import { curl } from '../shared/jobs.ts'
import { JsonView } from '../editor/index.tsx'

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
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (!busy && e.target === ref.current) close()
      }}
    >
      <div className="mat-modalBody">
        <div className="mat-line">
          <h2 id={heading}>{title}</h2>
          <button className="mat-close" disabled={busy} aria-label={t('关闭', 'Close')} onClick={close}>
            ×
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

export function Info({ info, t }: { info: ModelInfo; t: Translate }) {
  const rows: [string, unknown][] = [
    [t('来源', 'Source'), info.source],
    [t('上下文窗口', 'Context window'), info.context],
    [t('最大输入', 'Max input'), info.maxInput],
    [t('最大输出', 'Max output'), info.maxOutput],
    [t('图片', 'Images'), info.vision],
    [t('思考', 'Reasoning'), info.thinking],
    [t('思考档位', 'Effort'), info.efforts?.join(' · ')],
    [t('工具调用', 'Tool calls'), info.tools],
    [t('结构化输出', 'Structured output'), info.structured],
    [t('价格', 'Pricing'), info.price],
  ]
  return (
    <div>
      <h3>{info.name || info.id}</h3>
      <code>{info.id}</code>
      <dl className="mat-data">
        {rows.map(([label, value]) => (
          <React.Fragment key={label}>
            <dt>{label}</dt>
            <dd>
              {value == null || value === ''
                ? t('未知', 'Unknown')
                : typeof value === 'boolean'
                  ? value
                    ? t('支持', 'Yes')
                    : t('不支持', 'No')
                  : String(value)}
            </dd>
          </React.Fragment>
        ))}
      </dl>
    </div>
  )
}
