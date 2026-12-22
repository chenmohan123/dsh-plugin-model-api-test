import type { Mode, Template } from '../shared/types.ts'
import { templateGroups } from './prompts.ts'

export function templateSections(saved: Template[], mode: Mode, en: boolean) {
  const items = templateGroups(saved, en)[mode]
  return [
    { kind: 'builtins', items: items.filter((item) => item.id.startsWith('builtin-')) },
    { kind: 'personal', items: items.filter((item) => !item.id.startsWith('builtin-')) },
  ].filter((section) => section.items.length)
}
