import * as React from 'react'
import type { Library, ModelInfo, Translate } from '../shared/types.ts'
import { displayName, filterOptions, moveCursor, pickerKey, pickerOptions } from './sources.ts'
import css from './model-picker.css'

interface Props {
  t: Translate
  lib: Library
  catalog: ModelInfo[]
  selected?: string
  model: string
  pick: (id: string) => void
}

export function ModelPicker({ t, lib, catalog, selected, model, pick }: Props) {
  const root = React.useRef<HTMLDivElement>(null)
  const trigger = React.useRef<HTMLButtonElement>(null)
  const search = React.useRef<HTMLInputElement>(null)
  const list = React.useRef<HTMLDivElement>(null)
  const active = React.useRef<HTMLDivElement>(null)
  const listId = React.useId()
  const [query, setQuery] = React.useState<string>()
  const [cursor, setCursor] = React.useState<string>()
  const open = query !== undefined
  const options = React.useMemo(() => pickerOptions(lib, catalog, t), [lib, catalog, t])
  const current = options.find((item) => item.id === selected)
  const rows = React.useMemo(() => filterOptions(options, query ?? ''), [options, query])
  const index = Math.max(
    0,
    rows.findIndex((item) => item.id === cursor),
  )
  const label = t('模型来源', 'Model source')
  const name =
    selected === undefined
      ? t('共享连接 · 新模型', 'New model on this connection')
      : (current?.name ?? displayName(model))
  const badge =
    current?.group === 'saved'
      ? selected === lib.defaultModel
        ? t('默认', 'Default')
        : t('已保存', 'Saved')
      : current?.group === 'dsh'
        ? 'DSH'
        : ''
  const groups = {
    temporary: '',
    saved: t('已保存模型', 'Saved models'),
    dsh: t('DSH 已配置模型', 'DSH models'),
  }

  function show() {
    setCursor(selected)
    setQuery('')
  }
  function close() {
    setQuery(undefined)
    trigger.current?.focus({ preventScroll: true })
  }
  function choose(id: string) {
    close()
    if (id !== selected) pick(id)
  }
  function keyDown(e: React.KeyboardEvent) {
    const action = pickerKey(e.nativeEvent, open)
    if (!action) return
    e.stopPropagation()
    e.preventDefault()
    if (action === 'open') show()
    if (action === 'close') close()
    if (action === 'select' && rows[index]) choose(rows[index].id)
    if (action === 'next' || action === 'previous') setCursor(moveCursor(rows, index, action))
  }

  React.useLayoutEffect(() => {
    if (!open) return
    const picker = root.current!
    const doc = picker.ownerDocument
    const panel = picker.closest('.mat')!
    function outside(e: Event) {
      if (!e.composedPath().includes(picker)) setQuery(undefined)
    }
    function position(event?: Event) {
      if (event?.target === list.current) return
      const bounds = panel.getBoundingClientRect()
      const anchor = picker.getBoundingClientRect()
      const above = anchor.top - Math.max(0, bounds.top)
      const below = Math.min(bounds.bottom, doc.documentElement.clientHeight) - anchor.bottom
      if (above + anchor.height <= 0 || below + anchor.height <= 0) {
        setQuery(undefined)
        return
      }
      const flip = below < 300 && above > below
      picker.toggleAttribute('data-above', flip)
      picker.style.setProperty('--picker-space', `${Math.max(115, (flip ? above : below) - 12)}px`)
    }
    position()
    search.current?.focus({ preventScroll: true })
    const resize = new ResizeObserver(() => position())
    resize.observe(panel)
    resize.observe(picker)
    doc.addEventListener('pointerdown', outside, true)
    doc.addEventListener('focusin', outside, true)
    doc.addEventListener('scroll', position, true)
    return () => {
      resize.disconnect()
      doc.removeEventListener('pointerdown', outside, true)
      doc.removeEventListener('focusin', outside, true)
      doc.removeEventListener('scroll', position, true)
    }
  }, [open])

  // Keep keyboard navigation local to the list, without scrolling the surrounding test panel.
  React.useLayoutEffect(() => {
    const option = active.current
    const box = list.current
    if (!option || !box) return
    if (option.offsetTop < box.scrollTop) box.scrollTop = option.offsetTop
    else if (option.offsetTop + option.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = option.offsetTop + option.offsetHeight - box.clientHeight
  }, [open, index, query, options])

  return (
    <div ref={root} className="mat-picker" onKeyDown={keyDown}>
      <style>{css}</style>
      <button
        type="button"
        className="mat-pickerButton"
        ref={trigger}
        aria-label={`${label} · ${[name, badge, current?.source].filter(Boolean).join(' · ')}`}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        onClick={open ? close : show}
      >
        <strong title={name}>{name}</strong>
        {badge && <small>{badge}</small>}
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none">
          <path
            d="m4 6 4 4 4-4"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open && (
        <div className="mat-pickerMenu">
          <input
            ref={search}
            role="combobox"
            aria-label={t('搜索模型或连接', 'Search models or connections')}
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls={listId}
            aria-activedescendant={rows.length ? `${listId}-${index}` : undefined}
            placeholder={t('搜索模型名、ID 或连接', 'Search model, ID or connection')}
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setCursor(e.target.value.trim() ? undefined : selected)
            }}
          />
          <div ref={list} className="mat-pickerList" role="listbox" id={listId} aria-label={label}>
            {rows.map((item, i) => (
              <React.Fragment key={item.id}>
                {groups[item.group] && rows[i - 1]?.group !== item.group && (
                  <div className="mat-pickerGroup" aria-hidden="true">
                    {groups[item.group]}
                  </div>
                )}
                <div
                  role="option"
                  id={`${listId}-${i}`}
                  ref={i === index ? active : undefined}
                  aria-selected={item.id === selected}
                  aria-label={[
                    groups[item.group],
                    item.name,
                    item.source,
                    item.model !== item.name && item.model,
                    item.id === lib.defaultModel && t('默认', 'Default'),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  data-active={i === index}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(item.id)}
                >
                  <div>
                    <strong>{item.name}</strong>
                    {(item.source || item.model) && (
                      <small>
                        {[item.source, item.model !== item.name && item.model].filter(Boolean).join(' · ')}
                      </small>
                    )}
                  </div>
                  {item.id === lib.defaultModel && <span className="mat-badge">{t('默认', 'Default')}</span>}
                  {item.id === selected && (
                    <span aria-hidden="true" className="mat-pickerCheck">
                      ✓
                    </span>
                  )}
                </div>
              </React.Fragment>
            ))}
          </div>
          {!rows.length && (
            <small role="status">{t('没有匹配的模型或连接', 'No matching models or connections')}</small>
          )}
        </div>
      )}
    </div>
  )
}
