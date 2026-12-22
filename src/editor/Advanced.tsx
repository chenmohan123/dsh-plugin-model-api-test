import * as React from 'react'
import type { AdvancedProps, Draft, EditorProps, Params, Translate } from '../shared/types.ts'
import { parseNumeric, rawStream, validShape, type Shape } from './input.ts'
import { parseJson } from './json.ts'
import { TextEditor, useValidation } from './TextEditor.tsx'
import { omitDefaultTemperature, streamUsage } from '../protocols/encode/params.ts'
import { edit } from '../client/state.ts'
import { defaults } from '../shared/defaults.ts'
import {
  numericError,
  parameterPatches,
  parameterProblem,
  parameterValues,
  rawProblem,
  type Numeric,
} from './parameterDrawer.ts'
import css from './editor.css'

// Keep unfinished input local. An external replacement (e.g. clearing credentials
// on endpoint changes) must also discard its previous editable representation.
function useFieldText(value: unknown, display: (v: unknown) => string) {
  const [draft, set] = React.useState<{ source: unknown; text: string }>()
  if (draft && draft.source !== value) set(undefined)
  return [draft?.source === value && draft ? draft.text : display(value), set] as const
}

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
  const message = numericError(name, parseNumeric(text), t)
  useValidation(name, message ? `${label} · ${message}` : '', invalid)
  return (
    <label>
      {label}
      <input
        data-param={name}
        value={text}
        autoComplete="off"
        inputMode="decimal"
        aria-invalid={!!message}
        placeholder={placeholder || t('不发送', 'Omit')}
        onChange={(e) => {
          const text = e.currentTarget.value
          const next = parseNumeric(text)
          if (numericError(name, next, t)) return set({ text, source: value })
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
      field={name}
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
            data-param="listUrl"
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
                data-param="version"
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

function Form({ editor }: { editor: AdvancedProps }) {
  const { d, change, t, efforts } = editor
  const { params: p, protocol } = d
  const chat = protocol === 'chat',
    responses = protocol === 'responses',
    messages = protocol === 'messages'
  const managed = !!d.provider,
    defaultLabel = t('默认', 'Default')
  const lengths = React.useId(),
    levels = React.useId()
  const update = (patch: Partial<Params>) => change({ params: { ...p, ...patch } })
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
  return (
    <div className="mat-editor-list">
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
              <select
                data-param="effort"
                value={p.effort ?? ''}
                onChange={(e) => update({ effort: e.target.value || undefined })}
              >
                <option value="">{defaultLabel}</option>
                {efforts.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          )
        ) : (
          <>
            {((chat && p.stream) || typeof p.includeUsage === 'boolean') && (
              <label>
                {t('流式用量', 'Stream usage')}
                <select
                  data-param="includeUsage"
                  value={String(streamUsage(p))}
                  onChange={(e) => {
                    const value = e.target.value
                    update({ includeUsage: value === 'omit' ? 'omit' : value === 'false' ? false : undefined })
                  }}
                >
                  <option value="true">{t('请求用量', 'Include')}</option>
                  <option value="false">{t('关闭', 'Exclude')}</option>
                  <option value="omit">{t('不发送该字段', 'Omit field')}</option>
                </select>
              </label>
            )}
            <label>
              {t('长度字段', 'Length field')}
              <input
                data-param="maxField"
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
      {omitDefaultTemperature(d) && (
        <small>
          {t(
            '当前模型或思考模式可能拒绝默认温度，已省略。重新填写即可强制发送。',
            'The default temperature was omitted for compatibility. Re-enter it to send explicitly.',
          )}
        </small>
      )}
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
                data-param="thinking"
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
                data-param="effort"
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
                  data-param="format"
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
        </>
      )}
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

type Props = AdvancedProps & {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  allowRaw?: boolean
  rawError?: string
}

function focusField(el: HTMLDialogElement, name: string) {
  const field = el.querySelector<HTMLElement>(`[data-param="${name}"]`)
  if (!field) return
  const section = field.closest('details')
  if (section) section.open = true
  field.focus()
  field.scrollIntoView({ block: 'nearest' })
}

function ParameterDrawer({ editor, target, close }: { editor: Props; target: string; close: () => void }) {
  const { d, t } = editor
  const dialog = React.useRef<HTMLDialogElement>(null)
  const [base] = React.useState(d)
  const [draft, setDraft] = React.useState(d)
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [revision, reset] = React.useState(0)
  const [rawError, setRawError] = React.useState('')
  const field = Object.keys(errors)[0]
  const problem = field ? { field, message: errors[field] } : parameterProblem(draft, t)
  const local = {
    ...editor,
    d: draft,
    change(patch: Partial<Draft>) {
      setRawError('')
      setDraft((old) => edit(old, patch))
    },
    invalid(key: string, message: string) {
      setErrors((old) => {
        if ((old[key] ?? '') === message) return old
        const next = { ...old }
        if (message) next[key] = message
        else delete next[key]
        return next
      })
    },
  }
  React.useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    focusField(el, problem?.field ?? target)
    return () => el.close()
  }, [])
  function apply(raw: boolean) {
    if (problem) return focusField(dialog.current!, problem.field)
    const patches = parameterPatches(base, draft)
    if (raw) {
      const current = patches.reduce<Draft>(edit, d)
      const error = rawProblem(current, editor.rawError)
      if (error) return setRawError(error)
      editor.onRaw(current)
    } else {
      for (const patch of patches) editor.change(patch)
    }
    close()
  }
  const title = t('请求参数', 'Request parameters')
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      className="mat-param-drawer"
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        close()
      }}
    >
      <div className="mat-editor-bar mat-param-head">
        <strong>{title}</strong>
        <span className="mat-editor-gap" />
        <button
          type="button"
          onClick={() => {
            const { params, timeout } = defaults()
            local.change({ params, timeout })
            reset((r) => r + 1)
          }}
        >
          {t('恢复默认参数', 'Reset parameters')}
        </button>
        <button type="button" aria-label={t('关闭', 'Close')} title={t('关闭', 'Close')} onClick={close}>
          ×
        </button>
      </div>
      <div className="mat-param-content">
        <Form editor={local} key={revision} />
        {!d.provider && <Network editor={local} />}
      </div>
      <div className="mat-param-foot">
        {problem ? (
          <button
            type="button"
            className="mat-editor-error"
            onClick={() => focusField(dialog.current!, problem.field)}
          >
            {problem.message} ↗
          </button>
        ) : (
          rawError && (
            <small className="mat-editor-error" role="alert">
              {rawError}
            </small>
          )
        )}
        <div className="mat-editor-bar">
          {!d.provider && editor.allowRaw !== false && (
            <button type="button" onClick={() => apply(true)}>
              {t('应用并编辑原始请求体', 'Apply & edit raw body')}
            </button>
          )}
          <span className="mat-editor-gap" />
          <button type="button" onClick={close}>
            {t('取消', 'Cancel')}
          </button>
          <button type="button" className="primary" onClick={() => apply(false)}>
            {t('应用', 'Apply')}
          </button>
        </div>
      </div>
    </dialog>
  )
}

