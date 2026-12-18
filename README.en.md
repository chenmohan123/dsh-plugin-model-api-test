# DSH Model API Test Plugin

[简体中文](README.md) · [Protocol guide](docs/protocols.md) · [MIT](LICENSE)

`dsh-plugin-model-api-test` lets you manually send a single-turn model request from DeepSeek Harness (DSH) and inspect the answer, latency, token usage, and available request diagnostics. It supports OpenAI Chat Completions, OpenAI Responses, Anthropic Messages, native Alibaba Cloud Model Studio (DashScope), and model routes already configured in DSH.

## Installation

Extract `dsh-plugin-model-api-test-0.1.1.zip` to a local directory you intend to keep. In DSH, open **Plugins → Add Plugin → Local Directory** and select the extracted directory that **directly contains the `package.json` plugin manifest**. Build the ZIP locally using the development steps below or download it from GitHub **Releases** once published. To update, extract the new version to a local directory and reload it through DSH's plugin manager.

The declared DSH range is `^0.3.0-rc.3`. Local loading, sidebar registration and catalog access were checked on Windows Desktop `0.3.0-rc.4`. Shared connection changes and credential handling were also verified with the extracted ZIP in an isolated environment. Build GitHub source archives before installation using the [development guide](docs/development.md).

## Quick start

1. Open **Model API test** in DSH. Under **Model source**, choose **Temporary connection**, a saved model, or a DSH model.
2. For a temporary connection, choose a protocol and enter the API endpoint and model ID. API Key is optional in the form; enter one when the service requires authentication. You can start from a provider preset and complete the fields for your service. Presets include OpenAI Chat, OpenAI Responses, Anthropic, native DashScope, Bailian Chat-compatible, and local Ollama.
3. The default user prompt is “Reply with OK only.” Enter your input and click **Send test**, or press **Ctrl+Enter** in the editor. For a direct API connection, click **Preview** first to inspect the request; previewing does not send a model request.
4. Read the answer in the result panel, or switch to the JSON, Request, Response, or Events tab. A running request can be stopped.

For a new temporary connection, defaults are OpenAI Chat Completions, prompt “Reply with OK only.”, an empty system prompt, temperature `0`, streaming on, and a `120`-second timeout. Enter an endpoint URL and model ID. The API key is empty by default; Chat, Responses, and DashScope use Bearer authentication by default, while Messages uses `x-api-key` and `anthropic-version: 2023-06-01`. Provide a key when the service requires authentication. Anthropic Messages automatically sets its required `max_tokens=1024`; other protocols omit the output limit unless you set one. When you enter a complete operation URL, the plugin can identify its protocol from the path below. For a base URL, select the protocol yourself. A configured default model or prompt template is loaded on startup.

### Recognized complete endpoints

Before you manually choose a protocol or preset, entering an HTTP(S) URL ending in one of these operation paths selects the matching protocol. A gateway path prefix may precede the operation path.

| URL suffix | Protocol |
|---|---|
| `/chat/completions` | OpenAI Chat Completions |
| `/responses` | OpenAI Responses |
| `/messages` | Anthropic Messages |
| `/services/aigc/text-generation/generation` or `/services/aigc/multimodal-generation/generation` | Native DashScope API |

A hostname, `/v1`, or an unknown path is not enough to infer a protocol. After you manually select a protocol, editing the endpoint will not change it automatically. If a recognized complete endpoint conflicts with the selected protocol, the UI shows a warning. You may enter a base path or a complete operation path. Do not put keys, usernames, passwords, or session parameters in a URL.

### Parameter comparison

