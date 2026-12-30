import { edit, validatePrompt } from '../client/state.ts'
import { generationHeaders, modelsUrl } from '../protocols/encode/endpoint.ts'
import { formParams, omitDefaultTemperature } from '../protocols/encode/params.ts'
import { buildRequest } from '../protocols/request.ts'
import type { Draft, Translate } from '../shared/types.ts'
import { parameterIssue, validShape } from './input.ts'

export function parameterValues(d: Draft, t: Translate) {
  const p = d.params
  return [
    omitDefaultTemperature(d) ? t('已省略', 'Omitted') : String(p.temperature ?? '—'),
    String(p.maxTokens ?? (!d.provider && d.protocol === 'messages' ? 1024 : t('自动', 'Auto'))),
    p.effort?.trim() ||
      (p.thinking === 'off' ? t('关', 'Off') : p.thinking === 'on' ? t('开', 'On') : t('默认', 'Default')),
    `${d.timeout} s`,
  ]
}

// Never replay a snapshot of the prompt or images. A photo can finish decoding while the drawer is open.
export function parameterPatches(base: Draft, draft: Draft): Partial<Draft>[] {
  const patch: Partial<Draft> = {}
  for (const key of ['params', 'timeout', 'exact', 'listUrl', 'auth', 'version', 'dashMode'] as const) {
    if (base[key] !== draft[key] && JSON.stringify(base[key]) !== JSON.stringify(draft[key]))
      Object.assign(patch, { [key]: draft[key] })
  }
  // edit() clears credentials on a binding change. If the user reversed that change, do not resurrect them.
  const after = edit(base, patch)
  for (const key of ['stored', 'key', 'visionHint'] as const) {
    if (after[key] !== draft[key]) Object.assign(patch, { [key]: draft[key] })
  }
  const patches = Object.keys(patch).length ? [patch] : []
  // A separate patch retains headers explicitly entered after the binding changed.
  if (after.headers !== draft.headers && JSON.stringify(after.headers) !== JSON.stringify(draft.headers))
    patches.push({ headers: draft.headers })
  return patches
}

export function rawProblem(d: Draft, pending?: string) {
  if (pending) return pending
  try {
    validatePrompt(d)
    buildRequest(d)
    return ''
  } catch (error) {
    return (error as Error).message
  }
}

const numbers = [
  'temperature',
  'maxTokens',
  'timeout',
  'topP',
  'topK',
  'seed',
  'budget',
  'frequencyPenalty',
  'presencePenalty',
  'repetitionPenalty',
] as const
export type Numeric = (typeof numbers)[number]

export function numericError(name: Numeric, n: number | undefined, t: Translate) {
  if (name === 'timeout')
    return n !== undefined && n >= 1 && n <= 3600 ? '' : t('范围为 1–3600 秒', 'Use 1–3600 seconds')
  if (n === undefined) return ''
  if (!Number.isFinite(n)) return t('请输入有效数字', 'Enter a number')
  if (name === 'maxTokens' && (!Number.isSafeInteger(n) || n <= 0))
    return t('请输入正整数', 'Enter a positive integer')
  if ((name === 'budget' || name === 'topK') && (!Number.isSafeInteger(n) || n < 0))
    return t('请输入非负整数', 'Use a nonnegative integer')
  if (name === 'seed' && !Number.isSafeInteger(n)) return t('请输入安全范围内的整数', 'Use a safe integer')
  return ''
}

// Validate the committed state even when the drawer is unmounted (e.g. after a protocol change).
export function parameterProblem(d: Draft, t: Translate) {
  const p = d.params
  for (const field of numbers) {
    if (d.provider && !['temperature', 'maxTokens', 'timeout'].includes(field)) continue
    const message = numericError(field, field === 'timeout' ? d.timeout : p[field], t)
    if (message) return { field, message }
  }
  if (d.provider) return
  for (const field of ['stop', 'schema', 'tools', 'extra', 'headers'] as const) {
    if (field === 'schema' && p.format !== 'json_schema') continue
    const value = field === 'headers' ? d.headers : p[field]
    if ((value !== undefined || field === 'schema') && !validShape(field, value))
      return { field, message: t(`请检查 ${field} 的 JSON 格式`, `Check the ${field} JSON`) }
  }
  const issue = parameterIssue(d)
  if (!issue) {
    // Validate only the settings owned by this drawer, even on an otherwise incomplete form.
    try {
      if (d.listUrl?.trim()) modelsUrl(d)
    } catch {
      return { field: 'listUrl', message: t('请检查模型列表地址。', 'Check the model list URL.') }
    }
    try {
      if (d.protocol === 'messages' && d.version) generationHeaders({ ...d, key: '', headers: {} })
    } catch {
      return { field: 'version', message: t('请检查 anthropic-version。', 'Check anthropic-version.') }
    }
    try {
      if (Object.keys(d.headers).length) generationHeaders({ ...d, key: '' })
    } catch {
      return {
        field: 'headers',
        message: t(
          '请检查请求头的名称、值或协议限制。',
          'Check header names, values and protocol restrictions.',
        ),
      }
    }
    try {
      if (p.maxField && p.maxField !== 'auto') formParams(d)
    } catch {
      return {
        field: 'maxField',
        message: t(
          '请检查长度字段，避免与其他参数重名。',
          'Check the length field for invalid names or conflicts.',
        ),
      }
    }
    return
  }
  const unsupported = t(
    '此协议不支持该参数，请清空或通过额外 JSON 传入',
    'Unsupported here. Clear this field or use extra JSON',
  )
  const penalty =
    p.frequencyPenalty !== undefined
      ? 'frequencyPenalty'
      : p.presencePenalty !== undefined
        ? 'presencePenalty'
        : 'repetitionPenalty'
  const [field, message] = {
    usage: [
      'includeUsage',
      t(
        '仅流式 Chat 支持用量选项，请选「不发送该字段」。',
        'Only streaming Chat supports this option. Select “Omit field”.',
      ),
    ],
    seed: ['seed', `Seed · ${unsupported}`],
    topK: ['topK', `Top K · ${unsupported}`],
    stop: ['stop', `Stop · ${unsupported}`],
    penalty: [penalty, `${t('惩罚参数', 'Penalties')} · ${unsupported}`],
    on: [
      'effort',
      t('Messages 开启思考时，深度不能为 none。', 'Messages cannot be on with effort set to none.'),
    ],
    off: ['thinking', t('关闭思考时，请清空思考预算。', 'Clear the reasoning budget when reasoning is off.')],
    format: [
      'format',
      t(
        'Messages 不支持 JSON Object，请改选 JSON Schema。',
        'Choose JSON Schema. Messages does not support JSON Object.',
      ),
    ],
    adaptive: [
      'budget',
      t('自适应思考或深度与固定预算不能同时使用。', 'Use either adaptive reasoning or a fixed budget.'),
    ],
    limit: [
      'budget',
      t(
        'Messages 思考预算至少为 1024，且必须小于最大输出。',
        'Messages needs at least 1024 budget tokens and a larger output limit.',
      ),
    ],
    missing: ['budget', t('请填写固定思考预算。', 'Enter a fixed reasoning budget.')],
    budget: [
      'budget',
      t(
        '当前思考格式不支持预算，请清空或切换格式。',
        'Clear the budget or choose a compatible reasoning format.',
      ),
    ],
    qwen: [
      'budget',
      t('Qwen3.8 不能同时使用预算和深度。', 'Qwen3.8 accepts a budget or an effort level, not both.'),
    ],
  }[issue]
  return { field, message }
}
