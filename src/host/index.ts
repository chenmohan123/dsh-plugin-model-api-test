import { z } from 'zod'
import { discover, judgeProbe, makeProbe } from '../discovery/index.ts'
import { buildHeaders, buildRequest, modelsUrl } from '../protocols/request.ts'
import { redact } from '../shared/jobs.ts'
import { validWindow } from '../shared/contextWindow.ts'
import type { Dict, Draft, ModelInfo, Probe, Store } from '../shared/types.ts'
import { openStore } from '../storage/index.ts'
import { run, scrubber } from './run.ts'

export const name = 'model-api-test'
export const inject = ['connection', 'storageDomain', 'credentials']
const draftSchema = z
  .object({
    protocol: z.enum(['chat', 'responses', 'messages', 'dashscope']),
    url: z.string().max(8192),
    key: z.string().max(16384),
    headers: z.record(z.string(), z.string().max(16384)),
    model: z.string().max(1024),
    provider: z.string().min(1).optional(),
    timeout: z.number().min(1).max(3600),
    params: z.object({ stream: z.boolean() }).passthrough(),
    system: z.string(),
    user: z.string(),
    userMode: z.enum(['json', 'text']),
    systemMode: z.enum(['json', 'text']),
    images: z.array(z.object({ data: z.string(), size: z.number(), name: z.string() }).passthrough()).max(8),
    raw: z.string().optional(),
    listUrl: z.string().optional(),
  })
  .passthrough()
const probes = new Set<Probe>(['connect', 'vision', 'structured', 'tools', 'thinking'])
const noStore = { 'cache-control': 'no-store' }
const json = (value: unknown, status = 200) => Response.json(value, { headers: noStore, status })
const fail = (err: unknown, clean = (s: string) => s) =>
  json({ error: clean(err instanceof Error ? err.message.slice(0, 2000) : '请求失败 / Request failed') }, 400)
const contextService = (ctx: Dict, key: string) => ctx.get?.(key) ?? ctx[key]

async function catalog(ctx: Dict): Promise<ModelInfo[]> {
  const c = contextService(ctx, 'modelController')
  if (!c) return []
  const data = await c.catalog()
  return data.groups.flatMap((g: Dict) =>
    g.models.map((m: Dict) => ({
      id: m.id,
      name: m.name,
      provider: g.id,
      source: 'DSH',
      context: validWindow(m.context?.contextWindow) ? m.context.contextWindow : undefined,
      efforts: m.reasoning?.efforts.map((e: Dict) => e.id),
    })),
  )
}
async function managedInfo(ctx: Dict, d: Draft, signal: AbortSignal): Promise<ModelInfo[]> {
  const m = await contextService(ctx, 'llm').resolveModelInfo(d.provider, d.model, signal)
  return [
    {
      // Keep metadata bound to the selected route even when the provider resolves an alias.
      id: d.model,
      name: m.name,
      provider: d.provider,
      source: 'DSH',
      context: m.context?.contextWindow,
      vision: m.inputModalities?.includes('image'),
      efforts: m.reasoning?.efforts.map((e: Dict) => e.id),
    },
  ]
}

