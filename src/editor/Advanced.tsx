import * as React from 'react'
import type { AdvancedProps, Draft, EditorProps, Params, Translate } from '../shared/types.ts'
import { parameterIssue, parseNumeric, rawStream, validShape, type Shape } from './input.ts'
import { parseJson } from './json.ts'
import { TextEditor, useValidation } from './TextEditor.tsx'
import { omitDefaultTemperature } from '../protocols/encode/params.ts'
import { toggleStream } from '../client/state.ts'

// Keep unfinished input local. An external replacement (e.g. clearing credentials
// on endpoint changes) must also discard its previous editable representation.
function useFieldText(value: unknown, display: (v: unknown) => string) {
  const [draft, set] = React.useState<{ source: unknown; text: string }>()
  if (draft && draft.source !== value) set(undefined)
  return [draft?.source === value && draft ? draft.text : display(value), set] as const
}

type Numeric =
  | 'temperature'
  | 'topP'
  | 'topK'
  | 'seed'
  | 'budget'
  | 'maxTokens'
  | 'frequencyPenalty'
  | 'presencePenalty'
  | 'repetitionPenalty'
  | 'timeout'

function NumberField({
  editor,
  name,
  label,
  placeholder,
}: {
  editor: EditorProps
  name: Numeric
  label: string
  placeholder?: string
}) {
  const { d, t, invalid, change } = editor
  const value = name === 'timeout' ? d.timeout : d.params[name]
  const [text, set] = useFieldText(value, (v) => String(v ?? ''))
  function issue(n: number | undefined) {
    if (name === 'timeout')
      return n !== undefined && n >= 1 && n <= 3600 ? '' : t('范围为 1–3600 秒', 'Use 1–3600 seconds')
    if (n === undefined) return ''
    if (Number.isNaN(n)) return t('请输入有效数字', 'Enter a number')
    if (name === 'maxTokens' && (!Number.isSafeInteger(n) || n <= 0))
      return t('请输入正整数', 'Enter a positive integer')
    if ((name === 'budget' || name === 'topK') && (!Number.isSafeInteger(n) || n < 0))
      return t('请输入非负整数', 'Use a nonnegative integer')
    if (name === 'seed' && !Number.isSafeInteger(n)) return t('请输入安全范围内的整数', 'Use a safe integer')
    return ''
  }
  const message = issue(parseNumeric(text))
  useValidation(name, message ? `${label} · ${message}` : '', invalid)
  return (
    <label>
      {label}
      <input
        value={text}
        autoComplete="off"
        inputMode="decimal"
        aria-invalid={!!message}
        placeholder={placeholder || t('不发送', 'Omit')}
        onChange={(e) => {
          const text = e.currentTarget.value
          const next = parseNumeric(text)
          if (issue(next)) return set({ text, source: value })
          set({ text, source: next })
          change(
            name === 'timeout'
              ? { timeout: next }
              : {
                  params: {
                    ...d.params,
                    [name]: next,
                    ...(name === 'temperature' ? { temperatureExplicit: true } : {}),
                  },
                },
          )
        }}
      />
      {message && <small className="mat-editor-error">{message}</small>}
    </label>
  )
}

function shapeError(shape: Shape, t: Translate) {
  if (shape === 'stop') return t('请输入非空字符串组成的数组', 'Use an array of nonempty strings')
  if (shape === 'tools') return t('请输入工具对象组成的数组', 'Use an array of tool objects')
  if (shape === 'headers')
    return t('请用有效请求头名称和单行字符串值', 'Use header names with single-line string values')
  return t('请输入 JSON 对象', 'Enter a JSON object')
}

function jsonIssue(text: string, shape: Shape, t: Translate, result = parseJson(text)) {
  if (!text.trim() && shape !== 'schema' && shape !== 'raw') return ''
  const { error, value } = result
  if (error)
    return t(
      `JSON 语法错误，第 ${error.line} 行第 ${error.column} 列`,
      `Invalid JSON at line ${error.line}, column ${error.column}`,
    )
  return validShape(shape, value) ? '' : shapeError(shape, t)
}

