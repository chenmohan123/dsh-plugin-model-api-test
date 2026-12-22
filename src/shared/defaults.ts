import type { Draft, Mode, Template } from './types.ts'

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

export function defaultUser(mode: Mode, en: boolean, imageCount = 0) {
  const instruction = en ? 'Reply with OK only.' : '请只回复 OK'
  return mode === 'json'
    ? JSON.stringify({ instruction }, null, 2)
    : imagePrompt(instruction, 0, imageCount, en)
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
    user: defaultUser('text', en),
    userMode: 'text',
    systemMode: 'text',
    params: { temperature: 0, stream: true },
    images: [],
  }
}

export function builtins(en: boolean): Template[] {
  const sample = (id: string, name: string, user: string, userMode: Mode = 'text'): Template => ({
    id: `builtin-${id}`,
    name,
    user,
    userMode,
    system: '',
    systemMode: 'text',
  })
  const structured = (id: string, name: string, data: object) =>
    sample(id, name, JSON.stringify(data, null, 2), 'json')
  const connectivity = en ? 'Connectivity' : '连通性测试'
  return [
    sample('ok', connectivity, defaultUser('text', en)),
    sample('zh', en ? 'Chinese Q&A' : '中文问答', '请用一句中文介绍你能做的事情。'),
    // This ID is already used by saved defaults: it requests JSON output, not a JSON input.
    sample(
      'json',
      en ? 'JSON output test' : 'JSON 输出测试',
      en
        ? 'Reply with one JSON object with a boolean field ok set to true.'
        : '请只返回一个 JSON 对象，其中布尔字段 ok 的值为 true。',
    ),
    sample(
      'math',
      en ? 'Math reasoning' : '数学推理',
      en ? 'Which is larger, 9.11 or 9.9? Explain briefly.' : '9.11 和 9.9 哪个更大？请简述依据。',
    ),
    sample('image', en ? 'Image description' : '图片描述', defaultUser('text', en, 1)),
    sample('json-ok', connectivity, defaultUser('json', en), 'json'),
    structured('json-translate', en ? 'Structured input' : '结构化输入', {
      task: en ? 'Translate' : '翻译',
      input: 'Hello World',
      target_language: en ? 'Chinese' : '中文',
    }),
    structured('json-extract', en ? 'Information extraction' : '信息提取', {
      task: en ? 'Extract personal information' : '提取个人信息',
      input: en
        ? 'Alex is 28 and works as a software developer in Shanghai.'
        : '张三今年28岁，在上海从事软件开发工作。',
      fields: en ? ['name', 'age', 'city', 'occupation'] : ['姓名', '年龄', '城市', '职业'],
    }),
    structured('json-data', en ? 'Data analysis' : '数据分析', {
      task: en ? 'Calculate the mean, maximum and minimum' : '计算平均值、最大值和最小值',
      data: [12, 35, 68, 24, 57],
    }),
  ]
}
