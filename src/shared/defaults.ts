import type { Draft, Template } from './types.ts'

export function imagePrompt(text: string, before: number, after: number, en: boolean): string {
  const prompt = (count: number) =>
    count > 1
      ? en
        ? 'Describe each image in order.'
        : '请按顺序描述每张图片。'
      : count === 1
        ? en
          ? 'Describe this image in one sentence.'
          : '请用一句话描述这张图片。'
        : en
          ? 'Reply with OK only.'
          : '请只回复 OK'
  return text === prompt(before) ? prompt(after) : text
}

export function defaults(en = false): Draft {
  return {
    protocol: 'chat',
    url: '',
    headers: {},
    timeout: 120,
    model: '',
    key: '',
    system: '',
    user: en ? 'Reply with OK only.' : '请只回复 OK',
    userMode: 'text',
    systemMode: 'text',
    params: { temperature: 0, stream: true },
    images: [],
  }
}

export function builtins(en: boolean): Template[] {
  return [
    ['ok', en ? 'Connectivity' : '连通性', defaults(en).user],
    ['zh', en ? 'Chinese' : '中文', '请用一句中文介绍你能做的事情。'],
    [
      'json',
      'JSON',
      en
        ? 'Reply with one JSON object with a boolean field ok set to true.'
        : '请只返回一个 JSON 对象，其中布尔字段 ok 的值为 true。',
    ],
    [
      'math',
      en ? 'Reasoning' : '推理',
      en ? 'Which is larger, 9.11 or 9.9? Explain briefly.' : '9.11 和 9.9 哪个更大？请简述依据。',
    ],
    ['image', en ? 'Image description' : '图片描述', imagePrompt(defaults(en).user, 0, 1, en)],
  ].map(([id, name, user]) => ({
    id: `builtin-${id}`,
    name,
    user,
    system: '',
    systemMode: 'text',
    userMode: 'text',
  }))
}
