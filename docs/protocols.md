# 协议说明 / Protocol Guide

本页概述项目设计中的直连协议。协议和网关的行为可能不同；服务端接受某个字段不证明其实际生效。请以安装包中实现、目标服务文档和实际响应为准。本文不宣称任何真实服务商或模型已通过验证。

This page summarizes the direct API protocols in the project design. Protocols and gateways can behave differently; acceptance of a field does not prove that it took effect. Refer to the installed package, the target service documentation, and actual responses. This page does not claim that any real provider or model has passed verification.

## 连接与端点 / Connections and endpoints

| 协议 / Protocol | 常见调用路径 / Typical operation path | 请求形态 / Request shape |
|---|---|---|
| OpenAI Chat Completions (`chat`) | `POST /v1/chat/completions` | `messages`；图片通常使用 `image_url` |
| OpenAI Responses (`responses`) | `POST /v1/responses` | `instructions` 与 `input`；设计要求单轮并设置 `store=false` |
| Anthropic Messages (`messages`) | `POST /v1/messages` | 顶层 `system` 与 `messages`；图片使用图像内容块 |
| DashScope 原生 (`dashscope`) | `POST /api/v1/services/aigc/text-generation/generation` 或 `.../multimodal-generation/generation` | `input` 与 `parameters` |

可以填写服务根地址或完整调用地址。反向代理和兼容网关可能需要额外路径、认证头或参数；发送前核对最终目标。只使用获准的 HTTP(S) 端点，不要在 URL 中放入账号密码或密钥。

You may enter a service base URL or a complete operation URL. Reverse proxies and compatible gateways may require a custom path, authentication header, or parameters; review the final target before sending. Use only authorized HTTP(S) endpoints and do not put credentials in a URL.

## 常见字段 / Common fields

共享参数类型包括流式开关、温度、思考开关及格式、思考档位与预算、输出上限、`top_p`、`top_k`、惩罚项、停止词、响应格式、JSON Schema、额外参数和工具声明。各协议字段映射并不完全相同；不同服务商也可能禁用或扩展这些字段。

The shared parameter types include a streaming toggle, temperature, thinking mode and format, reasoning effort and budget, output limit, `top_p`, `top_k`, penalties, stop sequences, response format, JSON Schema, extra parameters, and tool declarations. Mappings differ by protocol, and providers may disable or extend fields.

| 协议 / Protocol | 思考与输出上限示例 / Reasoning and output-limit examples | 流式响应 / Streaming response |
|---|---|---|
| Chat Completions | `reasoning_effort` 或服务商扩展；`max_tokens` / `max_completion_tokens` 视兼容端点而定 | 常见为 SSE，结束标记可能包含 `[DONE]` |
| Responses | `reasoning.effort`；`max_output_tokens` | 具名事件流，事件顺序及类型由服务端决定 |
| Messages | 模型支持时使用 `thinking` 或 `output_config.effort`；`max_tokens` | 具名事件及分块内容 |
| DashScope 原生 | `enable_thinking`、`reasoning_effort` 或 `thinking_budget`；`parameters` 下的输出长度字段 | 可能使用 `X-DashScope-SSE`，增量/累计模式依端点和参数而异 |

以上是协议形态示例，不是对所有模型的可用性承诺。遇到字段不支持时，先检查目标模型的官方文档和错误响应，再由用户调整参数后重试。

These are protocol-shape examples, not a promise that every model supports every field. If a field is rejected, consult the target model's official documentation and error response, then retry only after adjusting the parameters.

## 图片、模型列表与主动探测 / Images, model lists, and explicit probes

图片编码形式因协议而异：Chat Completions 使用图像 URL/数据形态，Responses 使用 `input_image`，Messages 使用图像内容块，DashScope 使用其多模态输入结构。只有目标模型和端点接受图片时才可用；不支持图片的组合应在发送前处理。

Image encoding varies by protocol: Chat Completions uses an image URL/data form, Responses uses `input_image`, Messages uses image content blocks, and DashScope uses its multimodal input structure. Images are usable only when the target model and endpoint accept them; unsupported combinations should be addressed before sending.

模型列表和资料查询属于显式元数据操作，不等同于推理。模型列表可能缺失、受限或不适用于某个兼容端点；无法获取列表时，用户仍可按安装包提供的能力手动填写模型 ID。

Model-list and metadata lookups are explicit metadata operations, not inference. A compatible endpoint may omit or restrict model listings; when a list is unavailable, enter a model ID manually if the installed package supports it.

直连的单模型查询收到 HTTP 404/405 时改查原配置的目录，逐页按模型 ID 区分大小写精确匹配，找到即停。目录首请求也返回 404/405，或目录中没有匹配 ID 时，弹窗提示未取得最新资料。单独点击「获取模型」仍报告目录 HTTP 错误。查询不跟随重定向；跨域目录不携带原服务的密钥和自定义请求头。

For a direct model detail request, HTTP 404/405 triggers a paginated lookup in the configured catalog. Lookup stops at the first case-sensitive ID match. Missing matches or an initial catalog 404/405 leave existing metadata visible. Explicit **List models** requests still report catalog HTTP errors. Lookups do not follow redirects or forward credentials or custom headers to a different origin.

上下文窗口按 `max_model_len`、`context_window`、`context_length`、`max_context_length` 顺序取有效正整数，同名字段先读顶层，再读 `model_info`。`max_input_tokens`、`max_output_tokens` 和 `max_position_embeddings` 是不同指标，不替代上下文窗口。

The first valid positive integer among `max_model_len`, `context_window`, `context_length` and `max_context_length` sets the context window. For each field the top level takes precedence over `model_info`. Input and output limits and `max_position_embeddings` remain separate from the deployed context limit.

主动能力探测会发出真实推理请求，可能产生费用。设计范围中的探测项目为连通性、图片理解、结构化输出、工具声明响应和思考能力；应由用户明确选择并确认目标和请求数。探测工具调用只检查模型返回的名称和参数，不执行该工具。一次成功探测不能证明上下文极限或跨版本兼容性。

Active capability probes send real inference requests and may incur charges. The design scope includes connectivity, image understanding, structured output, tool-declaration responses, and reasoning. Users should explicitly select probes and confirm the target and request count. Tool probes inspect returned names and arguments without executing the tool. A successful probe does not establish context limits or cross-version compatibility.
