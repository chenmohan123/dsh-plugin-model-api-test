# DSH 模型 API 测试插件

[English](README.en.md) · [协议说明](docs/protocols.md) · [MIT](LICENSE)

`dsh-plugin-model-api-test` 用于在 DeepSeek Harness（DSH）中手动发送单轮模型请求，并查看回答、耗时、Token 用量和可用的请求诊断。支持 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、阿里云百炼 DashScope 原生 API，以及 DSH 中已配置的模型路由。

**最快的测试方式**是从左侧「模型测试」选择一个 DSH 模型，点「发送测试」。插件已填好「请只回复 OK」。若已设置默认测试模型，打开面板后直接按 `Ctrl+Enter` 即可。

## 安装

将 `dsh-plugin-model-api-test-0.1.1.zip` 解压到本机要长期保留的目录，然后在 DSH 中选择 **插件 → 添加插件 → 本地目录**，将路径指向解压后**直接包含 `package.json` 插件清单**的目录。安装包可按下方开发步骤在本地生成。正式发布后也可从项目的 GitHub **Releases** 下载。后续更新时，将新版本解压到本地目录并通过 DSH 插件管理界面重新加载。

兼容范围为 `^0.3.0-rc.3`。在 Windows 桌面版 `0.3.0-rc.4` 验证了本地插件加载、侧栏注册和模型目录读取。解压后的安装包还通过了隔离环境中的共享连接保存和凭据检查。GitHub 自动生成的源码压缩包需先构建，详见[开发说明](docs/development.md)。

## 快速上手

1. 打开 DSH 的 **模型测试**。在“模型来源”中选择 **临时连接**，或选择一个已保存模型 / DSH 模型。
2. 对临时连接，选择协议，填写 API 地址和模型 ID。API Key 可留空；需要认证的服务请填写密钥。也可以从“服务商预设”选择连接起点，再按目标服务补齐信息。预设包括 OpenAI Chat、OpenAI Responses、Anthropic、百炼原生、百炼兼容 Chat 和本地 Ollama。
3. 默认用户提示词为“请只回复 OK”，英文界面为 “Reply with OK only.”。填写输入后点 **发送测试**，也可在编辑器中按 **Ctrl+Enter**。如果想检查实际请求，直连模式可先点 **预览请求**；该预览不会发送模型请求。
4. 在结果区查看回答，或切换到 JSON、请求、响应和事件页签。可以在单次请求运行时停止它。

对新建的临时连接，初始值为 OpenAI Chat Completions、提示词“请只回复 OK”、系统提示词为空、温度 `0`、流式输出开启、超时 `120` 秒；URL 和模型 ID 需要填写。密钥默认不填写；Chat、Responses 和 DashScope 默认用 Bearer 认证，Messages 默认用 `x-api-key`，其 `anthropic-version` 默认为 `2023-06-01`。需要认证的服务请提供密钥。Anthropic Messages 会自动使用 `max_tokens=1024`，这是该协议的必需输出上限。没有填写时，其他协议不自动指定输出上限。填写完整操作地址时，插件可按下表对应的路径识别协议；只填写基础地址时，请手动选择协议。若已设置默认模型或提示词模板，启动时会载入对应设置。

### 完整端点识别

在尚未手动选择协议或预设协议时，输入以以下操作路径结尾的完整 HTTP(S) 地址会自动选择对应协议。网关前缀可以保留在路径中。

| 完整地址的末尾路径 | 识别为 |
|---|---|
| `/chat/completions` | OpenAI Chat Completions |
| `/responses` | OpenAI Responses |
| `/messages` | Anthropic Messages |
| `/services/aigc/text-generation/generation` 或 `/services/aigc/multimodal-generation/generation` | DashScope 原生 API |

只含域名、`/v1` 或其他未知路径时不会据此猜测协议。如果已手动选了协议，插件不会再因编辑地址而自动切换；当完整端点路径和所选协议不一致时会显示检查提示。地址可以填写基础路径或完整操作路径。请勿把密钥、用户名、密码或会话参数放进 URL。

### 参数对照