function ObjectField({
  editor,
  name,
  label,
  sample,
}: {
  editor: EditorProps
  name: Exclude<Shape, 'raw'>
  label: string
  sample: string
}) {
  const { d, t, invalid, change } = editor
  const value = name === 'headers' ? d.headers : d.params[name]
  const [text, set] = useFieldText(value, (v) =>
    !v || (name === 'headers' && !Object.keys(v).length) ? '' : JSON.stringify(v, null, 2),
  )
  const error = React.useMemo(() => jsonIssue(text, name, t), [text, name, t])
  useValidation(name, error ? `${label} · ${error}` : '', invalid)
  function edit(text: string) {
    const parsed = parseJson(text)
    if (jsonIssue(text, name, t, parsed)) return set({ text, source: value })
    const next = text.trim() ? parsed.value : name === 'headers' ? {} : undefined
    set({ text, source: next })
    change(
      name === 'headers' ? { headers: next as Draft['headers'] } : { params: { ...d.params, [name]: next } },
    )
  }
  return (
    <TextEditor
      label={label}
      t={t}
      text={text}
      change={edit}
      error={error}
      placeholder={sample}
      rows={name === 'stop' ? 2 : 4}
    />
  )
}

function Network({ editor }: { editor: EditorProps }) {
  const { d, t, change } = editor
  const messages = d.protocol === 'messages'
  return (
    <details className="mat-editor-section">
      <summary>{t('地址、认证与请求头', 'Endpoint, authentication & headers')}</summary>
      <div className="mat-editor-list">
        <small>
          {t(
            '更改地址或认证设置会清除当前密钥和自定义请求头。',
            'Changing connection settings clears the key and custom headers.',
          )}
        </small>
        <label>
          <input type="checkbox" checked={!!d.exact} onChange={(e) => change({ exact: e.target.checked })} />
          {t('使用完整地址，不拼接调用路径', 'Use the exact URL without appending a path')}
        </label>
        <label>
          {t('模型列表地址', 'Model list URL')}
          <input
            type="url"
            value={d.listUrl ?? ''}
            spellCheck={false}
            placeholder={t('留空自动生成', 'Leave blank to infer')}
            onChange={(e) => change({ listUrl: e.target.value || undefined })}
          />
        </label>
        <div className="mat-editor-grid">
          <label>
            {t('认证方式', 'Authentication')}
            <select
              value={d.auth ?? 'auto'}
              onChange={(e) => change({ auth: e.target.value as Draft['auth'] })}
            >
              <option value="auto">
                {t('自动', 'Auto')} · {messages ? 'x-api-key' : 'Bearer'}
              </option>
              <option value="bearer">Bearer</option>
              <option value="x-api-key">x-api-key</option>
              <option value="none">{t('不使用密钥', 'No API key')}</option>
            </select>
          </label>
          {messages && (
            <label>
              anthropic-version
              <input
                value={d.version ?? ''}
                placeholder="2023-06-01"
                onChange={(e) => change({ version: e.target.value || undefined })}
              />
            </label>
          )}
          {d.protocol === 'dashscope' && (
            <label>
              {t('百炼调用路径', 'DashScope endpoint')}
              <select
                value={d.dashMode ?? 'auto'}
                onChange={(e) => change({ dashMode: e.target.value as Draft['dashMode'] })}
              >
                <option value="auto">{t('自动', 'Auto')}</option>
                <option value="text">{t('纯文本', 'Text')}</option>
                <option value="multimodal">{t('多模态', 'Multimodal')}</option>
              </select>
            </label>
          )}
        </div>
        <ObjectField
          editor={editor}
          name="headers"
          label={t('请求头', 'Headers')}
          sample={'{"X-Project": "demo"}'}
        />
        <small>
          {t(
            '自定义头会覆盖同名请求头。复制此处内容会包含原始值。',
            'Custom headers override matching names. Copying here includes unmasked values.',
          )}
        </small>
      </div>
    </details>
  )
}

function parameterMessage(d: Draft, t: Translate) {
  const issue = parameterIssue(d)
  if (!issue) return ''
  const unsupported = t(
    '此协议不支持该参数，请清空或通过额外 JSON 传入',
    'Unsupported here. Clear this field or use extra JSON',
  )
  return {
    usage: t(
      '仅 Chat 流式请求支持用量选项，请切回默认。',
      'Reset usage to default. Only streaming Chat supports this option.',
    ),
    seed: `Seed · ${unsupported}`,
    topK: `Top K · ${unsupported}`,
    stop: `Stop · ${unsupported}`,
    penalty: `${t('惩罚参数', 'Penalties')} · ${unsupported}`,
    on: t('开启思考时，深度不能为 none。', 'Reasoning cannot be on with effort set to none.'),
    off: t('关闭思考时，请清空预算和深度。', 'Clear the budget and effort when reasoning is off.'),
    format: t(
      'Messages 不支持 JSON Object，请改选 JSON Schema。',
      'Choose JSON Schema. Messages does not support JSON Object.',
    ),
    adaptive: t('自适应思考或深度与固定预算不能同时使用。', 'Use either adaptive reasoning or a fixed budget.'),
    limit: t(
      'Messages 思考预算至少为 1024，且必须小于最大输出。',
      'Messages needs at least 1024 budget tokens and a larger output limit.',
    ),
    missing: t('请填写固定思考预算。', 'Enter a fixed reasoning budget.'),
    budget: t(
      '当前思考格式不支持预算，请清空或切换格式。',
      'Clear the budget or choose a compatible reasoning format.',
    ),
    qwen: t('Qwen3.8 不能同时使用预算和深度。', 'Qwen3.8 accepts a budget or an effort level, not both.'),
  }[issue]
}

