import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTokenHint } from '../src/client/tokenHint.ts'

function hint() {
  const changes: boolean[] = []
  const pending = new Set<() => void>()
  const state = createTokenHint(
    (visible) => changes.push(visible),
    (run, delay) => {
      assert.equal(delay, 120)
      pending.add(run)
      return () => {
        pending.delete(run)
      }
    },
  )
  return {
    state,
    changes,
    flush: () => {
      for (const run of [...pending]) {
        pending.delete(run)
        run()
      }
    },
    pending,
  }
}

test('moving from a token value into its breakdown keeps the same hint open', () => {
  const { state, changes, flush } = hint()
  state.enter()
  state.leave()
  state.enter()
  flush()
  assert.deepEqual(changes, [true])
  state.leave()
  flush()
  assert.deepEqual(changes, [true, false])
})

test('focus retains token details after pointer exit, while Escape dismisses until a new interaction', () => {
  const { state, changes, flush } = hint()
  state.focus()
  state.enter()
  state.leave()
  flush()
  assert.deepEqual(changes, [true])
  state.dismiss()
  assert.deepEqual(changes, [true, false])
  state.blur()
  state.focus()
  assert.deepEqual(changes, [true, false, true])
  state.blur()
  assert.deepEqual(changes, [true, false, true, false])
})

test('disposing a token hint cancels deferred work and a dismissed hover does not reopen itself', () => {
  const { state, changes, flush, pending } = hint()
  state.enter()
  state.dismiss()
  state.enter()
  assert.deepEqual(changes, [true, false])
  state.leave()
  assert.equal(pending.size, 1)
  state.dispose()
  flush()
  assert.deepEqual(changes, [true, false])
})
