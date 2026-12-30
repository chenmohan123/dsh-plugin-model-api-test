# Model API Test user guide

[Home](../README.en.md) · [Protocols and parameters](protocols.en.md) · [Troubleshooting](#troubleshooting) · [简体中文](guide.md)

## Install and update

Open **Plugins → Add Plugin** in DeepSeek Harness, enter `dsh-plugin-model-api-test` and install. Open **Model API test** in the sidebar.

For offline installation, download the plugin ZIP and the companion `.sha256` checksum from [GitHub Releases](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/latest). Verify and extract it to a permanent directory. In **Plugins → Add Plugin → Local Directory**, select the folder that directly contains `package.json`. To update, extract the new version and reload the plugin. GitHub source archives require a build first.

The plugin supports DSH 0.3 from `0.3.0-rc.3` and DSH 0.4 from `0.4.0-alpha.1`. If DSH 0.4 marks an older plugin incompatible, update to plugin `0.2.19` or a later compatible version. You do not need to clear the library or grant a version exemption. Shared connections and credential handling were tested in isolation, not with every provider.

## Send your first request

1. In **Quick test**, search by model name, ID or connection. The header shows the selected model while the library is open. Collapse the sidebar or narrow the window to open the grouped library from the model name. Narrow windows have separate **Input** and **Results** views.
   - Drag a group heading onto another heading or model row to move the group. Drag a model within its own group to change its position. The plugin remembers separate orders for saved models and DSH catalog rows without changing global DSH settings. Newly saved models appear first in their group, and new groups appear first in the list. Dragging is disabled while searching.
2. Choose a model, or select **Direct API**, set a protocol and enter an endpoint and model ID. Enter a key if required. Presets cover OpenAI Chat, Responses, Anthropic, native DashScope, Bailian Chat-compatible and local Ollama. Check the actual service URL before using a preset.
3. Keep “Reply with OK only.” to check connectivity or enter a question. **Preview** inspects a direct request without running inference. Click **Send test** or press `Ctrl+Enter`.
4. Read the reply under **Answer** and the timing and usage under **Stats**. **Debug** shows the request, response, stream events and answer JSON when available. Available data depends on the route and provider.

**DSH-managed models** reuse your configured routes without asking for an endpoint or key. They support single-turn streaming text only, without the provider's raw HTTP request preview. For images, raw JSON or non-streaming calls, choose **More actions → Use direct API** and complete the connection.

**Temporary connections** start with OpenAI Chat Completions, an empty system prompt, temperature `0`, streaming on and a `120`-second timeout. No address, model or key is prefilled. Messages requires an output cap, default `1024`; other protocols omit the cap unless set. Configured default models or templates load on startup.

Select a value on the parameter strip to edit temperature, maximum output, reasoning or timeout. Choose **Apply** to keep changes or cancel with Esc. See [Protocols and parameters](protocols.en.md) for authentication, endpoint detection, sampling, reasoning, structured output and image limits.

## Prompts, images and templates

- **Text and JSON**: user and system prompts keep separate drafts for each format. The first JSON user prompt is `{"instruction":"Reply with OK only."}` and the first JSON system prompt is `{}`. Changing formats or models preserves other drafts. Inactive drafts are not validated, sent or saved in a template.
- **JSON validation**: syntax errors appear after about 500 ms of inactivity. Preview and Send validate immediately. JSON is prompt content, not a complete request or a response format. Use **Text → Templates → JSON output test** to request JSON output.
- **Images**: on a supported direct connection, click **Image**, drop or paste local PNG, JPEG or WebP files. Up to 8 images, 20 MiB combined, 10 MiB per file or 5 MiB each for Messages. The model and endpoint must accept images.
- **Apply a template**: the menu lists built-in and personal templates for the current format. Built-ins replace only the user prompt. Personal templates also restore the system prompt. JSON examples cover connectivity, structured input, information extraction and data analysis.
- **Save and manage**: **Save as template…** stores both active prompts and their formats. **Manage templates…** filters by type and lets you edit, duplicate, delete or star a default. Use ↑ / ↓, Enter and Esc in inline and full-screen menus.

Drafts only live in panel memory. Resetting the form or closing the panel clears them. Save a template to keep a prompt.

## Understand the result

**Input / output tokens** appear separately in the result summary. Hover a value or focus it from the keyboard to see the total, cache and reasoning details. Cache and reasoning counts are not added again to the total. A total-only response shows `Tokens`. Missing values show `—`, and reported zero values show `0`. The plugin does not estimate missing usage or fees.

In **Answer**, live reasoning expands up to six lines, or four in narrow windows. Scroll up to pause follow and back to the bottom to resume. Reasoning folds when the answer begins unless you are reviewing earlier text or explicitly kept it open. Click the heading to expand it or **Copy reasoning** to copy everything received. Non-streamed summaries start folded. Empty sections stay hidden.

**First answer** measures time from sending to the first answer fragment. **Reasoning time (est.)** is the interval between the first nonblank reasoning and answer fragments. It excludes the first response wait and is not server compute time. **Est. speed** divides output tokens by seconds from the first content to completion. Missing inputs leave estimates unavailable.

Each mode keeps its latest result in panel memory. Edits mark it as a previous result. **Clear results** leaves input untouched. **Reset form** requires confirmation and restores defaults while clearing the current mode's results.

## Model info and probes

Open **More actions (···)** on the connection toolbar for **Model info** and **Probe**. Direct connections need an endpoint and model ID. Disabled actions explain missing fields or pending lookups. Selecting a model does not run inference.

- **Model info** retrieves metadata. On HTTP 404/405, the plugin looks for the exact ID in the configured catalog. Missing metadata is not an inference failure. Authentication, permission and rate-limit errors appear separately.
- **Source**: fresh detail values have no badge. **List** means the current catalog lookup; **Cached** means an earlier lookup or saved value. Older records with no known source appear cached.
- **Context window**: the library and header show values such as `1M` or `256K` when known. Hover for the exact value and source. Enter a positive integer in **Model info → Local context window → Edit**, then save. The local value wins for display; refresh changes only server data. Choose **Reset to server → Save settings** to undo an override. Viewing does not save. For a temporary target, **Apply to draft** and then **Save model**. This changes neither the server limit nor the request.
- **Probe** sends separate example requests and may incur charges. Check the targets and counts first. DSH routes only support connectivity and reasoning probes. Image, structured output and tool declaration probes need a direct connection.

## Save models and share connections

Under **Manage models → Saved models**, choose **Use** to load a model in Quick test and **Edit** to change its settings. The star toggles the default. **More actions** offers duplication and deletion. A copy is created only on save. Deletion asks you to confirm the item.

Display name, context, notes and generation settings belong to a model. The alias, protocol, endpoints, path, authentication, headers, saved credentials and timeout belong to a connection. Use **+** beside the connection to add a model. Check linked models under **Manage models → Connections**.

- **Change one model's parameters**: choose **Update model**. Save directly when the connection is unchanged.
- **Save a second preset on the same service**: choose **Save as new** and **Use existing**.
- **Change the address for this model only**: choose **New connection**. The original stays unchanged and its saved credentials are not copied.
- **Change every linked model's address**: choose **Use existing → Review changes**. Check the fields and affected models. Changing the target removes old credentials. A different target or non-private header such as a tenant ID invalidates previous service metadata on related models. Renaming or changing only the timeout does not.

**Remember credentials**: on a new direct or separate connection, **Remember the API key and private headers entered here** is checked by default when you enter credentials. Uncheck it for temporary use. It is hidden for DSH-managed models or when no new credentials were entered.

**Replace or clear**: existing connections do not save new input by default. An unchanged target keeps the old credentials. Replacing overwrites the entire set, including removal of omitted keys or private headers. Unchecking does not delete saved credentials. Choose **Clear saved credentials… → Clear credentials and save** to remove them. A target change that removes old credentials also requires confirmation.

**Import and export**: use the **Import / Export** tab in **Manage models**. Personal templates are optional. Model configuration excludes prompts, images, raw requests and answers. Export filters recognized credentials; still review custom fields, notes and templates before sharing.

## Compare and batch

**Compare** accepts 2–4 targets. Use the sidebar or **Select models** to select several targets. With **Current form** checked, the model name at the top of the form switches just that target. To switch to a model already selected in this group, first remove it from the list.

For example, select library models A (current form) and B in Compare, then switch to B in Quick test. Both A and B remain selected when you return to Compare. The library entry is retained, not temporary input. A manual draft without a library entry cannot be retained separately. If the current form overlaps a checked target, the panel flags it and counts it once.

**Batch** accepts one or more targets. Defaults are 3 runs per model, concurrency 1 and a 0 ms delay. A batch can send up to 100 requests. Stop a row or the whole queue. Compare summaries and individual batch runs both show input and output tokens. Hover or focus a value for its breakdown. Mixed known and unknown usage indicates how many runs reported each field. Success rates exclude cancellations and latency counts successful calls only. Batch results keep metrics, matches and errors rather than full answers or wire data.

**Share temperature and output limit**: a shared output limit takes priority over conflicting fields in each target's extra JSON. Leave it blank to keep individual limits. For example, a shared limit of `64` overrides a saved `max_tokens: 4096` for the run without modifying the saved value.

Before sending, expand **Parameters** in the confirmation dialog to check addresses, settings and the total call count. Unrelated template and preference changes leave queued requests running. Model, connection or credential changes stop the queue from using an outdated target. Select a row in the summary to update **Execution details** below.

## Data and costs

Only the current input is sent. Requests do not include prior turns, retry automatically or execute returned tools. Providers receive the input and may process, retain or charge for it. Check the remember setting when saving a new connection. DSH manages credentials; local protection depends on the operating system account and does not guarantee disk encryption.

The assistant's read-only catalog tool can list display names, model IDs and route names. It cannot run tests or read credentials, addresses, prompts or answers. Keep credentials, private prompts and unredacted payloads out of public issues, logs and screenshots.

## Troubleshooting

- **Model list returns 404**: some gateways only support generation. Type the model ID or set **Parameters → Endpoint, authentication & headers → Model list URL**.
- **HTTP 400**: check **Debug → Request** and remove incompatible temperature, reasoning or length fields before retrying.
- **401 / 403**: check the address, authentication scheme, key and model access. Re-enter credentials when changing targets.
- **429**: check quota and concurrency. Reduce parallelism or increase the delay between batch requests.
- **Unknown context length**: the provider may not expose it. Enter a known value in Model info. The plugin does not automatically send long requests to probe the limit.

[Protocols and parameters](protocols.en.md) · [Development](development.md) · [Contributing](../CONTRIBUTING.md) · [Security](../SECURITY.md) · [Changelog](../CHANGELOG.md) · [MIT](../LICENSE) · [Third-party notices](../THIRD_PARTY_NOTICES.md)
