import * as React from 'react'
import type { Translate } from '../shared/types.ts'
import type { ContextBadge } from './contextWindow.ts'
import { Glyph } from './Console.tsx'
import css from './model-picker.css'

interface Props {
  t: Translate
  name: string
  subtitle?: string
  capacity?: ContextBadge
  busy?: boolean
  open?: () => void
}

// The model tree owns selection. When it's already visible this is just a label.
export function ModelPicker({ t, name, subtitle, capacity, busy, open }: Props) {
  const label = t('切换当前模型', 'Switch current model')
  const identity = (
    <>
      <svg
        aria-hidden="true"
        width="30"
        height="30"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      >
        <path d="M12 2 3 7v10l9 5 9-5V7L12 2ZM3 7l9 5 9-5M12 12v10" />
      </svg>
      <span>
        <span className="mat-pickerHeading">
          <strong title={name}>{name}</strong>
          {capacity && (
            <small className="mat-capacity" title={capacity.hint}>
              {capacity.text}
            </small>
          )}
        </span>
        {subtitle && <small title={subtitle}>{subtitle}</small>}
      </span>
    </>
  )
  return (
    <div className="mat-picker">
      <style>{css}</style>
      {open ? (
        <button
          type="button"
          className="mat-modelIdentity"
          disabled={busy}
          title={label}
          aria-label={[label, name, subtitle, capacity?.hint].filter(Boolean).join(' · ')}
          aria-haspopup="dialog"
          onClick={open}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Enter' && (event.repeat || event.ctrlKey || event.metaKey)) {
              event.preventDefault()
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              if (!event.repeat) open()
            }
          }}
        >
          {identity}
          <Glyph name="caret" size={14} />
        </button>
      ) : (
        <div className="mat-modelIdentity">{identity}</div>
      )}
    </div>
  )
}
