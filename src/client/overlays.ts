import type { Draft, Library, LibraryAction, ModelInfo, Translate } from '../shared/types.ts'
import { defaults } from '../shared/defaults.ts'
import { savedDraft } from '../shared/jobs.ts'
import { sameMetadataTarget } from '../shared/connection.ts'
import { privateHeader } from '../shared/credentials.ts'
import { hasModelDetails, normalizeWindows } from '../shared/contextWindow.ts'
import { configDraft, refreshDraft } from './state.ts'
import { connectionLabel, displayName, modelLabel } from './sources.ts'

export type DetailStatus = 'current' | 'loading' | 'previous' | 'missing' | 'failed'
export interface DetailResult {
  info?: ModelInfo
  status: DetailStatus
  cached?: ReadonlySet<keyof ModelInfo>
}
export interface SourceBadge {
  label: string
  hint: string
}

export function savedTarget(d: Draft, lib: Library) {
  const saved = lib.models.find((m) => m.id === d.modelId)
  if (
    !saved ||
    saved.model !== d.model.trim() ||
    saved.provider !== d.provider ||
    saved.connectionId !== d.connectionId
  )
    return
  if (!d.provider) {
    const connection = lib.connections.find((c) => c.id === d.connectionId)
    if (!connection || !sameMetadataTarget(d, connection)) return
    // Temporary credentials may select another tenant even when the URL is identical.
    if (
      d.key.trim() ||
      connection.hasKey !== !!d.stored ||
      Object.entries(d.headers).some(([name, value]) => privateHeader(name, value))
    )
      return
  }
  return saved
}

export function savedMetadata(d: Draft, lib: Library) {
  const saved = savedTarget(d, lib)
  if (saved?.info && saved.info.id === saved.model) return normalizeWindows(saved.info)
}

export function knownMetadata(
  d: Draft,
  lib: Library,
  lookup: DetailResult | undefined,
  models: ModelInfo[],
  catalog: ModelInfo[],
) {
  // An empty lookup must not block a subsequent list fetch for the same target.
  if (lookup?.info && hasModelDetails(lookup.info)) return lookup.info
  const saved = savedMetadata(d, lib)
  const listed = d.provider
    ? catalog.find((m) => m.provider === d.provider && m.id === d.model)
    : models.find((m) => m.id === d.model.trim())
  return detailResult(saved, listed).info
}

export function listMatch(previous: ModelInfo | undefined, models: ModelInfo[], id: string) {
  const found = models.find((m) => m.id === id.trim())
  return found ? detailResult(previous, { ...found, source: 'catalog' }) : undefined
}

export function detailResult(previous?: ModelInfo, fresh?: ModelInfo): DetailResult {
  if (previous) previous = normalizeWindows(previous)
  if (fresh) fresh = normalizeWindows(fresh)
  if (!fresh)
    return previous && hasModelDetails(previous)
      ? { info: previous, status: 'previous' }
      : { status: 'missing' }
  if (!previous || previous.id !== fresh.id) return { info: fresh, status: 'current' }
  // Sparse list entries often contain only the ID. Keep known values, but respect explicit false.
  const info = { ...fresh }
  const cached = new Set<keyof ModelInfo>()
  for (const field of Object.keys(previous) as (keyof ModelInfo)[]) {
    if (field === 'source' || field === 'id' || field === 'manualContext') continue
    if (previous[field] == null || fresh[field] != null) continue
    if (field === 'efforts' && fresh.thinking === false) continue
    Object.assign(info, { [field]: previous[field] })
    if (field !== 'localContext') cached.add(field)
  }
  return { info, status: 'current', cached }
}

