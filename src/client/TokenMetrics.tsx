import * as React from 'react'
import type { Translate } from '../shared/types.ts'
import { menuPlacement } from './menu.ts'
import { createTokenHint } from './tokenHint.ts'
import { tokenUsage, type TokenSource } from './tokenUsage.ts'

type Field = ReturnType<typeof tokenUsage>['summary'][number]
type Props = { source: TokenSource | undefined; t: Translate }

function TokenValue({
  item,
  reported,
  labelled,
  t,
}: {
  item: Field
  reported: Field[]
  labelled: boolean
  t: Translate
}) {
  const id = React.useId()
  const anchor = React.useRef<HTMLSpanElement>(null)
  const popup = React.useRef<HTMLSpanElement>(null)
  const hint = React.useRef<ReturnType<typeof createTokenHint> | null>(null)
  const [open, setOpen] = React.useState(false)
  const available = reported.length > 0
  const contentKey = reported
    .map(({ key, label, value, partial }) => [key, label, value, partial].join('|'))
    .join('\n')

  React.useLayoutEffect(() => {
    const state = createTokenHint(setOpen, (run, delay) => {
      const timer = window.setTimeout(run, delay)
      return () => window.clearTimeout(timer)
    })
    hint.current = state
    return () => {
      hint.current = null
      state.dispose()
    }
  }, [])

  React.useLayoutEffect(() => {
    const target = anchor.current
    const tip = popup.current
    if (!open || !available || !target || !tip) return
    const doc = target.ownerDocument
    const win = doc.defaultView!
    if (!tip.matches(':popover-open')) tip.showPopover()
    const position = () => {
      if (!tip.matches(':popover-open')) return
      tip.style.width = ''
      tip.style.maxHeight = ''
      const rect = target.getBoundingClientRect()
      const viewport = { width: doc.documentElement.clientWidth, height: doc.documentElement.clientHeight }
      const size = tip.getBoundingClientRect()
      let place = menuPlacement(rect, viewport, size)
      if (place && place.width !== size.width) {
        tip.style.width = `${place.width}px`
        place = menuPlacement(rect, viewport, tip.getBoundingClientRect())
      }
      if (!place) return hint.current?.dismiss()
      Object.assign(tip.style, {
        left: `${place.left}px`,
        top: `${place.top}px`,
        width: `${place.width}px`,
        maxHeight: `${place.maxHeight}px`,
      })
      tip.setAttribute('data-positioned', '')
    }
    position()
    const scroll = (event: Event) => {
      const source = event.target
      if (source instanceof Node && source.contains(target)) hint.current?.dismiss()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) hint.current?.dismiss()
    }
    const resize = new ResizeObserver(position)
    resize.observe(target)
    win.addEventListener('resize', position)
    doc.addEventListener('scroll', scroll, true)
    doc.addEventListener('keydown', escape)
    return () => {
      resize.disconnect()
      win.removeEventListener('resize', position)
      doc.removeEventListener('scroll', scroll, true)
      doc.removeEventListener('keydown', escape)
      tip.hidePopover()
      tip.removeAttribute('data-positioned')
    }
  }, [open, available, contentKey])

  const enter = (event: React.PointerEvent) => {
    if (available && event.pointerType !== 'touch') hint.current?.enter()
  }
  const leave = (event: React.PointerEvent) => {
    if (event.relatedTarget instanceof Node && anchor.current?.contains(event.relatedTarget)) return
    hint.current?.leave()
  }
  return (
    <span
      ref={anchor}
      className="mat-r-tokenMetric"
      onPointerEnter={enter}
      onPointerLeave={leave}
      onClick={(event) => event.stopPropagation()}
    >
      <span
        className="mat-r-tokenSummary"
        tabIndex={available ? 0 : undefined}
        role="group"
        aria-label={`${t('Token 用量', 'Token usage')} · ${item.label} ${item.value ?? '—'}`}
        aria-describedby={available ? id : undefined}
        onFocus={() => {
          if (available) hint.current?.focus()
        }}
        onBlur={() => hint.current?.blur()}
        onClick={(event) => {
          event.stopPropagation()
          if (available) event.currentTarget.focus({ preventScroll: true })
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && open) {
            event.preventDefault()
            event.stopPropagation()
            hint.current?.dismiss()
          }
        }}
      >
        {labelled && `${item.label} `}
        <b>{item.value ?? '—'}</b>
        {item.partial && <small className="mat-r-tokenPartial">{item.partial}</small>}
      </span>
      <span
        ref={popup}
        id={id}
        className="mat-r-tokenPopup"
        popover="manual"
        role="tooltip"
        onPointerEnter={enter}
        onPointerLeave={leave}
      >
        <strong>{t('Token 用量', 'Token usage')}</strong>
        <dl>
          {reported.map(({ key, label, value, partial }) => (
            <React.Fragment key={key}>
              <dt
                className={['cached', 'cacheWrite', 'reasoning'].includes(key) ? 'mat-r-tokenSub' : undefined}
              >
                {label}
              </dt>
              <dd>
                {value}
                {partial && <small>{partial}</small>}
              </dd>
            </React.Fragment>
          ))}
        </dl>
      </span>
    </span>
  )
}

export function TokenMetrics({ source, t }: Props) {
  const { summary, reported } = tokenUsage(source, t)
  return (
    <>
      {summary.map((item) => (
        <TokenValue key={item.key} item={item} reported={reported} labelled t={t} />
      ))}
    </>
  )
}

export function TokenCells({ source, t }: Props) {
  const { cells, reported } = tokenUsage(source, t)
  return (
    <>
      {cells.map((item) => (
        <td key={item.key} colSpan={item.colSpan} className="mat-r-tokenCell">
          <TokenValue item={item} reported={reported} labelled={item.key === 'total'} t={t} />
        </td>
      ))}
    </>
  )
}