The plugin omits the preset temperature for known incompatible models and reasoning modes. Check the Advanced summary and re-enter the value to send it explicitly, including `0`. See [Claude Messages](https://platform.claude.com/docs/en/build-with-claude/working-with-messages) and the [OpenAI model guide](https://developers.openai.com/api/docs/guides/latest-model).

“Mapped” means the plugin can encode the parameter for that protocol; it does not guarantee that a provider or model accepts or applies it. Check the target service's documentation and response for compatibility.

| Parameter | Chat Completions | Responses | Messages | Native DashScope | DSH model route |
|---|---|---|---|---|---|
| Streaming | On or off | On or off | On or off | On or off; DashScope SSE when on | Always on |
| Temperature | `temperature` | `temperature` | `temperature` | `parameters.temperature` | Mapped |
| Seed | `seed` | No form mapping | No form mapping | `parameters.seed` | No |
| Top P / Top K | `top_p` / `top_k` | `top_p` only | `top_p` / `top_k` | `parameters.top_p` / `top_k` | No |
| Frequency / presence / repetition penalty | Mapped | No form mapping | No form mapping | Mapped under `parameters` | No |
| Stop sequences | `stop` | No native form field | `stop_sequences` | `parameters.stop` | No |
| Streaming usage option | Optional `stream_options.include_usage` for streaming Chat | No form mapping | No form mapping | No form mapping | Usage from DSH response |
| Output limit | Omitted by default; field name configurable | Omitted by default; `max_output_tokens` | Required `max_tokens`, default `1024` | Omitted by default; e.g. `parameters.max_tokens` | DSH `maxTokens` mapping |
| Reasoning | `reasoning_effort`; DeepSeek / Qwen formats available | `reasoning.effort` | Adaptive, `output_config.effort`, or fixed budget | `enable_thinking`, `reasoning_effort`, `thinking_budget` | Reasoning effort `effort` mapping |
| JSON / Schema | `response_format` | `text.format` | JSON Schema; form does not support `json_object` | `parameters.response_format` | No |
| Tool declarations | Supported; returned tools are not executed | Supported; returned tools are not executed | Supported; returned tools are not executed | Supported; returned tools are not executed | No tool declaration parameter |
| Images | PNG, JPEG, WebP | PNG, JPEG, WebP | PNG, JPEG, WebP | Requires a multimodal endpoint | No |
| Raw request JSON / non-streaming | Yes | Yes | Yes | Yes | No |

The image limit is 8 files, 10 MiB per file, and 20 MiB total; Messages allows up to 5 MiB per image. Images must be local PNG, JPEG, or WebP files. The Responses form does not map seed, top-k, penalties, or stop; the Messages form does not map seed or penalties and does not accept `json_object`. For provider extensions, direct API requests can use extra JSON; request validation still prevents changing the target, adding credentials, or adding conversation history.

### Using a DSH-managed model

Choose a **DSH model** under **Model source** to send through an existing DSH model route. You do not need to re-enter its endpoint or API Key here. This route supports text, streaming, and single-turn calls only; images, raw request JSON, and non-streaming requests are not supported. The result panel does not show the provider's raw HTTP request preview. Click **Use direct API** to create a direct-connection draft if you need those features, then enter its endpoint and authentication details.

**Model info** retrieves available model metadata. **Probe** is a separate action that sends inference requests with built-in examples and may incur charges. Review the target and request count in the confirmation dialog before sending. DSH routes offer connectivity and reasoning probes; other probes require a direct API connection.

### Saving a model

Open **Model source** to search by display name, model ID or connection name. Each saved model shows its connection or DSH route. Select a direct model to check the endpoint and linked model count. Expand a connection under **Manage models → Connections and models** to see which models use it.

**Save model** separates model and connection settings. The display name, context window, notes and generation parameters belong to one model. Direct models can share a connection name, protocol, endpoint, list URL, path settings, authentication, headers, credentials and timeout. A connection name is a label. Renaming it leaves the URL unchanged.

| Goal | Action |
|---|---|
| Change generation settings for one model | Select **Update model**. Save directly when the connection is unchanged. |
| Save another preset on the same service | Choose **Save as new** and **Use existing**. |
| Change the endpoint for this model only | Edit the endpoint on the test page. Select **New connection** when saving. The original connection retains its credentials. The new connection starts without them. |
| Change the endpoint for every linked model | Choose **Use existing**, then **Review changes**. Check the fields and other affected models before confirming. Changing the target removes previous credentials. |

New credentials are saved only when you select the save or replace option under **API key and private headers**. Replacement overwrites the entire credential set. Prompts, images, raw requests and answers are excluded from model configuration. **Manage models** offers import and sanitized export with optional personal templates.

### Compare models and run a batch

Choose **Compare** and select 2–4 targets. Each target uses the current input and displays its own result. Choose **Batch** to repeat a test for one or more targets. Defaults are 3 runs per model, concurrency 1, and a 0 ms interval, with up to 100 requests per batch. You can stop queued and running calls.

When **Share temperature and output limit** is selected, a shared limit takes precedence over conflicting fields in each target's extra JSON. Leave it blank to keep each target's own limit. For example, a shared limit of `64` overrides a saved `max_tokens` of `4096` for this run. The saved value stays at `4096`. Before sending, review the target addresses and total request count, then expand **Parameters** to see the effective settings for each target.

Unrelated template or preference edits leave the queue running. If a target's saved model, connection or credentials change, the plugin stops using the outdated configuration for that target.

## Usage notes

- Each call sends only the current input. It does not include history, automatically retry, or execute model-returned tool calls.
- Requests go to the selected target. Providers may process the input and charge according to their own policies. Capability probes send separate example requests.
- API keys are not saved automatically. Do not post keys, private prompts, or unredacted request data in public issues, logs, or screenshots.
- Saved credentials use DSH's credential service. Local protection depends on the operating system account. Review custom fields, notes and templates before sharing exports.
- The read-only catalog tool can list saved display names, model IDs and DSH provider IDs for the assistant. It cannot send tests or read endpoint fields, credentials, prompts or answers.

## Troubleshooting

| Symptom | What to check |
|---|---|
| Model list returns 404 | Type a model ID directly or configure a separate listing URL in Advanced. |
| HTTP 400 | Inspect the request. Remove incompatible sampling, reasoning or length fields before retrying. |
| 401 or 403 | Check the URL, credentials, authentication method and model entitlement. Re-enter credentials after changing targets. |
| 429 | Check quota, reduce batch concurrency and increase the interval. |
| Unknown context length | The provider may omit this value. Enter a known window when saving the model. |

## Development

Use Node.js 24 or newer and npm. From the repository root, run:

```sh
npm ci
npm run verify
npm run pack:release
```

`verify` runs type checking, the build, and tests. `pack:release` creates a release package. Local tests and mock services can be used for development without calling external models. See the [development guide](docs/development.md) for details.

See the [protocol guide](docs/protocols.md), [development guide](docs/development.md), [contribution guide](CONTRIBUTING.md), [security policy](SECURITY.md), [changelog](CHANGELOG.md), and [third-party notices](THIRD_PARTY_NOTICES.md).

## License

This project is licensed under the MIT License, with the notice `Copyright (c) 2026 Model API Test contributors`. See [third-party notices](THIRD_PARTY_NOTICES.md) for dependency notices.
