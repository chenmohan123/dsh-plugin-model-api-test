import type { Draft, ModelInfo } from '../shared/types.ts'
import { modelInfo } from './metadata.ts'

export { judgeProbe, makeProbe } from './probes.ts'

const maxPages = 50
const maxEntries = 10000
const maxBytes = 8 * 1024 * 1024

function modelsTarget(d: Draft, url: string, detail: boolean): URL {
  const target = URL.parse(url)
  if (!target || !['http:', 'https:'].includes(target.protocol) || target.username || target.password) {
    throw new Error('Invalid HTTP(S) model catalog URL')
  }
  const id = d.model.trim()
  if (detail && (!id || id === '.' || id === '..')) throw new Error('A valid model ID is required')
  if (d.protocol === 'dashscope') {
    if (detail) target.searchParams.set('model', id)
    target.searchParams.set('page_no', '1')
    if (!target.searchParams.has('page_size')) target.searchParams.set('page_size', '100')
  } else if (detail) {
    target.pathname = `${target.pathname.replace(/\/+$/, '')}/${encodeURIComponent(id)}`
  }
  return target
}

// Limit decoded bytes across all pages, including compressed and chunked responses.
async function readPage(response: Response, budget: { remaining: number }, detail: boolean) {
  if (!response.ok) {
    await response.body?.cancel()
    const hint = !detail && response.status === 404 ? ' 可手动填写模型 ID / Enter the model ID manually.' : ''
    throw new Error(`模型目录 / Model catalog HTTP ${response.status}.${hint}`)
  }
  if (!response.body) throw new Error('Missing model catalog response body')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      budget.remaining -= value.byteLength
      if (budget.remaining < 0) {
        await reader.cancel()
        throw new Error('Model catalog exceeds the 8 MiB size limit')
      }
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    reader.releaseLock()
  }
  let page
  try {
    page = JSON.parse(text + decoder.decode())
  } catch {
    throw new Error('Invalid JSON in model catalog response')
  }
  if (!page || page.error || page.success === false) throw new Error('Model catalog returned an error')
  return page
}

export async function discover(
  d: Draft,
  url: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  detail: boolean,
): Promise<ModelInfo[]> {
  let target = modelsTarget(d, url, detail)
  const wanted = d.model.trim()
  let fallback = false
  const timeout = AbortSignal.timeout(Math.ceil(d.timeout * 1000))
  const stop = AbortSignal.any([signal, timeout])
  const budget = { remaining: maxBytes }
  const models = new Map<string, ModelInfo>()
  const visited = new Set<string>()
  const dash = d.protocol === 'dashscope'
  let entries = 0
  for (let number = 1; number <= maxPages; ) {
    stop.throwIfAborted()
    if (visited.has(target.href)) throw new Error('Repeated model catalog page cursor')
    visited.add(target.href)
    const response = await fetch(target, { headers, signal: stop, redirect: 'manual' })
    // Some compatible servers expose only the catalog. Retry once from the original URL,
    // using the same headers and deadline. Errors on later pages are not missing endpoints.
    if (detail && number === 1 && (response.status === 404 || response.status === 405)) {
      await response.body?.cancel()
      stop.throwIfAborted()
      if (fallback) return []
      target = modelsTarget(d, url, false)
      if (visited.has(target.href)) return []
      fallback = true
      continue
    }
    const page = await readPage(response, budget, detail)
    stop.throwIfAborted()
    const rows = dash ? page.output?.models : detail && !fallback && page.id ? [page] : page.data
    if (!Array.isArray(rows)) throw new Error('Invalid model catalog format')
    entries += rows.length
    if (entries > maxEntries) throw new Error('Model catalog exceeds the entry limit')
    for (const row of rows) {
      const info = modelInfo(row)
      if (!info || models.has(info.id) || (detail && info.id !== wanted)) continue
      if (detail) return [fallback ? { ...info, source: 'catalog' } : info]
      models.set(info.id, info)
    }

    // Pagination can only change fixed query keys. Never follow service-supplied URLs.
    if (detail && !fallback) return []
    if (dash) {
      const { total, page_no } = page.output
      if (page_no !== undefined && page_no !== number) throw new Error('Unexpected model catalog page number')
      if (!rows.length || !Number.isSafeInteger(total) || entries >= total) return [...models.values()]
      target.searchParams.set('page_no', String(number + 1))
    } else {
      if (page.has_more !== true) return [...models.values()]
      const cursor = page.last_id ?? rows.at(-1)?.id
      if (typeof cursor !== 'string' || !cursor || cursor.length > 4096)
        throw new Error('Invalid model catalog cursor')
      target.searchParams.set(d.protocol === 'messages' ? 'after_id' : 'after', cursor)
    }
    number++
  }
  throw new Error('Model catalog exceeds the page limit')
}