function ParameterStrip({ editor }: { editor: Props }) {
  const { d, t } = editor
  const [localOpen, setOpen] = React.useState(false)
  const open = editor.open ?? localOpen
  const [target, setTarget] = React.useState('temperature')
  const problem = parameterProblem(d, t)
  useValidation('parameterIssue', problem?.message ?? '', editor.invalid)
  const values = parameterValues(d, t)
  const fields = [
    ['temperature', t('温度', 'Temp')],
    ['maxTokens', t('最大输出', 'Max output')],
    [d.provider ? 'effort' : 'thinking', t('思考', 'Reasoning')],
    ['timeout', t('超时', 'Timeout')],
  ]
  function toggle(open: boolean, name = 'temperature') {
    setTarget(name)
    if (editor.open === undefined) setOpen(open)
    editor.onOpenChange?.(open)
  }
  return (
    <div className="mat-advanced">
      <div className="mat-param-strip">
        {fields.map(([name, label], i) => (
          <button
            key={name}
            type="button"
            aria-haspopup="dialog"
            title={`${label} · ${values[i]}`}
            onClick={() => toggle(true, name)}
          >
            {label} <b>{values[i]}</b>
          </button>
        ))}
        {problem && (
          <button
            type="button"
            className="mat-editor-error"
            aria-haspopup="dialog"
            onClick={() => toggle(true, problem.field)}
          >
            {problem.message} ↗
          </button>
        )}
      </div>
      {open && <ParameterDrawer editor={editor} target={target} close={() => toggle(false)} />}
    </div>
  )
}

export function Advanced(editor: Props) {
  return (
    <>
      <style>{css}</style>
      {editor.d.raw !== undefined && !editor.d.provider ? (
        <RawBody editor={editor} />
      ) : (
        <ParameterStrip editor={editor} />
      )}
    </>
  )
}
