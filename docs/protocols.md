# 协议与参数

[返回首页](../README.md) · [使用指南](guide.md) · [English](protocols.en.md)

先选连接方式，再看对应的参数。**能发送某个字段，不代表模型一定支持或使用它。** 遇到参数错误，先看「调试 → 请求」和服务端响应，再决定是否重试。

## 如何填写接口地址

可以填服务根地址，也可以填完整调用地址。完整路径前可以有网关前缀。尚未手选协议或预设时，插件按下面列出的路径末尾识别协议；只填域名、`/v1` 或未知路径时，请自己选择协议。手选后不会自动改动，路径与协议冲突时会提示。

只使用有权访问的 HTTP(S) 服务，不要把账号、密钥或会话参数写入 URL。反向代理可能要求额外路径、认证头或参数，发送前请核对地址栏。

四种直连均可切换流式与非流式，编辑原始 JSON、声明工具、添加图片（需目标支持）。插件只展示返回的工具调用，不执行工具。额外 JSON 可用于服务商扩展，不能借此切换目标、注入凭据或添加历史消息。

已知不兼容默认温度的组合会省略 `temperature` 并显示说明。重新填写可显式发送，包括 `0`。参考 [Claude Messages](https://platform.claude.com/docs/en/build-with-claude/working-with-messages) 和 [OpenAI 模型参数](https://developers.openai.com/api/docs/guides/latest-model)。

## OpenAI Chat Completions

`POST /v1/chat/completions`，识别后缀 `/chat/completions`。默认 Bearer 认证。输入放在 `messages`，图片使用 `image_url`。

- **采样**：`temperature`、`seed`、`top_p`、`top_k`、频率、存在和重复惩罚，以及停止词 `stop`。部分字段只适用于兼容网关。
- **输出**：默认不发送上限。可按服务要求选择 `max_tokens` 或 `max_completion_tokens` 等字段。结构化输出使用 `response_format`。
- **思考**：开关 `thinking` 同时控制顶层的 `enable_thinking` 和 `chat_template_kwargs.enable_thinking`，请求预览中两者一起发送。`reasoning_effort` 只表示深度，始终原样发送，`none` 也可以与开启的 `enable_thinking` 组合。思考格式可选 `reasoning_effort`、DeepSeek 或 Qwen。
- **流式用量**：默认在 `stream_options` 下启用 `include_usage`。选「关闭」发送 `false`，选「不发送该字段」则省略。手动编辑的原始请求体不自动补充该字段。
- **响应**：常见为 SSE，结束标记可能含 `[DONE]`。实际用量以服务商返回为准。

## OpenAI Responses

`POST /v1/responses`，识别后缀 `/responses`。默认 Bearer 认证。使用 `instructions` 与 `input`，图片为 `input_image`。单轮请求设置 `store=false`。

- **采样**：`temperature` 和 `top_p`。表单不映射 Seed、Top K、惩罚项或停止词。
- **输出**：`max_output_tokens` 默认不发送。结构化输出使用 `text.format`。
- **思考**：`reasoning.effort` 仅表示深度；开关 `thinking` 不发送字段，深度留空且开启时才补默认 `medium`。
- **响应**：采用具名事件流，事件顺序及类型由服务端决定，不使用 Chat 的流式用量选项。

## Anthropic Messages

`POST /v1/messages`，识别后缀 `/messages`。默认使用 `x-api-key` 和 `anthropic-version: 2023-06-01`。系统提示词放在顶层 `system`，用户输入和图片放在 `messages` 的内容块里。

- **采样**：`temperature`、`top_p`、`top_k`，停止词为 `stop_sequences`。表单不映射 Seed 或惩罚项。
- **输出**：`max_tokens` 必填，默认 `1024`。支持 JSON Schema，表单不支持 `json_object`。
- **思考**：按模型能力使用自适应思考、`output_config.effort` 或 `thinking` 的固定预算。
  开启思考时可搭配 `output_config.effort: "none"`；关闭思考时请清空预算。
- **响应**：采用具名事件和内容块，不使用 Chat 的流式用量选项。单张图片最多 5 MiB。

## 百炼 DashScope 原生 API

默认 Bearer 认证。请求使用 `input` 和 `parameters`。以下路径分别对应文本和多模态，识别时看 `/services/` 开始的后缀：

- 文本：`POST /api/v1/services/aigc/text-generation/generation`
- 图片：`POST /api/v1/services/aigc/multimodal-generation/generation`

以下字段位于 `parameters` 内。使用百炼的 OpenAI 兼容地址时，改看 Chat Completions 一节。

- **采样**：`temperature`、`seed`、`top_p`、`top_k`、频率、存在和重复惩罚，以及 `stop`。
- **输出**：默认不发送上限，可指定 `max_tokens` 等字段；结构化输出用 `response_format`。
- **思考**：`parameters.enable_thinking` 与 `parameters.chat_template_kwargs.enable_thinking` 由开关同时控制；`reasoning_effort` 只表示深度（可为 `none`），`thinking_budget` 表示预算。关闭思考时请清空预算。
- **响应**：使用 DashScope SSE 和 `X-DashScope-SSE`，增量或累计模式由端点和参数决定。不使用 Chat 的流式用量选项。

## DSH 已配置的模型

直接选择现有路由，无需再填地址和密钥。只支持单轮流式文本。可映射温度、最大输出 `maxTokens` 和思考档位 `effort`，用量取自 DSH 返回值。

不支持图片、原始请求、非流式、Seed、Top P / Top K、惩罚、停止词、工具声明或结构化输出参数。要查看服务商原始 HTTP 请求，请选择 **转为直连草稿** 并补全连接信息。

## 图片、模型资料和能力验证

- **图片**：本地 PNG、JPEG 或 WebP，最多 8 张，单张最多 10 MiB，合计最多 20 MiB。Messages 单张上限为 5 MiB。百炼请用多模态端点。
- **模型列表**：查询资料不是推理。若网关未提供模型列表，仍可手填模型 ID。直连单模型详情返回 404/405 时，插件在原配置目录中按页、区分大小写精确匹配 ID，找到即停。若首个列表请求也返回 404/405 或没有匹配，会保留已有资料。「获取模型」仍会报告列表错误。查询不跟随重定向，不向跨域目录转发原服务的凭据或请求头。
- **上下文**：依次尝试 `max_model_len`、`context_window`、`context_length`、`max_context_length`，取首个有效正整数。同名字段先查顶层，再查 `model_info`。`max_input_tokens`、`max_output_tokens` 和 `max_position_embeddings` 不代表实际上下文上限。
- **验证能力**：可主动验证连通性、图片理解、结构化输出、工具声明响应和思考能力。DSH 路由仅支持连通性和思考验证。核对目标与次数后才发送示例推理请求，可能计费。工具验证仅检查返回的名称和参数；一次成功不证明所有版本或上下文长度均可用。
