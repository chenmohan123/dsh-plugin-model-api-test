import * as React from 'react'
import type { Mode, Template, Translate } from '../shared/types.ts'
import { Glyph } from './Console.tsx'
import { ToolbarMenu } from './ToolbarMenu.tsx'
import { templateSections } from './templateOptions.ts'

interface Props {
  t: Translate
  en: boolean
  mode: Mode
  saved: Template[]
  disabled: boolean
  savedName: string
  clearFeedback: () => void
  apply: (template: Template) => void
  show: (panel: 'save-template' | 'templates') => void
}

export function TemplateMenu({ t, en, mode, saved, disabled, savedName, clearFeedback, apply, show }: Props) {
  const id = React.useId()
  const sections = React.useMemo(() => templateSections(saved, mode, en), [saved, mode, en])
  const label = t('提示词模板', 'Prompt templates')
  const feedback = savedName ? t(`已保存模板：${savedName}`, `Saved template: ${savedName}`) : ''

  return (
    <ToolbarMenu
      label={label}
      disabled={disabled}
      onOpen={clearFeedback}
      feedback={feedback}
      layoutKey={sections}
      triggerClass="mat-templateTrigger"
      trigger={
        <>
          <span aria-live="polite">{feedback ? t('已保存', 'Saved') : t('模板', 'Templates')}</span>
          <Glyph name="caret" size={14} />
        </>
      }
    >
      {() => (
        <>
          <div className="mat-templateItems" role="none">
            {sections.map(({ kind, items }) => (
              <div key={kind} role="group" aria-labelledby={`${id}-${kind}`}>
                <div id={`${id}-${kind}`} className="mat-templateHeading">
                  {kind === 'builtins' ? t('内置模板', 'Built-in templates') : t('我的模板', 'My templates')}
                </div>
                {items.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    tabIndex={-1}
                    role="menuitem"
                    title={tpl.name}
                    onClick={() => apply(tpl)}
                  >
                    {tpl.name}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div
            role="group"
            aria-label={t('模板操作', 'Template actions')}
            className="mat-templateCommands"
            data-menu-footer=""
          >
            <button type="button" tabIndex={-1} role="menuitem" onClick={() => show('save-template')}>
              <Glyph name="plus" size={15} />
              {t('保存为模板…', 'Save as template…')}
            </button>
            <button type="button" tabIndex={-1} role="menuitem" onClick={() => show('templates')}>
              <Glyph name="settings" size={15} />
              {t('管理模板…', 'Manage templates…')}
            </button>
          </div>
        </>
      )}
    </ToolbarMenu>
  )
}
