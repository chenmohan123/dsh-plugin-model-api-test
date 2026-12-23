import * as React from 'react'
import { menuFocus, menuKey, menuPlacement, type MenuAlignment } from './menu.ts'

const popupClass: Record<MenuAlignment, string> = {
  start: 'mat-templateMenu',
  end: 'mat-connectionMenu',
  'row-end': 'mat-moreMenu',
}

interface Props {
  label: string
  title?: string
  trigger: React.ReactNode
  triggerClass: string
  disabled?: boolean
  hint?: string
  feedback?: string
  onOpen?: () => void
  align?: MenuAlignment
  layoutKey?: unknown
  children: React.ReactNode | (() => React.ReactNode)
}

const enabledItems = (popup: HTMLElement) =>
  Array.from(popup.querySelectorAll<HTMLButtonElement>('button:enabled'))

// A top-layer popover avoids clipping inside both the scrolling work area and full-screen editor.
export function ToolbarMenu({
  label,
  title,
  trigger,
  triggerClass,
  disabled,
  hint,
  feedback,
  onOpen,
  align = 'start',
  layoutKey,
  children,
}: Props) {
  const id = React.useId()
  const anchor = React.useRef<HTMLButtonElement>(null)
  const menu = React.useRef<HTMLDivElement>(null)
  const startAtEnd = React.useRef(false)
  const [open, setOpen] = React.useState(false)

  React.useLayoutEffect(() => {
    const popup = menu.current!,
      button = anchor.current!
    if (!open || !popup.matches(':popover-open')) return
    if (disabled) {
      popup.hidePopover()
      return
    }
    const doc = popup.ownerDocument,
      win = doc.defaultView!
    const row = align === 'row-end'
    const pane = row ? button.closest('.mat-dialog') : align === 'end' ? button.closest('.mat-work') : null
    const position = () => {
      if (!popup.matches(':popover-open')) return
      const bounds = pane?.getBoundingClientRect()
      const viewport = {
        width: doc.documentElement.clientWidth,
        height: doc.documentElement.clientHeight,
        left: bounds?.left,
        right: bounds?.right,
        top: row ? bounds?.top : undefined,
        bottom: row ? bounds?.bottom : undefined,
      }
      const rect = button.getBoundingClientRect()
      popup.style.maxHeight = ''
      popup.style.width = ''
      popup.removeAttribute('data-short')
      const footer = popup.querySelector<HTMLElement>('[data-menu-footer]')
      const size = popup.getBoundingClientRect()
      let place = menuPlacement(rect, viewport, size, footer?.offsetHeight, align)
      // A docked pane can be narrower than the viewport. Remeasure wrapped labels before flipping.
      if (place && place.width !== size.width) {
        popup.style.width = `${place.width}px`
        place = menuPlacement(rect, viewport, popup.getBoundingClientRect(), footer?.offsetHeight, align)
      }
      if (!place) return popup.hidePopover()
      popup.toggleAttribute('data-short', place.scrollAll)
      Object.assign(popup.style, {
        left: `${place.left}px`,
        top: `${place.top}px`,
        width: `${place.width}px`,
        maxHeight: `${place.maxHeight}px`,
      })
      popup.toggleAttribute(
        'data-hint-first',
        !!hint && (place.clipped || popup.scrollHeight > popup.clientHeight),
      )
    }
    position()
    if (!popup.matches(':popover-open')) return
    // Don't scroll past the explanation to a connection action when the menu first opens.
    const hintFirst = popup.hasAttribute('data-hint-first')
    const target = menuFocus(enabledItems(popup), doc.activeElement, startAtEnd.current, hintFirst) ?? popup
    if (target === popup) popup.scrollTop = 0
    if (target !== doc.activeElement) target.focus()
    startAtEnd.current = false
    const scroll = (event: Event) => {
      if ((event.target as Node).contains(button) && popup.matches(':popover-open')) popup.hidePopover()
    }
    const resize = new ResizeObserver(position)
    resize.observe(button)
    if (pane) resize.observe(pane)
    win.addEventListener('resize', position)
    doc.addEventListener('scroll', scroll, true)
    return () => {
      resize.disconnect()
      win.removeEventListener('resize', position)
      doc.removeEventListener('scroll', scroll, true)
    }
    // Stream updates recreate JSX, but should not keep measuring the menu or moving focus.
  }, [open, align, disabled, hint, label, layoutKey])

  function close() {
    menu.current?.hidePopover()
    anchor.current?.focus({ preventScroll: true })
  }
  function keyDown(event: React.KeyboardEvent) {
    const popup = menu.current!
    if (!popup.matches(':popover-open')) {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        startAtEnd.current = event.key === 'ArrowUp'
        anchor.current?.click()
      } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey || event.repeat))
        event.preventDefault()
      return
    }
    const items = enabledItems(popup)
    const action = menuKey(event.nativeEvent, items.indexOf(event.target as HTMLButtonElement), items.length)
    if (action === undefined) return
    event.stopPropagation()
    if (action !== 'leave') event.preventDefault()
    if (typeof action === 'number') items[action].focus()
    else if (action === 'close' || action === 'leave') close()
  }

  return (
    <div className="mat-toolbarMenu" onKeyDown={keyDown}>
      <button
        type="button"
        ref={anchor}
        className={triggerClass}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        aria-label={feedback || label}
        title={feedback || title || label}
        popoverTarget={id}
      >
        {trigger}
      </button>
      <div
        id={id}
        ref={menu}
        tabIndex={-1}
        role="menu"
        popover="auto"
        aria-label={label}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={`mat-toolbarPopup ${popupClass[align]}`}
        onToggle={(event) => {
          const visible = event.newState === 'open'
          setOpen(visible)
          if (visible) onOpen?.()
        }}
        onClick={(event) => {
          if ((event.target as Element).closest('button:enabled')) close()
        }}
      >
        {open && (
          <>
            {typeof children === 'function' ? children() : children}
            {hint && (
              <div className="mat-menuHint" role="status" id={`${id}-hint`}>
                {hint}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
