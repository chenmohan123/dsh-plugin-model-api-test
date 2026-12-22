import * as React from 'react'
import { inferProtocol } from '../protocols/request.ts'
import { connectionDraft } from '../shared/jobs.ts'
import {
  routeSummary,
  insecureHttp,
  presetSelected,
  presetDraft,
  modelActionHint,
  urlPatch,
  type PresetId,
} from './routeSummary.ts'
import { manualDraft } from './consoleState.ts'
import { protocols } from './state.ts'
import { modelHeading } from './sources.ts'
import { ModelPicker } from './ModelPicker.tsx'
import type { ContextBadge } from './contextWindow.ts'
import { ToolbarMenu } from './ToolbarMenu.tsx'
import { Glyph } from './Console.tsx'
import type { Draft, ModelInfo, Protocol, Translate, Library } from '../shared/types.ts'

interface Props {
  t: Translate
  d: Draft
  lib: Library
  catalog: ModelInfo[]
  models: ModelInfo[]
  capacity?: ContextBadge
  openModels?: () => void
  waiting: boolean
  busy?: boolean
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
  capacity,
  openModels,
  waiting,
  busy,
  load,
  change,
  save,
  discover,
  cancel,
  probe,
}: Props) {
  const [visible, setVisible] = React.useState(false),
    [expanded, setExpanded] = React.useState(false)
  const [manual, setManual] = React.useState(() => presetSelected(d))
  const listId = React.useId()
  const { id: selected, source, name, saved } = modelHeading(d, lib, catalog, t)
  const connection = lib.connections.find((c) => c.id === d.connectionId)
  const route = React.useMemo(() => routeSummary(d), [d])
  const title = d.provider
    ? t('模型信息', 'Model info')
    : expanded
      ? t('收起', 'Collapse')
      : t('编辑连接', 'Edit connection')
  const saveTitle = t('保存模型', 'Save model')
  const more = t('更多操作', 'More actions')
  const actionHint = modelActionHint(d, waiting, t)
  const presetLabels: Record<PresetId, string> = {
    openai: 'OpenAI Chat',
    responses: 'OpenAI Responses',
    anthropic: 'Anthropic',
    dashscope: t('百炼原生 · 北京', 'DashScope · Beijing'),
    bailian: t('百炼兼容 · 北京', 'Bailian Chat · Beijing'),
    local: 'Ollama · localhost',
  }
  const summary = !!d.provider || (saved && !expanded)
  const preset = (id: PresetId) => {
    setManual(true)
    setExpanded(true)
    setVisible(false)
    load(presetDraft(d, id))
  }
  const hint =
    d.protocol === 'messages'
      ? 'https://api.anthropic.com'
      : d.protocol === 'dashscope'
        ? 'https://dashscope.aliyuncs.com/api/v1'
        : 'https://example.com/v1'
  const inferred = inferProtocol(d.url)
  return (
    <fieldset disabled={busy} className="mat-connection">
      <div className="mat-line mat-sourceRow">
        <ModelPicker
          busy={busy}
          subtitle={[source, !d.provider && source && protocols[d.protocol]].filter(Boolean).join(' · ')}
          t={t}
          name={name}
          capacity={capacity}
          open={openModels}
        />
        {d.provider || saved ? (
          <button
            title={title}
            aria-label={title}
            className="mat-routeIcon"
            disabled={!!d.provider && !!actionHint}
            onClick={() => (d.provider ? discover(true) : setExpanded(!expanded))}
          >
            <Icon
              path={
                d.provider
                  ? 'M12 16v-5m0-3v-1M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0'
                  : expanded
                    ? 'm5 15 7-7 7 7'
                    : 'M4 20l5-1L21 7l-4-4L5 15zM14 6l4 4'
              }
            />
          </button>
        ) : (
          <ToolbarMenu
            label={t('服务商预设', 'Presets')}
            triggerClass="mat-presets"
            trigger={
              <>
                {t('预设', 'Presets')}
                <Glyph name="caret" size={14} />
              </>
            }
            align="end"
            disabled={busy}
          >
            {(Object.keys(presetLabels) as PresetId[]).map((id) => (
              <button key={id} type="button" role="menuitem" tabIndex={-1} onClick={() => preset(id)}>
                <Glyph name={id === 'local' ? 'server' : 'cloud'} />
                {presetLabels[id]}
              </button>
            ))}
          </ToolbarMenu>
        )}
        <button className="mat-routeIcon" onClick={save} title={saveTitle} aria-label={saveTitle}>
          <Icon path="M4 3h12l5 5v13H4zM8 3v6h8V3M8 21v-8h9v8" />
        </button>
        <ToolbarMenu
          label={more}
          triggerClass="mat-routeIcon mat-more"
          trigger={<Glyph name="more" size={18} />}
          align="end"
          disabled={busy}
          hint={actionHint}
          layoutKey={selected}
        >
          <div role="group" aria-label={t('模型操作', 'Model actions')}>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={!!actionHint}
              onClick={() => discover(true)}
            >
              <Glyph name="info" />
              {t('模型信息', 'Model info')}
            </button>
            <button type="button" role="menuitem" tabIndex={-1} disabled={!!actionHint} onClick={probe}>
              <Glyph name="verify" />
              {t('验证能力', 'Probe')}
            </button>
          </div>
          {(connection || d.provider || selected !== '') && (
            <div role="group" aria-label={t('连接操作', 'Connection actions')}>
              {connection && (
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => load(connectionDraft(d, lib, connection))}
                >
                  <Glyph name="plus" />
                  {t('在此连接上添加模型', 'Add model on this connection')}
                </button>
              )}
              {d.provider && (
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => load({ ...manualDraft(d), model: d.model })}
                >
                  <Glyph name="code" />
                  {t('转为直连草稿', 'Use direct API')}
                </button>
              )}
              {selected !== '' && (
                <button type="button" role="menuitem" tabIndex={-1} onClick={() => load(manualDraft(d))}>
                  <Glyph name="switch" />
                  {t('切换到临时连接', 'Use temporary connection')}
                </button>
              )}
            </div>
          )}
        </ToolbarMenu>
      </div>
      {(summary || connection) && (
        <div className="mat-route">
          {route && <b>{route.method}</b>}
          <code title={route?.address}>
            {route?.address ?? t('请检查连接或请求', 'Check connection or request')}
          </code>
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
                  change(urlPatch(d, url, manual))
                }}
              />
            </label>
          </div>
          {inferred && inferred !== d.protocol && (
            <div className="mat-error">
              {t('路径与协议不一致，请检查', 'Check the endpoint protocol')} · {protocols[inferred]}
            </div>
          )}
          {insecureHttp(d.url) && (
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
              {t('模型 ID', 'Model ID')}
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
          {!connection && route && <small>POST {route.address}</small>}
        </>
      )}
    </fieldset>
  )
}
function Icon({ path }: { path: string }) {
  return (
    <svg
      aria-hidden="true"
      width="17"
      height="17"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      <path d={path} />
    </svg>
  )
}
