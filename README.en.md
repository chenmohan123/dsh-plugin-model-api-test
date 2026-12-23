# DSH Model API Test

[简体中文](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/README.md) · [npm](https://www.npmjs.com/package/dsh-plugin-model-api-test) · [Releases](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/latest) · [MIT](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/LICENSE)

Test model APIs in DeepSeek Harness. Send one prompt to several models and compare answers, latency and token usage.

![Select a model in DSH, send a prompt and review the answer and response times](https://raw.githubusercontent.com/chenmohan123/dsh-plugin-model-api-test/v0.2.17/docs/quick-test.en.png)

*Interface illustration with example connections and simulated results.* [Enlarge image](https://raw.githubusercontent.com/chenmohan123/dsh-plugin-model-api-test/v0.2.17/docs/quick-test.en.png)

## Install

Open **Plugins → Add Plugin** in DSH and install this package:

```text
dsh-plugin-model-api-test
```

Or download the plugin ZIP from [GitHub Releases](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/latest), extract it and choose **Local Directory**.

## Run your first test

Open **Model API test** in the sidebar. Select a model or choose **Direct API** and enter an endpoint and model ID.

Click **Send test** or press `Ctrl+Enter`. To check connectivity, keep the default prompt: “Reply with OK only.”

## What else can you do?

- **Compare** 2–4 models and select a result to see its answer.
- **Run a batch** with custom repeats, concurrency and delay. Check success rate, mean latency and P95.
- **Debug requests** by inspecting direct API payloads, raw responses and stream events.
- **Manage models** with shared connections, prompt templates and configuration import and export.

Use models configured in DSH, or connect to cloud or local services that support OpenAI Chat Completions, OpenAI Responses, Anthropic Messages or native DashScope.

> Requests are independent. The plugin keeps no test history. Providers may charge for calls. Uncheck **Remember** before saving a new connection if you don’t want to store its key.

## More

[User guide](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/docs/guide.en.md) · [Protocols and parameters](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/docs/protocols.en.md) · [Troubleshooting](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/docs/guide.en.md#troubleshooting) · [Development](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/docs/development.md) · [Changelog](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/CHANGELOG.md) · [Security](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/SECURITY.md)