export function modelDetails(
  info: ModelInfo,
  t: Translate,
  status: DetailStatus = 'current',
  cached?: DetailResult['cached'],
) {
  info = normalizeWindows(info)
  const id = displayName(info.id)
  const title = displayName(info.name || '') || id
  const subtitle = id && id !== title ? id : undefined
  const previous = status !== 'current'
  const source = info.source?.trim()
  function badge(field: keyof ModelInfo): SourceBadge | undefined {
    if (field === 'source') return
    if (previous || cached?.has(field))
      return {
        label: t('缓存', 'Cached'),
        hint: t(
          '沿用此前查询或保存的值，并非本次返回。',
          'Previously retrieved or saved, not returned by the current lookup.',
        ),
      }
    if (source === 'catalog')
      return {
        label: t('列表', 'List'),
        hint: t('本次从模型列表获取。', 'Returned by the model list in this lookup.'),
      }
  }
  const rows: [keyof ModelInfo, string][] = [
    ['source', t('来源', 'Source')],
    ['context', t('服务端上下文窗口', 'Server context window')],
    ['maxInput', t('最大输入', 'Max input')],
    ['maxOutput', t('最大输出', 'Max output')],
    ['vision', t('图片', 'Images')],
    ['thinking', t('思考', 'Reasoning')],
    ['efforts', t('思考档位', 'Effort')],
    ['tools', t('工具调用', 'Tool calls')],
    ['structured', t('结构化输出', 'Structured output')],
    ['price', t('价格', 'Pricing')],
  ]
  if (info.maxPositionEmbeddings !== undefined)
    rows.push([
      'maxPositionEmbeddings',
      t('位置编码长度（非上下文上限）', 'Position embeddings (not a context limit)'),
    ])
  const known: [string, string, SourceBadge?][] = []
  const missing: string[] = []
  let headerRows = 0
  for (const [field, label] of rows) {
    const value = info[field]
    let text: string | undefined
    if (field === 'source') {
      if (previous) text = hasModelDetails(info) ? t('已有资料', 'Previous metadata') : undefined
      else if (source === 'catalog') text = t('模型列表', 'Model list')
      else text = source?.toLowerCase() === 'api' ? 'API' : source
    } else if (typeof value === 'number' && Number.isFinite(value)) text = value.toLocaleString('en-US')
    else if (typeof value === 'boolean') text = value ? t('支持', 'Yes') : t('不支持', 'No')
    else if (Array.isArray(value))
      text = value
        .map((v) => v.trim())
        .filter(Boolean)
        .join(' · ')
    else if (typeof value === 'string') text = value.trim()
    if (!text) {
      if (field !== 'context') missing.push(label)
      continue
    }
    const tag = badge(field)
    known.push(tag ? [label, text, tag] : [label, text])
    if (field === 'source' || field === 'context') headerRows++
  }
  const notice =
    status === 'previous'
      ? t(
          '未获取到最新资料，以下为已有资料。本次查询不影响测试结果。',
          'No new metadata was available. Showing previous metadata. Test results are unchanged.',
        )
      : status === 'missing'
        ? t(
            '未获取到该模型的详细资料。模型是否可用，请以实际测试结果为准。',
            'No model metadata was available. Use a test result to check availability.',
          )
        : undefined
  return {
    title,
    subtitle,
    titleBadge: subtitle ? badge('name') : undefined,
    known,
    headerRows,
    missing,
    notice,
    server: info.context,
    local: info.localContext,
  }
}

export function modelAction(d: Draft, lib: Library, id: string, kind: 'use' | 'edit' | 'duplicate') {
  // Duplicate still needs the source id for metadata; prepareSave detaches it on submission.
  return { kind, draft: savedDraft(kind === 'use' ? d : defaults(), lib, id) }
}

export function afterModelEdit(d: Draft, next: Library, id: string | undefined, en: boolean) {
  const edited = id && next.models.find((m) => m.id === id)
  if (!edited) return refreshDraft(d, next, en)
  const active = edited.id === d.modelId
  const shared = d.connectionId && d.connectionId === edited.connectionId
  if (!active && !shared) return refreshDraft(d, next, en)

  // Only the edited model may adopt its new version. A shared credential change also affects peers.
  const draft = active ? { ...d, modelVersion: edited.recordVersion } : d
  const connection = next.connections.find((c) => c.id === edited.connectionId)
  if (!connection || (d.connectionId === connection.id && d.connectionVersion === connection.recordVersion))
    return refreshDraft(draft, next, en)

  // Keep the test's actual destination and settings. Invalidate credentials on any binding change.
  return refreshDraft(
    {
      ...draft,
      connectionId: connection.id,
      connectionVersion: connection.recordVersion,
      stored: false,
      key: '',
      headers: configDraft(d, false).headers,
    },
    next,
    en,
  )
}

export function defaultPreference(
  lib: Library,
  id: string,
  kind: 'model' | 'template',
): Extract<LibraryAction, { op: 'defaults' }> {
  const value = (s?: string) => (s === id ? undefined : id)
  return {
    op: 'defaults',
    revision: lib.revision,
    model: kind === 'model' ? value(lib.defaultModel) : lib.defaultModel,
    template: kind === 'template' ? value(lib.defaultTemplate) : lib.defaultTemplate,
  }
}

export function removalLabel(lib: Library, kind: 'models' | 'connections' | 'templates', id: string) {
  if (kind === 'models') {
    const m = lib.models.find((item) => item.id === id)
    return m ? modelLabel(m, lib) : ''
  }
  if (kind === 'connections') {
    const c = lib.connections.find((item) => item.id === id)
    return c ? connectionLabel(c, lib) : ''
  }
  return displayName(lib.templates.find((item) => item.id === id)?.name ?? '')
}
