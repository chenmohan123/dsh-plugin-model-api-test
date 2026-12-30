import * as React from 'react'
import type { Translate } from '../shared/types.ts'
import {
  filterGroups,
  treeEnterTarget,
  treeKey,
  type SourceGroup,
  type TreeItem,
  type TreeDrop,
} from './consoleState.ts'
import type { ContextBadge } from './contextWindow.ts'
import type { TestMode } from './state.ts'

const paths = {
  flask: 'M8 3h8M10 3v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3M7 14h4l2 2h5',
  library: 'M3 4h18v16H3zM10 4v16M6 8h1m-1 4h1',
  layers: 'M12 3 2 8l10 5 10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6',
  server: 'M3 4h18v6H3zM3 14h18v6H3zM6 7h1m-1 10h1',
  cloud: 'M7 18a5 5 0 0 1-.8-10A6 6 0 0 1 18 9a4.5 4.5 0 1 1 0 9Z',
  plus: 'M5 12h14M12 5v14',
  close: 'M6 6l12 12M6 18 18 6',
  check: 'm5 12 4 4L19 6',
  caret: 'm6 9 6 6 6-6',
  send: 'M3 4l18 8-18 8 3-8zM6 12h8',
  stop: 'M5 5h14v14H5z',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5m-4-13-2 16',
  settings:
    'M3 6h4m4 0h10M3 12h11m4 0h3M3 18h3m4 0h11M11 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0M18 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0M10 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  reset: 'M4 4v6h6M4 10a8.5 8.5 0 1 1 1 7',
  refresh: 'M20 4v6h-6M4 20v-6h6M4.3 9A8 8 0 0 1 18 6.6L20 10M4 14l2 3.4A8 8 0 0 0 19.7 15',
  more: 'M5 12h.5m6.25 0h.5m6.25 0h.5',
  info: 'M12 16v-5m0-3v-1M2 12a10 10 0 1 0 20 0 10 10 0 0 0-20 0',
  verify: 'M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5zM8.5 11.5l2.5 2.5 4.5-5',
  switch: 'M3 7h17m-4-4 4 4-4 4M21 17H4m4 4-4-4 4-4',
  duplicate: 'M8 8h13v13H8zM16 5V3H3v13h2',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  star: 'm12 3 3 6 6 1-4.5 4.5 1 6.5L12 18l-5.5 3 1-6.5L3 10l6-1z',
  back: 'M20 12H4m6-6-6 6 6 6',
  edit: 'm4 16-1 5 5-1L21 7l-4-4L4 16Zm10-10 4 4',
}
export function Glyph({ name, size = 16 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      className="mat-glyph"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  )
}

export interface ModelTreeProps {
  t: Translate
  groups: SourceGroup[]
  multiple: boolean
  selected?: string
  activeCapacity?: ContextBadge
  targets: string[]
  favorite?: string
  pick: (id: string) => void
  manual: () => void
  add: (id: string) => void
  reorder?: (active: TreeItem, target: TreeDrop) => void
  busy: boolean
  popup?: boolean
}

