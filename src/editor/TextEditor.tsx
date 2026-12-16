import * as React from 'react'
import type { EditorProps, JsonProps, Mode, Translate } from '../shared/types.ts'
import { foldImages, formatJson, parseJson, tokens } from './json.ts'

export function useValidation(key: string, message: string, invalid: EditorProps['invalid']) {
  const report = React.useRef(invalid)
  report.current = invalid
  React.useLayoutEffect(() => {
    report.current(key, message)
  }, [key, message])
  React.useLayoutEffect(() => () => report.current(key, ''), [key])
}

function Highlight({ text }: { text: string }) {
  return React.useMemo(
    () =>
      tokens(text).map(({ kind, text }, i) =>
        kind === 'plain' ? (
          text
        ) : (
          <span key={i} className={`mat-token-${kind}`}>
            {text}
          </span>
        ),
      ),
    [text],
  )
}

function syntaxError(text: string, t: Translate) {
  const pos = parseJson(text).error
  return pos
    ? t(
        `JSON 语法错误，第 ${pos.line} 行第 ${pos.column} 列`,
        `Invalid JSON at line ${pos.line}, column ${pos.column}`,
      )
    : ''
}

function Copy({ text, t }: { text: string; t: Translate }) {
  const [status, set] = React.useState('')
  const timer = React.useRef(0)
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
    <button type="button" onClick={copy} disabled={!text} aria-live="polite">
      {status || t('复制', 'Copy')}
    </button>
  )
}

function FormatButtons({
  t,
  disabled,
  set,
}: {
  t: Translate
  disabled: boolean
  set: (choice: 'pretty' | 'compact') => void
}) {
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => set('pretty')}>
        {t('格式化', 'Format')}
      </button>
      <button type="button" disabled={disabled} onClick={() => set('compact')}>
        {t('压缩', 'Minify')}
      </button>
    </>
  )
}

export function JsonView({ text, t }: JsonProps) {
  const [mode, set] = React.useState<'source' | 'pretty' | 'compact'>('source')
  const error = useSyntax(text, t, !!text)
  const shown = React.useMemo(
    () => (mode === 'source' || error ? text : formatJson(text, mode)),
    [text, mode, error],
  )
  return (
    <div className="mat-editor">
      <div className="mat-editor-bar">
        <button type="button" disabled={mode === 'source'} onClick={() => set('source')}>
          {t('原文', 'Source')}
        </button>
        <FormatButtons t={t} disabled={!text || !!error} set={set} />
        <Copy text={shown} t={t} />
      </div>
      {error && <small className="mat-editor-error">{error}</small>}
      <pre className="mat-json-text">
        <Highlight text={shown} />
      </pre>
    </div>
  )
}

export function EditorDialog({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: React.ReactNode
}) {
  const dialog = React.useRef<HTMLDialogElement>(null)
  React.useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector('textarea')?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      className="mat-editor-modal"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      {children}
    </dialog>
  )
}

interface TextProps {
  label: string
  text: string
  t: Translate
  change: (text: string) => void
  mode?: Mode
  setMode?: (value: Mode) => void
  placeholder?: string
  rows?: number
  fold?: boolean
  error?: string
  actions?: React.ReactNode
}

function Surface({
  label,
  text,
  t,
  change,
  mode,
  setMode,
  placeholder,
  rows,
  fold,
  error,
  actions,
  full,
  toggle,
  trigger,
}: TextProps & { full: boolean; toggle: () => void; trigger?: React.Ref<HTMLButtonElement> }) {
  const [expanded, setExpanded] = React.useState(false)
  const compact = React.useMemo(() => (fold ? foldImages(text) : text), [text, fold])
  const folded = !expanded && compact !== text
  const json = mode !== 'text'
  const overlay = React.useRef<HTMLPreElement>(null)
  const area = React.useRef<HTMLTextAreaElement>(null)
  const highlight = json && !!text && !folded && text.length <= 512 * 1024
  const id = React.useId()

  // Both layers use the native textarea's content width, including scrollbar changes.
  function align() {
    const pre = overlay.current,
      input = area.current
    if (!pre || !input) return
    pre.style.width = `${input.clientWidth}px`
    pre.style.height = `${input.clientHeight}px`
    pre.scrollTop = input.scrollTop
    pre.scrollLeft = input.scrollLeft
  }
  React.useLayoutEffect(align, [text, highlight, full])
  React.useLayoutEffect(() => {
    if (!highlight) return
    const observer = new ResizeObserver(align)
    observer.observe(area.current!)
    return () => observer.disconnect()
  }, [highlight])

  return (
    <div className="mat-editor">
      <div className="mat-editor-bar">
        <strong>{label}</strong>
        {setMode && (
          <div className="mat-editor-mode" role="group" aria-label={t('编辑模式', 'Input mode')}>
            <button type="button" aria-pressed={!json} onClick={() => setMode('text')}>
              {t('文本', 'Text')}
            </button>
            <button type="button" aria-pressed={json} onClick={() => setMode('json')}>
              JSON
            </button>
          </div>
        )}
        {actions}
        <span className="mat-editor-gap" />
        {json && (
          <FormatButtons t={t} disabled={!text || !!error} set={(choice) => change(formatJson(text, choice))} />
        )}
        <Copy t={t} text={text} />
        <button type="button" ref={trigger} onClick={toggle}>
          {full ? t('退出全屏', 'Close') : t('全屏', 'Full screen')}
        </button>
      </div>
      {compact !== text && (
        <div className="mat-editor-bar">
          <button type="button" onClick={() => setExpanded(!expanded)}>
            {folded ? t('展开图片并编辑', 'Expand images to edit') : t('折叠图片', 'Fold images')}
          </button>
          <small>{t('复制包括完整图片。', 'Copies include full images.')}</small>
        </div>
      )}
      {folded ? (
        <pre className="mat-json-text mat-folded" tabIndex={0}>
          <Highlight text={compact} />
        </pre>
      ) : (
        <div className={`mat-editor-input${json ? ' mat-code' : ''}`}>
          {highlight && (
            <pre className="mat-editor-syntax" ref={overlay} aria-hidden="true">
              <Highlight text={text} />
              {'\n'}
            </pre>
          )}
          <textarea
            aria-label={label}
            ref={area}
            value={text}
            rows={rows ?? 4}
            autoComplete="off"
            spellCheck={false}
            onScroll={align}
            aria-invalid={!!error}
            aria-describedby={error ? id : undefined}
            placeholder={placeholder}
            onChange={(e) => change(e.currentTarget.value)}
          />
        </div>
      )}
      {error && (
        <small className="mat-editor-error" id={id} role="status">
          {error}
        </small>
      )}
    </div>
  )
}

export function TextEditor(props: TextProps) {
  const [full, setFull] = React.useState(false)
  const trigger = React.useRef<HTMLButtonElement>(null)
  const wasFull = React.useRef(false)
  React.useLayoutEffect(() => {
    if (!full && wasFull.current) trigger.current?.focus()
    wasFull.current = full
  }, [full])
  if (!full) return <Surface {...props} full={false} trigger={trigger} toggle={() => setFull(true)} />
  const close = () => setFull(false)
  return (
    <EditorDialog title={props.label} close={close}>
      <Surface {...props} full toggle={close} />
    </EditorDialog>
  )
}

export function useSyntax(text: string, t: Translate, enabled = true) {
  return React.useMemo(() => (enabled ? syntaxError(text, t) : ''), [text, t, enabled])
}
