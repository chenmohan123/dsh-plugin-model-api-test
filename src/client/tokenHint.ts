type Later = (run: () => void, delay: number) => () => void

export function createTokenHint(change: (visible: boolean) => void, later: Later) {
  let hovered = false,
    focused = false,
    suppressed = false,
    visible = false,
    disposed = false
  let cancel: (() => void) | undefined
  const clear = () => {
    cancel?.()
    cancel = undefined
  }
  const show = (next: boolean) => {
    if (disposed || next === visible) return
    visible = next
    change(next)
  }
  return {
    enter() {
      clear()
      if (disposed || hovered) return
      hovered = true
      suppressed = false
      show(true)
    },
    leave() {
      if (disposed) return
      hovered = false
      clear()
      cancel = later(() => {
        cancel = undefined
        if (!focused) show(false)
      }, 120)
    },
    focus() {
      clear()
      if (disposed || focused) return
      focused = true
      suppressed = false
      show(true)
    },
    blur() {
      focused = false
      if (!hovered || suppressed) show(false)
    },
    dismiss() {
      clear()
      suppressed = true
      show(false)
    },
    dispose() {
      clear()
      show(false)
      disposed = true
    },
  }
}
