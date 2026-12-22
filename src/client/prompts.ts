import type { Draft, Prompt, Template } from '../shared/types.ts'
import { builtins, defaultUser, imagePrompt } from '../shared/defaults.ts'
import { edit, promptOnly } from './state.ts'

// Only `draft` crosses the host boundary. Each field has exactly one inactive slot.
interface PromptForm {
  draft: Draft
  otherUser?: string
  otherSystem?: string
  protectText: boolean
}

export function promptForm(draft: Draft, templateId?: string): PromptForm {
  return { draft, protectText: draft.userMode === 'text' && !!templateId && templateId !== 'builtin-ok' }
}

export function editPromptForm(form: PromptForm, patch: Partial<Draft>, en: boolean): PromptForm {
  const old = form.draft
  const draft = edit(old, patch)
  let { otherUser, otherSystem, protectText } = form
  if (draft.userMode !== old.userMode) {
    draft.user = patch.user ?? otherUser ?? defaultUser(draft.userMode, en, draft.images.length)
    otherUser = old.user
  }
  if (draft.systemMode !== old.systemMode) {
    draft.system = patch.system ?? otherSystem ?? (draft.systemMode === 'json' ? '{}' : '')
    otherSystem = old.system
  }
  if (draft.userMode === 'text' && patch.user !== undefined && !patch.images)
    protectText = patch.user !== defaultUser('text', en, draft.images.length)
  if (draft.userMode === 'json' && patch.images && !protectText && otherUser !== undefined)
    otherUser = imagePrompt(otherUser, old.images.length, draft.images.length, en)
  return { draft, otherUser, otherSystem, protectText }
}

export function templateGroups(saved: Template[], en: boolean) {
  const all = [...builtins(en), ...saved]
  return { all, text: all.filter((p) => p.userMode === 'text'), json: all.filter((p) => p.userMode === 'json') }
}
export function applyTemplate(form: PromptForm, tpl: Template, en: boolean) {
  // Built-ins are user examples. A personal template intentionally carries both prompts and their modes.
  const patch = tpl.id.startsWith('builtin-') ? { user: tpl.user, userMode: tpl.userMode } : promptOnly(tpl)
  const next = editPromptForm(form, { ...patch, raw: undefined }, en)
  if (tpl.userMode === 'text') next.protectText = tpl.id !== 'builtin-ok'
  return next
}
export function templateDraft(prompt: Prompt): Template {
  return { ...promptOnly(prompt), name: '', id: '' }
}
export function expectsOK(d: Draft, en: boolean) {
  return !d.images.length && d.raw === undefined && !d.system && d.user === defaultUser(d.userMode, en)
}
