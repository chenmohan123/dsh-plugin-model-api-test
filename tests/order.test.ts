import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyOrder, materializeOrder, moveOrder } from '../src/shared/order.ts'
import { modelGroups, treeReorder } from '../src/client/consoleState.ts'
import type { Library } from '../src/shared/types.ts'

test('materializeOrder keeps stored order, drops stale ids and appends missing ids', () => {
  assert.deepEqual(materializeOrder(undefined, ['a', 'b']), ['a', 'b'])
  assert.deepEqual(materializeOrder(['b', 'gone', 'a', 'b'], ['a', 'b', 'c']), ['b', 'a', 'c'])
  assert.deepEqual(
    applyOrder([{ id: 'a' }, { id: 'b' }, { id: 'c' }], ['c', 'a']).map((x) => x.id),
    ['c', 'a', 'b'],
  )
})

test('moveOrder moves one visible entry relative to another and keeps hidden slots in place', () => {
  const order = ['a', 'b', 'c', 'd']
  assert.deepEqual(moveOrder(order, order, 'a', 'c', true), ['b', 'c', 'a', 'd'])
  assert.deepEqual(moveOrder(order, order, 'd', 'b', false), ['a', 'd', 'b', 'c'])
  assert.deepEqual(moveOrder(order, order, 'a', 'c', false), ['b', 'a', 'c', 'd'])
  assert.deepEqual(moveOrder(order, order, 'b', 'd', true), ['a', 'c', 'd', 'b'])
  // Hidden entries keep their slots while only the visible subset moves.
  assert.deepEqual(moveOrder(order, ['a', 'c'], 'a', 'c', true), ['c', 'b', 'a', 'd'])
  assert.equal(moveOrder(order, order, 'a', 'a', true), undefined)
  assert.equal(moveOrder(order, order, 'a', 'missing', false), undefined)
  assert.deepEqual(order, ['a', 'b', 'c', 'd'])
})

test('modelGroups sorts groups and models by the stored display order', () => {
  const lib: Library = {
    revision: 1,
    templates: [],
    connections: ['a', 'b'].map((id) => ({
      id,
      name: id,
      protocol: 'chat',
      url: `https://${id}.example/v1`,
      timeout: 120,
      headers: {},
      hasKey: false,
    })),
    models: [
      { id: 'a1', name: 'A1', model: 'a1', connectionId: 'a', params: { stream: true } },
      { id: 'b1', name: 'B1', model: 'b1', connectionId: 'b', params: { stream: true } },
      { id: 'a2', name: 'A2', model: 'a2', connectionId: 'a', params: { stream: true } },
    ],
  }
  assert.deepEqual(
    modelGroups(lib, [], (zh) => zh).map((g) => [g.id, g.items.map((m) => m.id)]),
    [
      ['connection:a', ['a1', 'a2']],
      ['connection:b', ['b1']],
    ],
  )
  const ordered = { ...lib, modelOrder: ['a2', 'b1', 'a1'], groupOrder: ['connection:b', 'connection:a'] }
  assert.deepEqual(
    modelGroups(ordered, [], (zh) => zh).map((g) => [g.id, g.items.map((m) => m.id)]),
    [
      ['connection:b', ['b1']],
      ['connection:a', ['a2', 'a1']],
    ],
  )
})

test('a group drop is handled at the group, and model drops cannot cross groups or submit a no-op', () => {
  const lib: Library = { revision: 3, connections: [], models: [], templates: [] }
  const catalog = ['a', 'b'].flatMap((provider) => ['1', '2'].map((id) => ({ provider, id })))
  const groups = modelGroups(lib, catalog, (zh) => zh)
  const [a, b] = groups
  const active = { kind: 'groups' as const, id: a.id }
  assert.equal(treeReorder(lib, groups, active, { kind: 'models', id: b.items[0].id, after: true }), undefined)
  assert.deepEqual(treeReorder(lib, groups, active, { kind: 'groups', id: b.id, after: true }), {
    op: 'reorder',
    kind: 'groups',
    ids: [b.id, a.id],
    revision: 3,
  })
  const source = { kind: 'models' as const, id: a.items[0].id }
  const target = { kind: 'models' as const, id: a.items[1].id, after: false }
  assert.equal(treeReorder(lib, groups, source, target), undefined)
  assert.equal(treeReorder(lib, groups, source, { ...target, id: b.items[1].id }), undefined)
  assert.equal(treeReorder(lib, groups, source, { ...target, id: 'gone' }), undefined)
})

test('DSH order affects only visible rows of the chosen provider when the catalog changes', () => {
  const lib: Library = { revision: 5, connections: [], models: [], templates: [] }
  const catalog = ['a', 'b'].flatMap((provider) => ['1', '2'].map((id) => ({ provider, id })))
  for (const group of modelGroups(lib, catalog, (zh) => zh)) {
    const [first, last] = group.items
    const action = treeReorder(
      lib,
      modelGroups(lib, catalog, (zh) => zh),
      { kind: 'models', id: last.id },
      { kind: 'models', id: first.id, after: false },
    )
    assert.equal(action?.op, 'reorderCatalog')
    lib.catalogOrder = action.ids
  }
  const changed = [...catalog.slice(1), { provider: 'a', id: '3' }]
  const groups = modelGroups(lib, changed, (zh) => zh)
  assert.deepEqual(
    groups.map((g) => g.items.map((m) => m.model)),
    [
      ['2', '3'],
      ['2', '1'],
    ],
  )
  assert.deepEqual(
    modelGroups(lib, catalog, (zh) => zh).map((g) => g.items.map((m) => m.model)),
    [
      ['2', '1'],
      ['2', '1'],
    ],
  )
})
