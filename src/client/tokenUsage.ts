import type { stats } from '../shared/jobs.ts'
import type { Translate, Usage } from '../shared/types.ts'

export type TokenSource = { usage: Usage; coverage?: ReturnType<typeof stats>['coverage'] }
const numbers = new Intl.NumberFormat('en-US')

// Keep the same field order in the statistics tab and in the compact breakdown.
export function tokenUsage(source: TokenSource | undefined, t: Translate) {
  function field(key: keyof Usage, label: string) {
    const count = source?.usage[key]
    const value = count != null && Number.isSafeInteger(count) && count >= 0 ? numbers.format(count) : undefined
    const coverage = source?.coverage
    const n = coverage?.reported[key]
    const partial =
      coverage && n != null && n < coverage.samples
        ? t(`仅 ${n}/${coverage.samples} 次`, `${n}/${coverage.samples} runs`)
        : undefined
    return { key, label, value, partial }
  }
  const input = field('input', t('输入', 'Input'))
  const output = field('output', t('输出', 'Output'))
  const total = field('total', t('总用量', 'Total tokens'))
  const details = [
    input,
    field('cached', t('缓存命中', 'Cache read')),
    field('cacheWrite', t('缓存写入', 'Cache write')),
    output,
    field('reasoning', t('其中思考', 'Reasoning')),
    total,
  ]
  const totalOnly = input.value == null && output.value == null && total.value != null
  const statistics = details.map(({ key, label, value, partial }): [string, string] => {
    const name = key === 'input' || key === 'output' ? t(`${label} Token`, `${label} tokens`) : label
    return [name, partial && value != null ? `${value} (${partial})` : (value ?? '—')]
  })
  const summary = totalOnly ? [{ ...total, label: 'Tokens' }] : [input, output]
  return {
    details,
    summary,
    cells: summary.map((item) => ({ ...item, colSpan: totalOnly ? 2 : 1 })),
    reported: details.filter((item) => item.value != null),
    statistics,
  }
}
