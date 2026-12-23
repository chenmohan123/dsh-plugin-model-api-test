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
export type MenuAlignment = 'start' | 'end' | 'row-end'

export function menuPlacement(
  anchor: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
  viewport: Size & { left?: number; right?: number; top?: number; bottom?: number },
  size: Size,
  footerHeight = 0,
  align: MenuAlignment = 'start',
) {
  const end = align !== 'start'
  const inset = align === 'end' ? 16 : 8
  const gap = align === 'row-end' ? 4 : end ? 6 : 5
  const minWidth = align === 'row-end' ? 128 : end ? 200 : 180
  const min = Math.max(0, viewport.left ?? 0)
  const max = Math.min(viewport.width, viewport.right ?? viewport.width)
  const upper = Math.max(0, viewport.top ?? 0)
  const lower = Math.min(viewport.height, viewport.bottom ?? viewport.height)
  if (
    anchor.bottom <= anchor.top ||
    anchor.right <= anchor.left ||
    anchor.bottom <= upper ||
    anchor.top >= lower ||
    anchor.right <= min ||
    anchor.left >= max ||
    max - min <= 2 * inset ||
    lower - upper <= 16
  )
    return
  const width = Math.min(max - min - 2 * inset, 240, Math.max(minWidth, size.width))
  const left = Math.max(min + inset, Math.min(end ? anchor.right - width : anchor.left, max - inset - width))
  // A scrolled row may only be partially visible. Keep both edges inside the dialog.
  const aboveEnd = Math.min(anchor.top - gap, lower - 8)
  const belowStart = Math.max(anchor.bottom + gap, upper + 8)
  const above = aboveEnd - upper - 8
  const below = lower - 8 - belowStart
  const up = below < size.height && above > below
  const maxHeight = Math.min(size.height, Math.max(0, up ? above : below))
  if (!maxHeight) return
  const top = up ? aboveEnd - maxHeight : belowStart
  // Reserve padding and borders (12px), footer margin (5px), one heading (26px) and option (30px).
  const scrollAll = footerHeight > 0 && maxHeight < footerHeight + 12 + 5 + 26 + 30
  return { left, top, width, maxHeight, scrollAll, clipped: maxHeight < size.height }
}
