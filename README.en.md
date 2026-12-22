# DSH Model API Test Plugin

[简体中文](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/README.md) · [Downloads](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/latest) · [Protocol guide](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/docs/protocols.md) · [MIT](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/LICENSE)

Test a model API in [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) with one request, or send the same prompt to several models to compare time to first answer, total latency and token usage.

![Model API Test: Quick test, Compare and Batch. The illustration uses example data for three fictional models.](https://raw.githubusercontent.com/chenmohan123/dsh-plugin-model-api-test/v0.2.15/docs/cover.png)

- **Quick test**: choose a configured DSH model or enter an endpoint and model ID. The default prompt is “Reply with OK only.”
- **Compare**: compare 2–4 targets, then select a row to inspect the answer and diagnostics.
- **Batch**: set repeats, concurrency and delay. Check success rates, mean latency and P95.

Direct connections support OpenAI Chat Completions, OpenAI Responses, Anthropic Messages and native Alibaba Cloud Model Studio (DashScope). Each request is independent, without chat history. Providers may charge for calls.

## Installation

**GitHub Releases**: download the [v0.2.15 plugin ZIP](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/download/v0.2.15/dsh-plugin-model-api-test-0.2.15.zip) and its [SHA-256 checksum](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/download/v0.2.15/dsh-plugin-model-api-test-0.2.15.zip.sha256). Extract it to a permanent directory, then open **Plugins → Add Plugin → Local Directory** in DSH and select the folder that directly contains `package.json`.

**npm**: open **Plugins → Add Plugin** in DSH and enter `dsh-plugin-model-api-test`. If your registry does not yet list this version, use the ZIP above.

The declared DSH range is `^0.3.0-rc.3`. Local loading, sidebar registration and catalog access were checked on Windows Desktop `0.3.0-rc.4`. Shared connection changes and credential handling were also verified with the extracted ZIP in an isolated environment. Build GitHub source archives before installation using the [development guide](docs/development.md).

## Quick start

1. Open **Model API test**. Search the model library by connection or model, or select **Direct API**. In Quick test, the model header is read-only while the sidebar is visible. Collapse the sidebar with the top-left button or use a narrow window, then click the model name with the arrow to open the same grouped library. Narrow windows have separate **Input** and **Results** views.
2. For a temporary connection, choose a protocol and enter the API endpoint and model ID. API Key is optional in the form; enter one when the service requires authentication. You can start from a provider preset and complete the fields for your service. Presets include OpenAI Chat, OpenAI Responses, Anthropic, native DashScope, Bailian Chat-compatible, and local Ollama.
3. The default user prompt is “Reply with OK only.” Enter your input and click **Send test**, or press **Ctrl+Enter** in the editor. For a direct API connection, click **Preview** first to inspect the request; previewing does not send a model request.
4. Choose **Answer**, **Stats** or **Debug**. Debug contains Request, Response, Events and Answer JSON. Clearing results leaves the form intact. Resetting the form requires confirmation.

Open **More actions (···)** on the connection toolbar to choose **Model info** or **Probe**. Direct connections need an endpoint URL and model ID. DSH-managed models do not require a manual endpoint. The menu explains missing fields or a pending lookup and dims unavailable actions. Use ↑ / ↓ to navigate, Enter to choose and Esc to close.

When a provider streams reasoning or a summary, **Answer** shows up to six lines (four in a narrow window). Scroll up to pause follow, or back to the bottom to resume. The section folds when the answer starts unless you are reading earlier text or have chosen to keep it open. Click the heading to reopen it. **Copy reasoning** copies all received reasoning. Non-streamed summaries start folded, and no section appears without content.

**Stats → Reasoning time (est.)** measures the interval between the first nonblank reasoning and answer fragments, excluding the initial wait. It is not a measure of server compute time. No estimate is shown when the interval is unavailable.

Click a value in the parameter strip to edit it in the drawer. Apply to keep the changes or cancel with Esc. Each mode keeps its latest results in panel memory. Edits mark earlier results as previous.

For a new temporary connection, defaults are OpenAI Chat Completions, prompt “Reply with OK only.”, an empty system prompt, temperature `0`, streaming on, and a `120`-second timeout. Enter an endpoint URL and model ID. The API key is empty by default; Chat, Responses, and DashScope use Bearer authentication by default, while Messages uses `x-api-key` and `anthropic-version: 2023-06-01`. Provide a key when the service requires authentication. Anthropic Messages automatically sets its required `max_tokens=1024`; other protocols omit the output limit unless you set one. When you enter a complete operation URL, the plugin can identify its protocol from the path below. For a base URL, select the protocol yourself. A configured default model or prompt template is loaded on startup.

Streaming Chat Completions defaults to **Parameters → Stream usage → Include** (`stream_options.include_usage: true`). **Exclude** sends `false`; choose **Omit field** for gateways that reject `stream_options`. Usage depends on what the provider returns. Hand-edited raw bodies are not modified.

### Text, JSON and templates

User and system prompts each keep separate **Text** and **JSON** drafts. The first JSON user prompt is `{"instruction":"Reply with OK only."}` and the first JSON system prompt is `{}`. Switching modes or models preserves the drafts. Inactive drafts are not validated, sent or saved in a template. Resetting the form or closing the panel clears in-memory drafts. Save a template for later use.

JSON syntax errors appear after roughly 500 ms of inactivity. Send and Preview check immediately. The original JSON string is prompt content, not the entire request or a response format. To ask for JSON output, choose **Text → Templates → JSON output test**.

The **Templates** menu groups matching items under **Built-in templates** and **My templates**, hiding the latter when empty. Built-ins replace just the user prompt. Personal templates restore both prompts. JSON examples cover connectivity, structured input, information extraction and data analysis.

At the bottom, **Save as template…** captures each active field with its mode. **Manage templates…** filters by All, Text or JSON and lets you use, duplicate, edit, delete or set defaults. In both inline and full-screen editors, use ↑ / ↓ to navigate, Enter to choose and Esc to dismiss the menu.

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
| Streaming usage option | Streaming Chat defaults to `stream_options.include_usage=true` | No form mapping | No form mapping | No form mapping | Usage from DSH response |
| Output limit | Omitted by default; field name configurable | Omitted by default; `max_output_tokens` | Required `max_tokens`, default `1024` | Omitted by default; e.g. `parameters.max_tokens` | DSH `maxTokens` mapping |
| Reasoning | `reasoning_effort`; DeepSeek / Qwen formats available | `reasoning.effort` | Adaptive, `output_config.effort`, or fixed budget | `enable_thinking`, `reasoning_effort`, `thinking_budget` | Reasoning effort `effort` mapping |
| JSON / Schema | `response_format` | `text.format` | JSON Schema; form does not support `json_object` | `parameters.response_format` | No |
| Tool declarations | Supported; returned tools are not executed | Supported; returned tools are not executed | Supported; returned tools are not executed | Supported; returned tools are not executed | No tool declaration parameter |
| Images | PNG, JPEG, WebP | PNG, JPEG, WebP | PNG, JPEG, WebP | Requires a multimodal endpoint | No |
| Raw request JSON / non-streaming | Yes | Yes | Yes | Yes | No |

The image limit is 8 files, 10 MiB per file, and 20 MiB total; Messages allows up to 5 MiB per image. Images must be local PNG, JPEG, or WebP files. The Responses form does not map seed, top-k, penalties, or stop; the Messages form does not map seed or penalties and does not accept `json_object`. For provider extensions, direct API requests can use extra JSON; request validation still prevents changing the target, adding credentials, or adding conversation history.

### Using a DSH-managed model

Choose a **DSH model** in the model library to send through an existing DSH model route. You do not need to re-enter its endpoint or API Key here. This route supports text, streaming, and single-turn calls only; images, raw request JSON, and non-streaming requests are not supported. The result panel does not show the provider's raw HTTP request preview. Click **Use direct API** to create a direct-connection draft if you need those features, then enter its endpoint and authentication details.

### Model info and probes

**Model info** retrieves metadata without running inference. If a direct detail request returns HTTP 404 or 405, the plugin looks up the exact model ID in the configured model list. Missing metadata does not mean inference failed. Authentication, permission and rate-limit errors remain visible in the dialog.

**Source** identifies the main source for this lookup. Fresh API or DSH detail values have no badge. **List** means the value came from the model list in this lookup; **Cached** means it was previously retrieved or saved. Older values with no traceable origin appear as cached.

**Context windows** appear in the model library and Quick test header when known. Hover for the exact token count and source. Under **Model info → Local context window → Edit**, enter a positive integer and select **Save settings**. Refreshing the server value keeps the local override. Choose **Reset to server → Save settings** to follow the server again. For a server window of 1,048,576 and a local override of 262,144, the badge reads `256K` and returns to `1M` after reset. Viewing alone does not persist changes. For temporary targets, use **Apply to draft**, then **Save model** to keep the setting. The display value never changes server limits, output limits or requests.

Expand **Not provided** to see which fields the provider omitted. Explicit **No** values stay visible. **Probe** sends inference requests with built-in examples and may incur charges. Review the target and request count in the confirmation dialog before sending. DSH routes offer connectivity and reasoning probes. Other probes require a direct API connection.

### Saving a model

Search the model library by display name, model ID or connection to switch models. The direct request bar shows only the method and masked endpoint. Use **+** beside a connection to add another model. Under **Manage models → Connections**, check the linked model count and expand a connection to see which models use it.

Under **Manage models → Saved models**, choose **Use** to load a model into Quick test. Choose **Edit** to change its display name, context window, notes or connection settings. Cancel returns to the list. The star sets or clears the default model. **More actions (···)** lets you duplicate or delete a model. You can rename a duplicate before saving it. Deletion asks you to confirm the entry. Stars in the template manager control the default template separately.

**Save model** separates model and connection settings. The display name, context window, notes and generation parameters belong to one model. Direct models can share a connection name, protocol, endpoint, list URL, path settings, authentication, headers, credentials and timeout. A connection name is a label. Renaming it leaves the URL unchanged.

Changing a shared target or non-private headers such as the tenant ID clears the other linked models’ previous metadata, including context windows, but keeps notes and generation settings. Renaming a connection or adjusting its timeout does not clear metadata. Refresh model info on the new target.

| Goal | Action |
|---|---|
| Change generation settings for one model | Select **Update model**. Save directly when the connection is unchanged. |
| Save another preset on the same service | Choose **Save as new** and **Use existing**. |
| Change the endpoint for this model only | Edit the endpoint on the test page. Select **New connection** when saving. The original connection retains its credentials. The new connection starts without them. |
| Change the endpoint for every linked model | Choose **Use existing**, then **Review changes**. Check the fields and other affected models before confirming. Changing the target removes previous credentials. |

When you create a direct or separate connection, **Remember the API key and private headers entered here** is checked by default if you entered credentials. Uncheck it before saving to use them temporarily. The checkbox is hidden if there is no new input or the model is managed by DSH.

Existing connections do not save new input by default. When the target is unchanged, saved credentials are kept. Checking **Replace saved credentials with this input** replaces the entire set, removing omitted keys or private headers. Unchecking does not delete credentials. To remove them, choose **Clear saved credentials…**, review the impact and choose **Clear credentials and save**. Changing the target also requires confirmation if it removes saved credentials.

Prompts, images, raw requests and answers are excluded from model configuration. **Manage models** offers import and sanitized export with optional personal templates.

### Compare models and run a batch

Choose **Compare** and select 2–4 targets. Each target uses the current input. Comparisons, batches and probes use two cards. Select a row in the upper summary table to update **Execution details** below. Quick test uses a single card.

In Compare and Batch, use the sidebar or **Select models** to choose multiple targets. When **Current form** is checked, the model name in its header switches just that target. To switch to a model already checked in this group, first remove it from the target list.

For example, select library models A (current form) and B in Compare, then switch to B in Quick test. Both A and B remain selected when you return to Compare. The library entry is retained, not temporary input. Manual drafts without a library entry cannot be retained separately. If the current form overlaps a selected target, the panel flags it and counts it once.

Choose **Batch** to repeat a test for one or more targets. Defaults are 3 runs per model, concurrency 1, and a 0 ms interval, with up to 100 requests per batch. Stop individual rows or the whole queue. Batch results retain metrics, OK matches and errors rather than full replies and wire payloads.

When **Share temperature and output limit** is selected, a shared limit takes precedence over conflicting fields in each target's extra JSON. Leave it blank to keep each target's own limit. For example, a shared limit of `64` overrides a saved `max_tokens` of `4096` for this run. The saved value stays at `4096`. Before sending, review the target addresses and total request count, then expand **Parameters** to see the effective settings for each target.

Unrelated template or preference edits leave the queue running. If a target's saved model, connection or credentials change, the plugin stops using the outdated configuration for that target.

## Usage notes

- Each call sends only the current input. It does not include history, automatically retry, or execute model-returned tool calls.
- Requests go to the selected target. Providers may process the input and charge according to their own policies. Capability probes send separate example requests.
- Running a test does not save credentials. Check the remember setting before saving a new connection. Do not post keys, private prompts, or unredacted request data in public issues, logs, or screenshots.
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