function Form({ editor }: { editor: AdvancedProps }) {
  const { d, change, t, efforts, invalid } = editor
  const { params: p, protocol } = d
  const chat = protocol === 'chat',
    responses = protocol === 'responses',
    messages = protocol === 'messages'
  const managed = !!d.provider,
    defaultLabel = t('默认', 'Default')
  const lengths = React.useId(),
    levels = React.useId()
  const update = (patch: Partial<Params>) => change({ params: { ...p, ...patch } })
  const problem = parameterMessage(d, t)
  const maxField = responses ? 'max_output_tokens' : 'max_tokens'
  const max = !p.maxField || p.maxField === 'auto' ? maxField : p.maxField
  const includesReasoning =
    (responses && max === 'max_output_tokens') ||
    (messages && max === 'max_tokens') ||
    (chat && max === 'max_completion_tokens')
  const showBudget = messages || protocol === 'dashscope' || (chat && p.thinkingFormat === 'qwen')
  const penalties = !messages && !responses
  const number = (name: Numeric, label: string, available = true, placeholder?: string) =>
    available || (name !== 'timeout' && p[name] !== undefined) ? (
      <NumberField key={name} editor={editor} name={name} label={label} placeholder={placeholder} />
    ) : null
  useValidation('parameterIssue', problem, invalid)

  return (
    <div className="mat-editor-list">
      {problem && (
        <small role="status" className="mat-editor-error">
          {problem}
        </small>
      )}
      <div className="mat-editor-grid">
        {number('temperature', t('温度', 'Temperature'))}
        {number(
          'maxTokens',
          t('最大输出 Token', 'Max output tokens'),
          true,
          !managed && messages ? '1024' : undefined,
        )}
        {number(
          'timeout',
          d.connectionId ? t('连接超时（秒）', 'Connection timeout (s)') : t('超时（秒）', 'Timeout (s)'),
        )}
        {managed ? (
          !!efforts?.length && (
            <label>
              {t('思考深度', 'Effort')}
              <select value={p.effort ?? ''} onChange={(e) => update({ effort: e.target.value || undefined })}>
                <option value="">{defaultLabel}</option>
                {efforts.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          )
        ) : (
          <>
            <label>
              {t('流式输出', 'Streaming')}
              <select
                value={p.stream ? 'on' : 'off'}
                onChange={(e) => change({ params: toggleStream(p, e.target.value === 'on') })}
              >
                <option value="on">{t('开启', 'On')}</option>
                <option value="off">{t('关闭', 'Off')}</option>
              </select>
            </label>
            {((chat && p.stream) || p.includeUsage !== undefined) && (
              <label>
                {t('流式用量', 'Stream usage')}
                <select
                  value={String(p.includeUsage ?? '')}
                  onChange={(e) =>
                    update({ includeUsage: e.target.value === '' ? undefined : e.target.value === 'true' })
                  }
                >
                  <option value="">{defaultLabel}</option>
                  <option value="true">{t('请求用量', 'Include')}</option>
                  <option value="false">{t('关闭', 'Exclude')}</option>
                </select>
              </label>
            )}
            <label>
              {t('长度字段', 'Length field')}
              <input
                list={lengths}
                value={p.maxField ?? ''}
                placeholder={`${t('自动', 'Auto')} · ${maxField}`}
                spellCheck={false}
                onChange={(e) => update({ maxField: e.target.value || undefined })}
              />
              <datalist id={lengths}>
                {['auto', 'max_tokens', 'max_completion_tokens', 'max_output_tokens'].map((k) => (
                  <option key={k} value={k} />
                ))}
              </datalist>
            </label>
          </>
        )}
      </div>
      {managed ? (
        <small>
          {t(
            'DSH 使用标准流式输出，参数由路由决定。',
            'DSH streams responses. Parameters depend on the route.',
          )}
        </small>
      ) : (
        <>
          <small>
            {includesReasoning
              ? t('输出上限包含思考 Token。', 'The output limit includes reasoning tokens.')
              : t(
                  '输出上限是否包含思考 Token 取决于模型。',
                  'Inclusion of reasoning tokens depends on the model.',
                )}{' '}
            {t('长度字段可自定义，留空自动选择。', 'Enter a custom field or leave blank for auto.')}
          </small>
          <div className="mat-editor-grid">
            <label>
              {t('思考', 'Reasoning')}
              <select
                value={p.thinking ?? ''}
                onChange={(e) => update({ thinking: (e.target.value as Params['thinking']) || undefined })}
              >
                <option value="">{defaultLabel}</option>
                <option value="on">{t('开启', 'On')}</option>
                <option value="off">{t('关闭', 'Off')}</option>
              </select>
            </label>
            <label>
              {t('深度（可自填）', 'Effort (editable)')}
              <input
                list={levels}
                value={p.effort ?? ''}
                placeholder={defaultLabel}
                spellCheck={false}
                onChange={(e) => update({ effort: e.target.value || undefined })}
              />
              <datalist id={levels}>
                {Array.from(
                  new Set([...(efforts || []), 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']),
                ).map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </label>
            {(chat || messages) && (
              <label>
                {t('思考格式', 'Reasoning format')}
                <select
                  value={p.thinkingFormat ?? 'auto'}
                  onChange={(e) => update({ thinkingFormat: e.target.value as Params['thinkingFormat'] })}
                >
                  <option value="auto">{t('自动', 'Auto')}</option>
                  {messages ? (
                    <>
                      <option value="adaptive">adaptive</option>
                      <option value="budget">budget_tokens</option>
                    </>
                  ) : (
                    <>
                      <option value="effort">reasoning_effort</option>
                      <option value="deepseek">DeepSeek</option>
                      <option value="qwen">Qwen</option>
                    </>
                  )}
                </select>
              </label>
            )}
            {number('budget', t('思考预算', 'Budget'), showBudget)}
          </div>
          <details className="mat-editor-section">
            <summary>{t('采样、惩罚与停止词', 'Sampling, penalties & stop sequences')}</summary>
            <div className="mat-editor-list">
              <div className="mat-editor-grid">
                {number('topP', 'Top P')}
                {number('topK', 'Top K', !responses)}
                {number('seed', 'Seed', penalties)}
                {number('frequencyPenalty', t('频率惩罚', 'Frequency penalty'), penalties)}
                {number('presencePenalty', t('存在惩罚', 'Presence penalty'), penalties)}
                {number('repetitionPenalty', t('重复惩罚', 'Repetition penalty'), penalties)}
              </div>
              {(!responses || p.stop !== undefined) && (
                <ObjectField
                  name="stop"
                  editor={editor}
                  label={t('停止词', 'Stop sequences')}
                  sample={'["END", "\\n"]'}
                />
              )}
              {!penalties && (
                <small>
                  {responses
                    ? t(
                        'Responses 不支持 Top K、Seed、惩罚和停止词。',
                        'Responses omits Top K, seed, penalties and stop sequences.',
                      )
                    : t('Messages 不支持 Seed 和惩罚。', 'Messages omits seed and penalties.')}
                </small>
              )}
            </div>
          </details>
          <details className="mat-editor-section">
            <summary>
              {t('响应格式与工具声明', 'Response format & tools')}
              {p.format && ` · ${p.format}`}
            </summary>
            <div className="mat-editor-list">
              <label>
                {t('响应格式', 'Response format')}
                <select
                  value={p.format ?? ''}
                  onChange={(e) => update({ format: (e.target.value as Params['format']) || undefined })}
                >
                  <option value="">{defaultLabel}</option>
                  <option value="text">{t('文本', 'Text')}</option>
                  {(!messages || p.format === 'json_object') && (
                    <option value="json_object">JSON Object</option>
                  )}
                  <option value="json_schema">JSON Schema</option>
                </select>
              </label>
              {p.format === 'json_schema' && (
                <ObjectField
                  name="schema"
                  editor={editor}
                  label="JSON Schema"
                  sample={'{"type":"object","properties":{}}'}
                />
              )}
              <ObjectField
                name="tools"
                editor={editor}
                label={t('工具声明', 'Tool definitions')}
                sample={'[{"type":"function", …}]'}
              />
              <small>
                {t(
                  '按所选协议填写工具数组。这里只发送声明，不执行工具。',
                  'Use the selected protocol’s tool array. Tools are never executed.',
                )}
              </small>
            </div>
          </details>
          <details className="mat-editor-section">
            <summary>
              {t('额外 JSON 参数', 'Extra JSON parameters')}
              {p.extra && ` · ${Object.keys(p.extra).length}`}
            </summary>
            <div className="mat-editor-list">
              <ObjectField
                name="extra"
                editor={editor}
                label={t('顶层参数', 'Top-level fields')}
                sample={protocol === 'dashscope' ? '{"parameters":{"top_p":0.9}}' : '{"top_p":0.9}'}
              />
              <small>
                {t(
                  '对象递归合并，数组整体替换。额外参数优先，请预览最终请求。',
                  'Objects merge recursively and arrays replace existing arrays. Preview the final request to inspect overrides.',
                )}
              </small>
            </div>
          </details>
          <Network editor={editor} />
        </>
      )}
      <div className="mat-editor-bar">
        <button type="button" onClick={editor.reset}>
          {t('恢复默认参数', 'Reset parameters')}
        </button>
        <span className="mat-editor-gap" />
        {!managed && (
          <button type="button" onClick={editor.onRaw}>
            {t('编辑原始请求体', 'Edit raw body')}
          </button>
        )}
      </div>
    </div>
  )
}

function RawBody({ editor }: { editor: AdvancedProps }) {
  const { d, t, invalid, change } = editor
  const text = d.raw!
  const original = React.useRef(text)
  const [confirm, setConfirm] = React.useState(false)
  const parsed = React.useMemo(() => parseJson(text), [text])
  const error = jsonIssue(text, 'raw', t, parsed)
  const stream = rawStream(d, parsed.value)
  useValidation('raw', error, invalid)
  const exit = () => change({ raw: undefined })
  return (
    <div className="mat-editor-list">
      <small>
        {d.model} · {t('流式', 'Streaming')}{' '}
        {stream === undefined ? '—' : stream ? t('开', 'on') : t('关', 'off')}
        {d.protocol === 'dashscope' && ' · X-DashScope-SSE'}
      </small>
      <TextEditor
        t={t}
        label={t('原始请求体', 'Raw body')}
        text={text}
        rows={14}
        error={error}
        fold
        change={(raw) => change({ raw })}
      />
      <small>
        {t(
          '当前仅发送此 JSON。切回表单将保留原有表单内容。',
          'Only this body will be sent. Your original form will be restored on exit.',
        )}
      </small>
      {confirm ? (
        <div className="mat-editor-bar" role="alert">
          <span>{t('丢弃原始请求的修改？', 'Discard changes to the raw body?')}</span>
          <button type="button" onClick={exit}>
            {t('丢弃并返回', 'Discard')}
          </button>
          <button type="button" onClick={() => setConfirm(false)}>
            {t('继续编辑', 'Keep editing')}
          </button>
        </div>
      ) : (
        <div className="mat-editor-bar">
          <button type="button" onClick={() => (original.current === text ? exit() : setConfirm(true))}>
            {t('返回表单', 'Back to form')}
          </button>
        </div>
      )}
    </div>
  )
}

export function Advanced(editor: AdvancedProps) {
  const { d, t } = editor
  if (d.raw !== undefined && !d.provider) return <RawBody editor={editor} />
  const { params: p } = d
  const on = t('开', 'on'),
    off = t('关', 'off')
  const thinking = p.effort || (p.thinking === 'on' ? on : p.thinking === 'off' ? off : t('默认', 'default'))
  const omit = omitDefaultTemperature(d)
  return (
    <details className="mat-editor-section mat-advanced">
      <summary>
        <strong>{t('高级参数', 'Advanced')}</strong>{' '}
        <small>
          {t('温度', 'Temp')} {omit ? t('自动省略', 'auto-omitted') : (p.temperature ?? '—')} ·{' '}
          {t('流式', 'Stream')} {p.stream ? on : off} · {t('思考', 'Reasoning')} {thinking}
        </small>
      </summary>
      {omit && (
        <small>
          {t(
            '当前模型或思考模式可能拒绝默认温度，已省略。重新填写即可强制发送。',
            'The model or reasoning mode may reject the preset temperature. Re-enter it to send explicitly.',
          )}
        </small>
      )}
      <Form editor={editor} />
    </details>
  )
}
