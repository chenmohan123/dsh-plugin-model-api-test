# Protocols and parameters

[Home](../README.en.md) · [User guide](guide.en.md) · [简体中文](protocols.md)

Choose your connection type first. **A field the plugin can send may still be rejected or ignored by a model.** Check **Debug → Request** and the server response before changing settings and trying again.

## Choosing an endpoint

Enter a base URL or a complete operation URL. Gateway prefixes are allowed. Until you select a protocol or preset, the plugin recognizes the path suffixes shown below. A hostname, `/v1` or an unknown path is not enough. An explicit choice takes precedence and a conflicting path produces a warning.

Only use authorized HTTP(S) services. Keep usernames, passwords, keys and session data out of URLs. A proxy may require a custom path, headers or parameters. Check the final destination before sending.

All four direct protocols allow streaming or non-streaming requests, raw JSON, tool declarations and images when the target supports them. The plugin never executes returned tool calls. Extra JSON can provide service-specific fields but cannot change the destination, inject credentials or add history.

Known incompatible models and reasoning modes omit the preset `temperature` and show a hint. Re-enter a value to send it explicitly, including `0`. See [Claude Messages](https://platform.claude.com/docs/en/build-with-claude/working-with-messages) and the [OpenAI model guide](https://developers.openai.com/api/docs/guides/latest-model).

## OpenAI Chat Completions

`POST /v1/chat/completions`, recognized by `/chat/completions`. Bearer authentication by default. Input goes into `messages`; images use `image_url`.

- **Sampling**: `temperature`, `seed`, `top_p`, `top_k`, frequency, presence and repetition penalties, and `stop`. Some fields require compatible gateways.
- **Output**: the plugin omits the output limit by default. Choose `max_tokens`, `max_completion_tokens` or another supported field. Structured output uses `response_format`.
- **Reasoning**: the `thinking` switch controls both top-level `enable_thinking` and `chat_template_kwargs.enable_thinking`; the request preview sends both together. `reasoning_effort` only expresses depth and is sent verbatim, so `none` can pair with `enable_thinking: true`. Format choices are `reasoning_effort`, DeepSeek or Qwen.
- **Stream usage**: `include_usage` under `stream_options` is enabled by default. **Exclude** sends `false`; **Omit field** leaves it out. Raw request bodies are not modified.
- **Response**: typically SSE, sometimes with a `[DONE]` marker. Usage depends on what the provider returns.

## OpenAI Responses

`POST /v1/responses`, recognized by `/responses`. Bearer authentication by default. Uses `instructions` and `input`, with `input_image` for images. Single-turn requests set `store=false`.

- **Sampling**: `temperature` and `top_p`. No form mapping for Seed, Top K, penalties or stop sequences.
- **Output**: `max_output_tokens` is omitted by default. Structured output uses `text.format`.
- **Reasoning**: `reasoning.effort` only expresses depth. The `thinking` switch sends no field; when depth is blank and thinking is on, `medium` is filled in.
- **Response**: named stream events. Event order and types depend on the server. No Chat stream usage option.

## Anthropic Messages

`POST /v1/messages`, recognized by `/messages`. Defaults to `x-api-key` and `anthropic-version: 2023-06-01`. A top-level `system` prompt accompanies content blocks in `messages`, including images.

- **Sampling**: `temperature`, `top_p`, `top_k` and `stop_sequences`. No form mapping for Seed or penalties.
- **Output**: required `max_tokens`, default `1024`. Supports JSON Schema; the form does not support `json_object`.
- **Reasoning**: adaptive thinking, `output_config.effort` or a fixed `thinking` budget when supported.
  Thinking can stay on with `output_config.effort: "none"`; clear the budget when turning it off.
- **Response**: named events and content blocks. No Chat stream usage option. Images are limited to 5 MiB each.

## Native DashScope

Bearer authentication by default. The payload uses `input` and `parameters`. Each suffix starting with `/services/` identifies a native endpoint:

- Text: `POST /api/v1/services/aigc/text-generation/generation`
- Images: `POST /api/v1/services/aigc/multimodal-generation/generation`

The following fields are under `parameters`. For an OpenAI-compatible endpoint, see Chat Completions instead.

- **Sampling**: `temperature`, `seed`, `top_p`, `top_k`, frequency, presence and repetition penalties, and `stop`.
- **Output**: the plugin omits the output limit by default. Specify `max_tokens` or another supported field. Structured output uses `response_format`.
- **Reasoning**: the switch controls both `parameters.enable_thinking` and `parameters.chat_template_kwargs.enable_thinking`; `reasoning_effort` only expresses depth (including `none`), and `thinking_budget` sets the budget. Clear the budget when turning thinking off.
- **Response**: DashScope SSE with `X-DashScope-SSE`. The endpoint and settings determine incremental or cumulative output. No Chat stream usage option.

## DSH-managed models

Choose an existing route without entering the endpoint or credentials again. This supports single-turn streaming text only. Temperature, `maxTokens` and reasoning `effort` can be mapped. Usage comes from DSH.

Images, raw requests, non-streaming, Seed, Top P / Top K, penalties, stop sequences, tool declarations and structured output settings are unavailable here. Choose **Use direct API** and complete the connection to inspect the provider's raw HTTP request.

## Images, model info and probes

- **Images**: up to 8 local PNG, JPEG or WebP files, 10 MiB each and 20 MiB combined. Messages limits each image to 5 MiB. Use a multimodal endpoint for DashScope.
- **Catalog**: metadata lookup is not inference. Enter an ID manually if the service has no catalog. For direct model details, HTTP 404/405 triggers a paginated search of the configured catalog. It stops on the first case-sensitive ID match. An initial catalog 404/405 or no match leaves earlier details visible. **List models** still reports catalog errors. Lookups do not follow redirects or forward credentials or custom headers to a different origin.
- **Context**: the first positive integer among `max_model_len`, `context_window`, `context_length` and `max_context_length` wins. Check each top-level field before its `model_info` equivalent. `max_input_tokens`, `max_output_tokens` and `max_position_embeddings` do not replace the deployed context limit.
- **Probes**: test connectivity, image understanding, structured output, tool declarations and reasoning. DSH routes support connectivity and reasoning only. Confirm the targets and counts before sending these potentially billable inference requests. Tool probes inspect names and arguments without executing tools. Success does not establish compatibility with every version or context length.