export async function apply(ctx: Dict) {
  const lifetime = new AbortController()
  let store: Store | undefined
  // A damaged library must not prevent one-off API tests or write a blank replacement.
  try {
    store = await openStore(ctx)
  } catch {
    /* configuration methods will report the unavailable store */
  }
  ctx.effect(() => async () => {
    lifetime.abort()
    await store?.close()
  })
  function library() {
    if (!store) throw new Error('本地配置库不可用，仍可临时测试 / Library unavailable. Quick tests still work.')
    return store
  }

  function register(path: string, handler: (input: Dict, signal: AbortSignal) => Promise<Response>) {
    ctx.connection.fetch.register({
      path: `/api/model-api-test/${path}`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(req: Request) {
        try {
          if (req.headers.get('content-type')?.split(';')[0] !== 'application/json')
            return json({ error: 'JSON required' }, 415)
          const data = await req.arrayBuffer()
          if (data.byteLength > 64 * 1024 * 1024) return json({ error: 'Payload too large' }, 413)
          let input: Dict
          try {
            input = JSON.parse(new TextDecoder().decode(data))
          } catch {
            return json({ error: 'Invalid JSON' }, 400)
          }
          if (!input || typeof input !== 'object' || Array.isArray(input))
            return json({ error: 'Invalid request' }, 400)
          return await handler(input, AbortSignal.any([lifetime.signal, req.signal]))
        } catch (err) {
          return fail(err)
        }
      },
    })
  }
  register('library', async (input) =>
    json(input.op ? await library().act(input as any) : await library().snapshot()),
  )
  register('export', async (input) => json(await library().exportData(input.templates === true)))
  register('catalog', async () => json(await catalog(ctx)))
  for (const method of ['run', 'preview', 'models']) {
    register(method, async (input, parent) => {
      const parsed = draftSchema.safeParse(input.draft)
      if (!parsed.success)
        return json({ error: `无效输入 / Invalid field · ${parsed.error.issues[0].path.join('.')}` }, 400)
      let d: Draft = parsed.data
      if (method !== 'models' && !d.model.trim()) return json({ error: '请填写模型名 / Model required' }, 400)
      if (input.probe !== undefined && !probes.has(input.probe)) return json({ error: 'Invalid probe' }, 400)
      const timeout = AbortSignal.timeout(Math.round(d.timeout * 1000))
      const abort = new AbortController()
      const signal = AbortSignal.any([parent, timeout, abort.signal])
      if (d.connectionId || d.modelId || d.stored) d = await library().resolve(d)
      const clean = scrubber(d)
      try {
        if (d.provider) {
          if (input.probe && !['connect', 'thinking'].includes(input.probe))
            throw Error('此能力验证需要直连 / Direct API required')
          const found = (await catalog(ctx)).some((m) => m.provider === d.provider && m.id === d.model)
          if (!found) throw Error('DSH 路由或模型已变更，请重新选择 / Select the DSH model again')
        }
        if (method === 'models') {
          if (d.provider) return json(await managedInfo(ctx, d, signal))
          const url = modelsUrl(d)
          const headers = new URL(url).origin === new URL(d.url).origin ? buildHeaders(d) : {}
          const models = await discover(d, url, headers, signal, input.detail === true)
          return json(JSON.parse(JSON.stringify(models, (_k, v) => (typeof v === 'string' ? clean(v) : v))))
        }
        if (input.probe) d = makeProbe(d, input.probe)
        if (method === 'preview') {
          if (d.provider) throw Error('DSH 路由不提供原始报文 / No HTTP preview for DSH routes')
          return json(redact(buildRequest(d)))
        }
        if (typeof input.id !== 'string' || !input.id || input.id.length > 120) throw Error('Invalid run id')
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            let seq = 0
            const send = (item: Dict) => {
              if (!abort.signal.aborted && !parent.aborted)
                controller.enqueue(encoder.encode(JSON.stringify({ id: input.id, seq: ++seq, ...item }) + '\n'))
            }
            void run({ llm: contextService(ctx, 'llm') }, d, signal, (piece) => send({ piece }))
              .then((outcome) => {
                if (input.probe) outcome.verdict = judgeProbe(input.probe, outcome)
                send({ outcome })
              })
              .catch((err) => send({ error: clean(String(err)) }))
              .finally(() => {
                if (!abort.signal.aborted) controller.close()
              })
          },
          cancel() {
            abort.abort()
          },
        })
        return new Response(stream, {
          headers: { ...noStore, 'content-type': 'application/x-ndjson; charset=utf-8' },
        })
      } catch (err) {
        return fail(err, clean)
      }
    })
  }
  // No prompts, endpoints, credentials or paid actions are exposed to the conversation.
  ctx.get?.('tools')?.register({
    name: 'model_api_test_catalog',
    description:
      'List model names available in Model API Test. Does not run tests or reveal endpoints, keys or prompts.',
    parameters: {
      type: 'object',
      properties: { source: { type: 'string', enum: ['dsh', 'saved'] } },
      required: ['source'],
      additionalProperties: false,
    },
    output: { schema: { type: 'string' }, render: (_args: unknown, text: string) => [{ type: 'text', text }] },
    async execute({ source }: { source: string }) {
      const names =
        source === 'dsh'
          ? (await catalog(ctx)).map((m) => [m.provider, m.id])
          : (await library().snapshot()).models.map((m) => [m.name, m.model])
      return JSON.stringify({ total: names.length, models: names.slice(0, 100) })
    },
  })
}