已知不接受默认温度的模型或思考组合会自动省略 `temperature`，高级参数中会显示说明。重新填写温度即可显式发送，包括 `0`。参考 [Claude Messages](https://platform.claude.com/docs/en/build-with-claude/working-with-messages) 和 [OpenAI 模型参数](https://developers.openai.com/api/docs/guides/latest-model)。

表中的“可映射”表示插件能够按该协议编码该参数，不代表服务商或具体模型一定接受或应用它。网关和模型的支持范围请以目标服务说明及实际响应为准。

| 参数 | Chat Completions | Responses | Messages | DashScope 原生 | DSH 模型路由 |
|---|---|---|---|---|---|
| 流式输出 | 可开关 | 可开关 | 可开关 | 可开关；流式使用 DashScope SSE | 始终流式 |
| 温度 | `temperature` | `temperature` | `temperature` | `parameters.temperature` | 可映射 |
| Seed | `seed` | 不支持表单映射 | 不支持表单映射 | `parameters.seed` | 不支持 |
| Top P / Top K | `top_p` / `top_k` | 仅 `top_p` | `top_p` / `top_k` | `parameters.top_p` / `top_k` | 不支持 |
| 频率 / 存在 / 重复惩罚 | 可映射 | 不支持表单映射 | 不支持表单映射 | 可映射到 `parameters` | 不支持 |
| 停止词 | `stop` | 无原生表单字段 | `stop_sequences` | `parameters.stop` | 不支持 |
| 流式用量选项 | 流式 Chat 可选 `stream_options.include_usage` | 不支持表单映射 | 不支持表单映射 | 不支持表单映射 | 使用 DSH 返回的用量 |
| 输出上限 | 默认不发送；可指定字段名 | 默认不发送；`max_output_tokens` | `max_tokens` 必填，默认 `1024` | 默认不发送；可设 `parameters.max_tokens` 等字段 | 可映射 DSH `maxTokens` 参数 |
| 思考参数 | `reasoning_effort`；DeepSeek / Qwen 可选对应格式 | `reasoning.effort` | 自适应思考、`output_config.effort` 或固定预算 | `enable_thinking`、`reasoning_effort`、`thinking_budget` | 可映射思考档位 `effort` |
| JSON / Schema | `response_format` | `text.format` | JSON Schema；不支持 `json_object` 表单格式 | `parameters.response_format` | 不支持 |
| 工具声明 | 支持声明，不执行返回工具 | 支持声明，不执行返回工具 | 支持声明，不执行返回工具 | 支持声明，不执行返回工具 | 不提供工具声明参数 |
| 图片 | 支持 PNG、JPEG、WebP | 支持 PNG、JPEG、WebP | 支持 PNG、JPEG、WebP | 需使用多模态端点 | 不支持 |
| 原始请求 JSON / 非流式 | 支持 | 支持 | 支持 | 支持 | 不支持 |

图片最多 8 张、单张最多 10 MiB、合计最多 20 MiB；Messages 单张上限为 5 MiB。图片必须为本地 PNG、JPEG 或 WebP。Responses 表单不映射 seed、top-k、惩罚项或 stop；Messages 表单不映射 seed 和惩罚项，且不接受 `json_object`。如服务商有兼容扩展，可在直连请求中用额外 JSON；请求校验仍会阻止切换目标、注入凭据或添加会话历史。

### 使用已配置的 DSH 模型

在“模型来源”中选择 **DSH 模型**即可通过 DSH 现有模型路由发送。该方式不要求在此重复输入连接地址和 API Key，但仅支持文本、流式、单轮调用；不支持图片、原始请求 JSON 或非流式请求。结果页不会显示服务商原始 HTTP 请求预览。若需要这些直连能力，可点 **转为直连草稿**，再填写 API 地址和认证信息。

“模型信息”用于查看可获得的模型资料；“验证能力”是另一项会发送独立示例推理请求的操作，可能产生费用。检查确认对话框里的目标和请求次数后再发送。DSH 路由仅提供连通性和思考探测，其余探测需使用直连。

### 保存模型

打开 **模型来源**，可按显示名称、模型 ID 或连接名称搜索。每个已保存模型下方会显示连接名称或 DSH 路由。选中后可以核对直连地址和关联数量。在 **管理模型 → 连接与关联模型** 中展开一条连接，即可查看使用它的模型。

**保存模型** 将设置分为两组。显示名称、上下文、备注和温度等生成参数属于单个模型。直连模型可以共用连接名称、协议、接口地址、列表地址、路径、认证、请求头、已保存凭据和超时。连接名称仅用于识别，改名不会改变 URL。

| 想做什么 | 操作 |
|---|---|
| 调整当前模型的参数 | 选择 **更新当前模型**，连接未变时直接保存。 |
| 用同一个服务再存一份参数 | 选择 **另存为新模型** 和 **使用原连接**。 |
| 只给当前模型换地址 | 先在测试页编辑连接，保存时选 **新建独立连接**。原连接及其凭据保持不变，新连接不复制已保存的凭据。 |
| 给共用此连接的模型一起换地址 | 保留 **使用原连接**，点击 **核对共享变更**，核对具体字段和其他受影响的模型后确认。变更目标时原凭据会移除。 |

输入的密钥和敏感请求头默认不保存。需要记住时，在 **密钥和敏感请求头** 中选择保存或替换。替换会覆盖整组旧凭据。提示词、图片、原始请求和回答不会随模型配置保存。**管理模型** 提供导入和脱敏导出，可单独选择是否包含个人模板。

### 多模型对比与批量测试

切换到 **多模型对比**，选择 2–4 个测试目标。所有目标使用当前输入，各自的请求和结果分开展示。**批量测试**可选择一个或多个目标。默认每模型重复 3 次、并发 1、间隔 0 毫秒，每轮总请求数最多 100 次。测试进行中可停止队列和请求。

勾选 **共用当前温度和输出上限** 后，填写的共享上限优先于各目标额外 JSON 中的冲突值。上限留空时，各目标保留自己的上限。例如，已保存模型的 `max_tokens` 为 `4096`，本次共享上限填 `64`，实际请求会使用 `64`，已保存的配置仍为 `4096`。发送前可在确认窗口展开 **参数**，逐个核对目标地址、调用参数和总请求数。

修改无关模板或偏好不会打断排队中的请求。若对应的模型、连接或凭据发生变化，插件会停止继续使用该目标的旧配置。

## 使用注意

- 每次调用只发送当前输入，不携带历史，不自动重试，也不执行模型返回的工具调用。
- 测试请求会发送给当前目标；服务商可能处理输入并按其规则计费。主动能力探测会发送独立的示例请求。
- 连接和模型配置不会自动保存 API Key。不要将密钥、私人提示词或未经脱敏的请求内容贴到公开 Issue、日志或截图中。
- 记住的密钥由 DSH 凭据服务管理。默认本地存储的保护依赖操作系统账户，不能保证磁盘加密。配置导出会过滤已识别的凭据，分享前仍应检查自定义字段、备注和模板。
- 打开插件后，DSH 助手可使用只读模型目录工具列出已保存的显示名、模型 ID 和 DSH 路由名。该工具无法发起调用或读取密钥、接口地址、提示词和测试回答。

## 常见问题

| 现象 | 处理方法 |
|---|---|
| 获取模型返回 404 | 网关可能只提供生成接口。手填模型 ID 即可发送，也可在高级参数中单独指定模型列表地址。 |
| HTTP 400 | 打开「请求」查看实际字段。先取消不兼容的温度、思考档位或长度字段，再手动重试。 |
| 401 或 403 | 检查连接地址、密钥、认证方式和该模型的权限。切换目标后需要重新输入密钥。 |
| 返回 429 | 核对余额和并发限制。批量测试可以降低并发度并增加发送间隔。 |
| 上下文显示未知 | 模型接口未必公布容量。保存模型时可填写已知窗口，插件不会自动用长请求试探。 |

## 开发

需要 Node.js 24 或更新版本及 npm。克隆仓库后，在仓库根目录执行：

```sh
npm ci
npm run verify
npm run pack:release
```

`verify` 会执行类型检查、构建和测试；`pack:release` 用于生成发布包。开发时可用本地测试和模拟服务，不需要调用外部模型。更详细的步骤见[开发说明](docs/development.md)。

更多信息见[协议说明](docs/protocols.md)、[开发说明](docs/development.md)、[贡献指南](CONTRIBUTING.md)、[安全政策](SECURITY.md)、[变更记录](CHANGELOG.md)和[第三方声明](THIRD_PARTY_NOTICES.md)。

## 许可

本项目按 MIT 许可发布，版权声明为 `Copyright (c) 2026 Model API Test contributors`。第三方组件的声明见[第三方声明](THIRD_PARTY_NOTICES.md)。
