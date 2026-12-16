import * as React from 'react'
import { App } from './App.tsx'
import type { Dict } from '../shared/types.ts'

export const inject = ['slots', 'locale']
export function apply(ctx: Dict) {
  const id = 'model-api-test'
  const english = () => !ctx.locale.getLocale().active.toLowerCase().startsWith('zh')
  const label = () => (english() ? 'Model API test' : '模型测试')
  function Icon({ size = 18 }: { size?: number }) {
    return (
      <svg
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
        <path d="M8 3h8M10 3v6L4.2 18.4a1.7 1.7 0 0 0 1.5 2.6h12.6a1.7 1.7 0 0 0 1.5-2.6L14 9V3M7 14h3l1.5-2 2.5 4 1.5-2h1.7" />
      </svg>
    )
  }
  function Panel() {
    React.useSyncExternalStore(
      (fn) => ctx.locale.subscribe(fn),
      () => ctx.locale.getSnapshot(),
    )
    return <App en={english()} />
  }
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: id }, Panel))
  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register({ name: 'sidebar.panellist', id, order: 15, label }, Icon),
  )
}
