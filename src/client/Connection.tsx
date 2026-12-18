import * as React from 'react'
import { inferProtocol } from '../protocols/request.ts'
import { saveAddress } from './save.ts'
import { defaults } from '../shared/defaults.ts'
import { promptOnly, protocols, resolveTarget } from './state.ts'
import { currentSource, displayName } from './sources.ts'
import { ModelPicker } from './ModelPicker.tsx'
import type { Draft, ModelInfo, Protocol, Translate, Library } from '../shared/types.ts'

interface Props {
  t: Translate
  d: Draft
  lib: Library
  catalog: ModelInfo[]
  models: ModelInfo[]
  waiting: boolean
  load: (d: Draft) => void
  change: (patch: Partial<Draft>) => void
  save: () => void
  discover: (detail: boolean) => void
  cancel: () => void
  probe: () => void
}
export function ConnectionBar({
  t,
  d,
  lib,
  catalog,
  models,
  waiting,
  load,
  change,
  save,
  discover,
  cancel,
  probe,
}: Props) {
  const [visible, setVisible] = React.useState(false),
    [expanded, setExpanded] = React.useState(false)
  const [manual, setManual] = React.useState(false)
  const listId = React.useId()
  const info = lib.models.find((m) => m.id === d.modelId)
  const { id: selected, source, count } = currentSource(d, lib)
  const sharedDraft = !!d.connectionId && !d.modelId
  const summary = !!d.provider || (!!info && !expanded)
  const reset = () => ({ ...defaults(), ...promptOnly(d), images: d.images })
  const pick = (id: string) => {
    setManual(false)
    setExpanded(false)
    setVisible(false)
    load(id ? resolveTarget(id, d, lib, catalog) : reset())
  }
  const preset = (id: string) => {
    const presets: Record<string, [Protocol, string]> = {
      openai: ['chat', 'https://api.openai.com/v1'],
      responses: ['responses', 'https://api.openai.com/v1'],
      anthropic: ['messages', 'https://api.anthropic.com'],
      dashscope: ['dashscope', 'https://dashscope.aliyuncs.com/api/v1'],
      bailian: ['chat', 'https://dashscope.aliyuncs.com/compatible-mode/v1'],
      local: ['chat', 'http://localhost:11434/v1'],
    }
    if (!presets[id]) return
    const [protocol, url] = presets[id]
    setManual(true)
    setExpanded(true)
    setVisible(false)
    load({ ...reset(), protocol, url })
  }
  const hint =
    d.protocol === 'messages'
      ? 'https://api.anthropic.com'
      : d.protocol === 'dashscope'
        ? 'https://dashscope.aliyuncs.com/api/v1'
        : 'https://example.com/v1'
  const inferred = inferProtocol(d.url)
  return (
    <section className="mat-card mat-connection">
      <div className="mat-line mat-sourceRow">
        <ModelPicker t={t} lib={lib} catalog={catalog} model={d.model} selected={selected} pick={pick} />
        {d.provider ? (
          <button onClick={() => load({ ...reset(), model: d.model })}>
            {t('转为直连草稿', 'Use direct API')}
          </button>
        ) : info ? (
          <button onClick={() => setExpanded(!expanded)}>
            {expanded ? t('收起', 'Collapse') : t('编辑连接', 'Edit connection')}
          </button>
        ) : (
          <select
            className="mat-fit"
            aria-label={t('服务商预设', 'Presets')}
            value=""
            onChange={(e) => preset(e.target.value)}
          >
            <option value="">{t('服务商预设', 'Presets')}</option>
            <option value="openai">OpenAI Chat</option>
            <option value="responses">OpenAI Responses</option>
            <option value="anthropic">Anthropic</option>
            <option value="dashscope">{t('百炼原生 · 北京', 'DashScope · Beijing')}</option>
            <option value="bailian">{t('百炼兼容 · 北京', 'Bailian Chat · Beijing')}</option>
            <option value="local">Ollama · localhost</option>
          </select>
        )}
        <button onClick={save}>{t('保存模型', 'Save model')}</button>
      </div>
      {(source || summary || sharedDraft) && (
        <div className="mat-line">
          <div className="mat-route">
            <strong>{source}</strong>
            {count !== undefined && (
              <small className="mat-routeCount">
                {t(`关联 ${count} 个模型`, `${count} linked ${count === 1 ? 'model' : 'models'}`)}
              </small>
            )}
            {summary && <small>{displayName(d.model)}</small>}
            {!d.provider && <small>{saveAddress(d.url, d)}</small>}
          </div>
          {sharedDraft && (
            <button onClick={() => pick('')}>{t('切换到临时连接', 'Use temporary connection')}</button>
          )}
          {summary && (
            <div className="mat-actions">
              <button onClick={() => discover(true)}>{t('模型信息', 'Model info')}</button>
              <button onClick={probe}>{t('验证能力', 'Probe')}</button>
            </div>
          )}
        </div>
      )}
      {!summary && (
        <>
          <div className="mat-fields">
            <label>
              {t('协议', 'Protocol')}
              <select
                value={d.protocol}
                onChange={(e) => {
                  setManual(true)
                  change({ protocol: e.target.value as Protocol })
                }}
              >
                {Object.entries(protocols).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('接口地址', 'Endpoint URL')}
              <input
                autoFocus
                autoCapitalize="none"
                spellCheck={false}
                placeholder={hint}
                value={d.url}
                onChange={(e) => {
                  const url = e.target.value.trim()
                  change({ url, ...(!manual ? { protocol: inferProtocol(url) ?? d.protocol } : {}) })
                }}
              />
            </label>
          </div>
          {inferred && inferred !== d.protocol && (
            <div className="mat-error">
              {t('路径与协议不一致，请检查', 'Check the endpoint protocol')} · {protocols[inferred]}
            </div>
          )}
          {d.url.startsWith('http:') && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])([/:]|$)/i.test(d.url) && (
            <small className="mat-warn">
              {t('此连接使用明文 HTTP。', 'This connection uses unencrypted HTTP.')}
            </small>
          )}
          <div className="mat-fields">
            <label>
              API Key{' '}
              <span className="mat-hint">{d.stored ? t('已保存', 'Saved') : t('可选', 'Optional')}</span>
              <div className="mat-inputAction">
                <input
                  autoComplete="new-password"
                  type={visible ? 'text' : 'password'}
                  value={d.key}
                  onBlur={() => setVisible(false)}
                  onChange={(e) => change({ key: e.target.value })}
                  placeholder={d.stored ? '••••••••' : t('免密可留空', 'Optional')}
                />
                <button onMouseDown={(e) => e.preventDefault()} onClick={() => setVisible(!visible)}>
                  {visible ? t('隐藏', 'Hide') : t('显示', 'Show')}
                </button>
              </div>
            </label>
            <label>
              {t('模型名称', 'Model ID')}
              <div className="mat-inputAction">
                <input
                  list={listId}
                  value={d.model}
                  spellCheck={false}
                  placeholder={t('手动输入或从列表选择', 'Type or pick a model')}
                  onChange={(e) => change({ model: e.target.value })}
                />
                <datalist id={listId}>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </datalist>
                <button onClick={() => (waiting ? cancel() : discover(false))}>
                  {waiting ? t('取消', 'Cancel') : t('获取模型', 'List models')}
                </button>
              </div>
            </label>
          </div>
          <div className="mat-actions">
            <small className="mat-clip">
              {d.protocol === 'messages'
                ? `max_tokens · ${d.params.maxTokens ?? 1024}`
                : (!source && saveAddress(d.url, d)) ||
                  t('支持基础地址或完整调用地址', 'Base URL or full endpoint')}
            </small>
            <span className="mat-spacer" />
            <button onClick={() => discover(true)} disabled={!d.model || waiting}>
              {t('模型信息', 'Model info')}
            </button>
            <button onClick={probe} disabled={!d.model}>
              {t('验证能力', 'Probe')}
            </button>
          </div>
        </>
      )}
    </section>
  )
}
