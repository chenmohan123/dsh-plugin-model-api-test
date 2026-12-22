type MenuKey = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'repeat' | 'isComposing'>
export function menuKey(
  event: MenuKey,
  index: number,
  count: number,
): number | 'close' | 'leave' | 'block' | undefined {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey || event.repeat || event.isComposing))
    return 'block'
  if (event.isComposing) return
  if (event.key === 'Escape') return 'close'
  if (event.key === 'Tab') return 'leave'
  // Focus is on the scrollable popup when there are no enabled buttons.
  if (!count) return event.key === 'Enter' ? 'block' : undefined
  if (event.key === 'ArrowDown') return (index + 1) % count
  if (event.key === 'ArrowUp') return index <= 0 ? count - 1 : index - 1
  if (event.key === 'Home') return 0
  if (event.key === 'End') return count - 1
  // Real buttons handle Enter and Space. Do not trigger a second click here.
}

export function menuFocus<T>(items: readonly T[], active: unknown, fromEnd: boolean, showHintFirst = false) {
  // A library refresh can insert a section before the commands. Keep the focused item, not its index.
  const current = items.find((item) => item === active)
  if (current !== undefined || showHintFirst) return current
  return items[fromEnd ? items.length - 1 : 0]
}

type Size = { width: number; height: number }
export function menuPlacement(
  anchor: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
  viewport: Size & { left?: number; right?: number },
  size: Size,
  footerHeight = 0,
  align: 'start' | 'end' = 'start',
) {
  const end = align === 'end'
  const inset = end ? 16 : 8
  const gap = end ? 6 : 5
  const min = Math.max(0, viewport.left ?? 0)
  const max = Math.min(viewport.width, viewport.right ?? viewport.width)
  if (
    anchor.bottom <= 0 ||
    anchor.top >= viewport.height ||
    anchor.right <= min ||
    anchor.left >= max ||
    max - min <= 2 * inset ||
    viewport.height <= 16
  )
    return
  const width = Math.min(max - min - 2 * inset, 240, Math.max(end ? 200 : 180, size.width))
  const left = Math.max(min + inset, Math.min(end ? anchor.right - width : anchor.left, max - inset - width))
  const above = anchor.top - gap - 8
  const below = viewport.height - 8 - anchor.bottom - gap
  const up = below < size.height && above > below
  const maxHeight = Math.min(size.height, Math.max(0, up ? above : below))
  if (!maxHeight) return
  const top = up ? anchor.top - gap - maxHeight : anchor.bottom + gap
  // Reserve padding and borders (12px), footer margin (5px), one heading (26px) and option (30px).
  const scrollAll = footerHeight > 0 && maxHeight < footerHeight + 12 + 5 + 26 + 30
  return { left, top, width, maxHeight, scrollAll, clipped: maxHeight < size.height }
}
