import type { Draft, Translate } from '../shared/types.ts'
import { manualDraft } from './consoleState.ts'
import { saveAddress } from './save.ts'
import { generationEndpoint, inferProtocol } from '../protocols/encode/endpoint.ts'
import { rawBody, checkRawInput } from '../protocols/encode/input.ts'
import { displayName } from './sources.ts'
import { containsCredential } from '../shared/credentials.ts'
export const presets = {
  openai: { protocol: 'chat', url: 'https://api.openai.com/v1' },
  responses: { protocol: 'responses', url: 'https://api.openai.com/v1' },
  anthropic: { protocol: 'messages', url: 'https://api.anthropic.com' },
  dashscope: { protocol: 'dashscope', url: 'https://dashscope.aliyuncs.com/api/v1' },
  bailian: { protocol: 'chat', url: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
  local: { protocol: 'chat', url: 'http://localhost:11434/v1' },
} as const
export type PresetId = keyof typeof presets
export function presetDraft(d: Draft, id: PresetId): Draft {
  return { ...manualDraft(d), ...presets[id] }
}
export function modelActionHint(d: Pick<Draft, 'provider' | 'model' | 'url'>, waiting: boolean, t: Translate) {
  if (waiting) return t('正在获取模型信息…', 'Fetching model information…')
  const needsUrl = !d.provider && !d.url.trim()
  if (!d.model.trim())
    return needsUrl
      ? t('请先填写接口地址和模型 ID', 'Enter an endpoint URL and model ID first.')
      : t('请先填写模型 ID', 'Enter a model ID first.')
  return needsUrl ? t('请先填写接口地址', 'Enter an endpoint URL first.') : ''
}
export const presetSelected = (d: Draft) =>
  !d.connectionId && Object.values(presets).some((p) => p.url === d.url && p.protocol === d.protocol)
export const urlPatch = (d: Draft, value: string, manual: boolean) => ({
  url: value.trim(),
  protocol: manual ? d.protocol : (inferProtocol(value) ?? d.protocol),
})

export function routeSummary(d: Draft) {
  if (d.provider) return { method: 'DSH', address: displayName(d.model) }
  try {
    const images =
      d.protocol === 'dashscope' && d.raw !== undefined
        ? checkRawInput(d.protocol, rawBody(d.raw))
        : !!d.images.length
    const { url } = generationEndpoint(d, images)
    if (!containsCredential(new URL(url).host)) return { method: 'POST', address: saveAddress(url, d) }
  } catch {
    /* Incomplete drafts have no resolved endpoint. */
  }
}

export function insecureHttp(url: string) {
  return /^http:/i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])([/:]|$)/i.test(url)
}