export function ModelTree({
  t,
  groups,
  multiple: multi,
  selected,
  activeCapacity,
  targets,
  favorite,
  pick,
  manual,
  add,
  reorder,
  busy,
  popup,
}: ModelTreeProps) {
  const [query, search] = React.useState('')
  const [collapsed, fold] = React.useState<string[]>([])
  const [dragging, setDragging] = React.useState<TreeItem>()
  const [over, setOver] = React.useState<TreeDrop>()
  const visible = React.useMemo(() => filterGroups(groups, query), [groups, query])
  const list = React.useRef<HTMLDivElement>(null)
  const box = React.useRef<HTMLInputElement>(null)
  const searchName = t('搜索模型名、ID 或连接', 'Search model, ID or connection')
  const selectedId = multi ? undefined : selected
  React.useEffect(() => {
    if (!popup) return
    // The native dialog is shown by the parent effect after its children mount.
    const frame = requestAnimationFrame(() => box.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [popup])
  React.useEffect(() => {
    if (!selectedId || query) return
    const frame = requestAnimationFrame(() => {
      const root = list.current,
        item = root?.querySelector<HTMLElement>('[aria-current="true"]')
      if (!root?.clientHeight || !item) return
      const b = root.getBoundingClientRect(),
        r = item.getBoundingClientRect()
      if (r.top < b.top) root.scrollTop -= b.top - r.top
      else if (r.bottom > b.bottom) root.scrollTop += r.bottom - b.bottom
    })
    return () => cancelAnimationFrame(frame)
  }, [selectedId, query, popup, groups])
  const move = (event: React.KeyboardEvent) => {
    const action = treeKey(event.nativeEvent, event.target === box.current, !!query)
    if (!action) return
    event.preventDefault()
    if (action === 'block') return
    if (action === 'clear') {
      event.stopPropagation()
      search('')
      box.current?.focus()
      return
    }
    const items = Array.from(
      list.current?.querySelectorAll<HTMLButtonElement>('.mat-modelRow:not(:disabled)') ?? [],
    )
    if (!items.length) return
    const position = items.indexOf(event.target as HTMLButtonElement)
    if (action === 'select') {
      const target = treeEnterTarget(multi, !!query.trim(), selectedId, items[0].dataset.modelId)
      items.find((item) => item.dataset.modelId === target)?.click()
      return
    }
    const index = action === 'next' ? position + 1 : position < 0 ? items.length - 1 : position - 1
    if (index < 0) box.current?.focus()
    else items[index % items.length].focus()
  }
  const drag = !!reorder && !busy && !query.trim()
  const zone = (event: React.DragEvent, id: string, kind: TreeItem['kind']): TreeDrop => {
    const rect = event.currentTarget.getBoundingClientRect()
    return { kind, id, after: event.clientY > rect.top + rect.height / 2 }
  }
  const endDrag = () => {
    setDragging(undefined)
    setOver(undefined)
  }
  const drop = (event: React.DragEvent, id: string, kind: TreeItem['kind']) => {
    // A group dropped over a row must bubble to the section and use its bounds.
    if (!drag || !reorder || dragging?.kind !== kind) return
    event.preventDefault()
    event.stopPropagation()
    endDrag()
    reorder(dragging, zone(event, id, kind))
  }
  return (
    <div className={`mat-tree${popup ? ' in-modal' : ''}`} onKeyDown={move}>
      {!popup && (
        <div className="mat-treeHeading">
          <h2>{t('模型库', 'Models')}</h2>
          {!multi && (
            <button className="mat-direct" onClick={manual} disabled={busy}>
              <Glyph name="plus" size={14} />
              {t('手填 API', 'Direct API')}
            </button>
          )}
        </div>
      )}
      <div className="mat-treeSearch">
        <Glyph name="search" size={15} />
        <input
          ref={box}
          type="search"
          autoComplete="off"
          aria-label={searchName}
          placeholder={searchName}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div ref={list} className="mat-treeItems">
        {visible.map((g) => {
          const open = !!query.trim() || !collapsed.includes(g.id)
          const canDragModel = drag && g.items.length > 1
          const sameGroup = dragging?.kind === 'models' && g.items.some((m) => m.id === dragging.id)
          const addLabel = t(`在 ${g.label} 添加模型`, `Add model on ${g.label}`)
          const groupDrop = over?.kind === 'groups' && over.id === g.id && dragging?.kind === 'groups'
          return (
            <section
              className={`mat-modelGroup${groupDrop ? ' mat-dropBefore' : ''}${dragging?.kind === 'groups' && dragging.id === g.id ? ' mat-dragging' : ''}`}
              data-drop={groupDrop ? (over!.after ? 'after' : 'before') : undefined}
              key={g.id}
              onDragOver={(e) => {
                if (!drag || dragging?.kind !== 'groups' || dragging.id === g.id) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                const next = zone(e, g.id, 'groups')
                if (next.id !== over?.id || next.after !== over?.after) setOver(next)
              }}
              onDragLeave={(e) => {
                if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
                  setOver((old) => (old?.kind === 'groups' && old.id === g.id ? undefined : old))
              }}
              onDrop={(e) => drop(e, g.id, 'groups')}
            >
              <div
                className="mat-groupTitle"
                draggable={drag && groups.length > 1}
                onDragStart={(e) => {
                  if (!drag || groups.length < 2) return
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', g.label)
                  setOver(undefined)
                  setDragging({ kind: 'groups', id: g.id })
                }}
                onDragEnd={endDrag}
              >
                <button
                  className="mat-disclosure"
                  aria-expanded={open}
                  title={
                    drag && groups.length > 1
                      ? `${g.label} · ${t('拖动调整分组顺序', 'Drag to reorder groups')}`
                      : g.label
                  }
                  onClick={() => {
                    if (query.trim()) return
                    fold((old) => (open ? [...old, g.id] : old.filter((key) => key !== g.id)))
                  }}
                >
                  <Glyph name={g.kind === 'connection' ? 'server' : 'cloud'} size={15} />
                  <span>{g.label}</span>
                  {!query.trim() && <Glyph name="caret" size={13} />}
                </button>
                {g.kind === 'connection' && !multi && (
                  <button
                    className="mat-iconBtn"
                    aria-label={addLabel}
                    title={addLabel}
                    onClick={() => add(g.id.slice('connection:'.length))}
                    disabled={busy}
                  >
                    <Glyph name="plus" size={14} />
                  </button>
                )}
              </div>
              {open &&
                g.items.map((m) => {
                  const on = multi
                    ? targets.includes(m.id) || (targets.includes('current') && m.id === selected)
                    : m.id === selected
                  const model = m.model && m.name !== m.model ? m.model : ''
                  const capacity = (m.id === selected ? activeCapacity : undefined) ?? m.capacity
                  const title = [
                    m.name,
                    model,
                    g.label,
                    capacity?.hint,
                    favorite === m.id ? t('默认', 'Default') : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')
                  const modelDrop = over?.kind === 'models' && over.id === m.id && dragging?.kind === 'models'
                  return (
                    <div
                      className={`mat-modelRowWrap${modelDrop ? ' mat-dropBefore' : ''}${dragging?.kind === 'models' && dragging.id === m.id ? ' mat-dragging' : ''}`}
                      data-drop={modelDrop ? (over!.after ? 'after' : 'before') : undefined}
                      key={m.id}
                    >
                      <button
                        className="mat-modelRow"
                        aria-label={title}
                        title={
                          canDragModel
                            ? `${title} · ${t('拖动调整组内顺序', 'Drag to reorder within group')}`
                            : title
                        }
                        data-model-id={m.id}
                        aria-current={!multi && on ? true : undefined}
                        aria-pressed={multi ? on : undefined}
                        disabled={busy}
                        draggable={canDragModel}
                        onDrop={(e) => drop(e, m.id, 'models')}
                        onDragStart={(e) => {
                          if (!canDragModel) return
                          e.dataTransfer.effectAllowed = 'move'
                          e.dataTransfer.setData('text/plain', m.name)
                          setOver(undefined)
                          setDragging({ kind: 'models', id: m.id })
                        }}
                        onDragOver={(e) => {
                          if (!canDragModel || !sameGroup || dragging.id === m.id) return
                          e.preventDefault()
                          e.dataTransfer.dropEffect = 'move'
                          const next = zone(e, m.id, 'models')
                          if (next.id !== over?.id || next.after !== over?.after) setOver(next)
                        }}
                        onDragLeave={(e) => {
                          if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
                            setOver((old) => (old?.kind === 'models' && old.id === m.id ? undefined : old))
                        }}
                        onDragEnd={endDrag}
                        onClick={() => pick(m.id)}
                      >
                        {multi ? (
                          <span className="mat-checkMark">{on && <Glyph name="check" size={13} />}</span>
                        ) : (
                          <Glyph name={on ? 'check' : 'layers'} size={15} />
                        )}
                        <span className="mat-modelRowText">
                          <span>{m.name}</span>
                          {model && <small>{model}</small>}
                        </span>
                        {capacity && (
                          <small className="mat-rowCapacity" title={capacity.hint}>
                            {capacity.text}
                          </small>
                        )}
                        {favorite === m.id && <Glyph name="star" size={13} />}
                      </button>
                    </div>
                  )
                })}
            </section>
          )
        })}
        {!visible.length && (
          <div className="mat-noModels" role="status">
            {query ? t('没有匹配的模型', 'No matches') : t('暂无模型', 'No models yet')}
          </div>
        )}
      </div>
      {popup && !multi && (
        <button onClick={manual} disabled={busy}>
          <Glyph name="plus" />
          {t('手填 API', 'Direct API')}
        </button>
      )}
    </div>
  )
}

export function ModeBar({
  t,
  mode,
  busy,
  select,
  manage,
  reset,
  toggle,
  hidden,
  narrow,
}: {
  t: Translate
  mode: TestMode
  busy: boolean
  select: (m: TestMode) => void
  manage: () => void
  reset: () => void
  toggle: () => void
  hidden: boolean
  narrow: boolean
}) {
  const title = t('模型库', 'Model library'),
    resetLabel = t('重置表单', 'Reset form')
  return (
    <header className="mat-head">
      <div className="mat-title">
        <button
          className="mat-iconBtn"
          onClick={toggle}
          aria-label={title}
          title={title}
          disabled={narrow && busy}
          aria-haspopup={narrow ? 'dialog' : undefined}
          aria-expanded={narrow ? undefined : !hidden}
          aria-controls={narrow ? undefined : 'mat-sidebar'}
        >
          <Glyph name="library" size={17} />
        </button>
        <h1>{t('模型测试', 'Model testing')}</h1>
      </div>
      <nav className="mat-modes" aria-label={t('测试模式', 'Test mode')}>
        {(
          [
            ['quick', t('快速测试', 'Quick test')],
            ['compare', t('多模型对比', 'Compare')],
            ['batch', t('批量测试', 'Batch')],
          ] as const
        ).map(([id, label]) => (
          <button key={id} disabled={busy} aria-pressed={mode === id} onClick={() => select(id)}>
            {label}
          </button>
        ))}
      </nav>
      <div className="mat-headTools">
        <button disabled={busy} onClick={manage}>
          <Glyph name="layers" />
          {t('管理模型', 'Manage models')}
        </button>
        <button
          className="mat-iconBtn"
          disabled={busy}
          title={resetLabel}
          aria-label={resetLabel}
          onClick={reset}
        >
          <Glyph name="reset" />
        </button>
      </div>
    </header>
  )
}
