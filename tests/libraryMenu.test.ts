import assert from 'node:assert/strict'
import { test } from 'node:test'
import { menuPlacement } from '../src/client/menu.ts'

// The popover is in the top layer. Both the trigger and the dialog use viewport coordinates.
const dialog = { width: 1411, height: 886, left: 675, right: 1245, top: 193, bottom: 829 }
const size = { width: 128, height: 75 }
const row = { left: 1198, right: 1228, top: 714, bottom: 744 }

test('the model row menu stays right-aligned to the clicked dots in an offset dialog', () => {
  const menu = menuPlacement(row, dialog, size, 0, 'row-end')
  assert.ok(menu)
  assert.equal(menu.left, 1100)
  assert.equal(menu.left + menu.width, row.right)
  assert.equal(menu.top + menu.maxHeight, row.top - 4)
  assert.equal(menu.clipped, false)
})

test('a different row gets its own compact popup below the trigger when there is room', () => {
  const first = { ...row, top: 342, bottom: 372 }
  const menu = menuPlacement(first, dialog, { width: 94, height: 75 }, 0, 'row-end')
  assert.ok(menu)
  assert.equal(menu.width, 128)
  assert.equal(menu.left + menu.width, first.right)
  assert.equal(menu.top, 376)
  const last = menuPlacement({ ...row, top: 776, bottom: 806 }, dialog, size, 0, 'row-end')
  assert.equal(last?.top, 697)
})

test('a row menu fits a small dialog inside a large window and scrolls when neither side fits', () => {
  const bounds = { width: 1200, height: 800, left: 488, right: 620, top: 320, bottom: 448 }
  const button = { left: 585, right: 615, top: 364, bottom: 394 }
  const menu = menuPlacement(button, bounds, size, 0, 'row-end')
  assert.ok(menu)
  assert.equal(menu.width, 116)
  assert.equal(menu.left, 496)
  assert.equal(menu.top, 398)
  assert.equal(menu.maxHeight, 42)
  assert.equal(menu.clipped, true)
})

test('an invisible or collapsed row cannot open a floating menu at the document origin', () => {
  for (const button of [
    { ...row, top: 150, bottom: 193 },
    { ...row, top: 829, bottom: 859 },
    { ...row, left: 500, right: 530 },
    { ...row, top: 714, bottom: 714 },
    { left: 0, right: 0, top: 0, bottom: 0 },
  ]) {
    assert.equal(menuPlacement(button, dialog, size, 0, 'row-end'), undefined)
  }
})

test('a partially scrolled trigger keeps the popup inside both vertical dialog margins', () => {
  const below = menuPlacement({ ...row, top: 165, bottom: 195 }, dialog, size, 0, 'row-end')
  const above = menuPlacement({ ...row, top: 827, bottom: 857 }, dialog, size, 0, 'row-end')
  assert.ok(below && above)
  assert.equal(below.top, 201)
  assert.equal(above.top + above.maxHeight, 821)
})
