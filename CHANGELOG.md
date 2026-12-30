# 变更记录 / Changelog

## [0.2.22](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/tag/v0.2.22) · 2026-12-30

- 修复已保存模型与 DSH 目录同时显示时拖动失败的问题。两种顺序分别保存在插件内，拖动分组也可以在模型行上松手。
- 修复排序后无法保存当前表单，以及旧模型库删除组内首个模型时分组跳位的问题。
- Saved models and DSH catalog rows now reorder independently in the plugin. Groups can be dropped on model rows.
- Reordering no longer makes the current draft stale. Removing the first model in an older library keeps its group in place.

## [0.2.21](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/tag/v0.2.21) · 2026-12-30

- 模型库的分组和组内模型改为按保存的顺序显示：可拖动分组标题调整分组顺序，也可在同一分组内拖动模型调整顺序。新保存的模型排在最前，新连接的分组也排在最前；拖动结果会保存，搜索时暂不启用拖动。
- The model library now keeps an explicit saved order for groups and their models. Drag a group heading to reorder groups, or drag a model within its group to reorder models. Newly saved models and new connection groups appear first. The order persists, and dragging is disabled while searching.

## [0.2.20](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/tag/v0.2.20) · 2026-12-30

- 思考开关改为同时控制顶层的 `enable_thinking` 和 `chat_template_kwargs.enable_thinking`，兼容两种读取方式；`reasoning_effort` 只表示深度并原样发送，`none` 可与开启的思考组合。关闭思考时不再强制清空深度。
- The reasoning switch now controls both top-level `enable_thinking` and `chat_template_kwargs.enable_thinking`, so hosts reading either field agree. `reasoning_effort` only expresses depth and is sent verbatim; `none` can pair with thinking enabled. Turning thinking off no longer requires clearing the effort.

## [0.2.19](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/tag/v0.2.19) · 2026-12-24

- 支持 DSH `0.4.0-alpha.1` 起的 0.4 系列，保留 `0.3.0-rc.3` 起的 0.3 系列支持。修复升级后插件被版本检查拦截的问题，无需版本豁免或数据迁移。
- Added support for DSH 0.4 starting at `0.4.0-alpha.1` while retaining 0.3 support from `0.3.0-rc.3`. The plugin no longer fails the version check after this upgrade. No exemption or data migration is required.

## [0.2.18](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/tag/v0.2.18) · 2026-12-23

- 测试结果直接分列显示输入和输出 Token。总量仍可查看，悬停可展开缓存与思考明细。批量汇总注明用量覆盖次数，不估算缺失值。
- Results now separate input and output tokens. Keep the total available with cache and reasoning details on hover. Batch summaries show usage coverage without estimating missing values.
- DSH 托管请求在取消、超时或中断后保留此前已返回的用量。
- DSH-managed calls retain previously reported usage after cancellation, timeout or interruption.

## [0.2.17](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/tag/v0.2.17) · 2026-12-23

- 修复管理模型和个人模板的「复制 / 删除」菜单出现在窗口左上角的问题。菜单与所在行的三点按钮右对齐，下方空间不足时向上展开。
- Fixed the Duplicate / Delete menu appearing at the top left of the window. Model and personal template menus now align to the row’s More actions button and open above it when needed.

## [0.2.16](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/tag/v0.2.16) · 2026-12-22

- 中英文首页各用一张 DSH 快速测试示意图展示操作流程，优先说明 npm 安装方式。完整使用指南、常见问题和按协议整理的参数说明移至独立文档。插件功能不变。
- Each language now has a shorter introduction, one illustrated DSH quick test and npm-first installation steps. Detailed guidance, troubleshooting and protocol-specific parameters are in separate guides. No runtime changes.

## [0.2.15](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/tag/v0.2.15) · 2026-12-22

首次公开发布。以下 0.1.0–0.2.14 是合入此版本的开发记录，未单独发布。

First public release. The earlier 0.1.0–0.2.14 entries describe development builds included here, not separate public releases.

- 快速测试中，左侧模型库展开时顶部只显示当前模型信息；侧栏收起或窗口较窄时，点击顶部模型名称即可打开分组模型库。对比和批量测试保留当前表单的单选入口，与测试目标多选分开。
- Quick test shows a read-only model header when the sidebar is visible. With a collapsed sidebar or a narrow window, select the model name to open the same grouped library. Compare and Batch keep current-form switching separate from target selection.
- 再次点击「手填 API」保留当前临时连接。单选时空搜索回车不会误选首项。切换模型后，其他测试模式保留原已选的模型库记录。
- Selecting Direct API again keeps the temporary connection. Enter in an empty single-select search no longer picks the first result. Other modes retain their selected library models when switching.

## 0.2.14 · 待发布 / Unreleased

- 保存模型时改用复选框。新建直连或独立连接时，默认勾选记住本次输入的密钥和敏感请求头；使用已有连接时默认不替换。清除已保存的凭据须另行确认。
- Replaced the credential dropdown with a checkbox. New direct and separate connections default to remembering entered credentials on save. Existing connections default to keeping their credentials. Clearing saved credentials requires confirmation.

## 0.2.13 · 待发布 / Unreleased

- 模型库和顶部下拉列表不再加粗选中的名称。快速测试在左侧原位显示勾选图标，顶部列表为勾选图标预留固定空间，避免切换时挤压长名称。
- Model names keep the same font weight when selected. Quick test swaps the leading icon in place, and the top picker reserves space for its checkmark so selection does not squeeze long names.

## 0.2.12 · 待发布 / Unreleased

- 多模型对比、批量测试和能力验证将汇总表与执行详情分成上下两张卡片。选择表格行可切换详情，模型名称和脱敏地址分行展示，批量请求逐次显示 HTTP 状态。快速测试保留单卡片。
- Comparison, batch and probe results now separate the summary table from the selected execution details. Model names and masked destinations appear on separate lines. Batch HTTP codes are shown per run. Quick test keeps a single card.

## 0.2.11 · 待发布 / Unreleased

- 移除请求地址右侧的关联模型数量和下拉框。可从左侧模型库或顶部模型名称切换模型，在「管理模型 → 连接」查看关联数量。
- Removed the linked-model count and dropdown from the request address bar. Switch models in the library or the top picker. Linked counts remain under **Manage models → Connections**.

## 0.2.10 · 待发布 / Unreleased

- 模型库和快速测试顶部显示上下文容量，悬停查看准确数值与来源。模型信息可直接编辑本地窗口或恢复跟随服务端。两者分开保存，刷新不覆盖本地值，不改变推理请求。
- The model library and Quick test header now show context capacity with exact counts and sources on hover. Edit the local window in Model info or follow the server. Local and server values are stored separately; refreshing keeps overrides and never changes inference requests.

## 0.2.9 · 待发布 / Unreleased

- 「模型信息」按字段标明「列表」「缓存」「手填」，替代笼统的「API + 已有资料」。本次详情直接返回的值不加标签。手填上下文的标记随模型保存和导出，不影响其他字段。
- Model info now labels individual values as **List**, **Cached** or **Manual** instead of combining sources in one label. Fresh detail values have no badge. Manual context markers survive saves and exports without relabeling other fields.

## 0.2.8 · 待发布 / Unreleased

- 直连模型详情返回 404 或 405 时，自动按模型 ID 精确查找原配置的模型列表。列表也不可用或未匹配时，保留当前目标的已有资料，不把资料缺失误报为推理失败。认证、权限、限流等错误仍单独显示。
- 识别本地服务的 `max_model_len` 和 `max_context_length`，将位置编码长度与实际上下文上限分别展示。
- 共享连接切换到其他地址或租户时不再沿用原服务的模型资料；刷新出错时明确标注已有资料。
- Direct model lookups now fall back to the configured list on HTTP 404 or 405 and match the exact model ID. Missing metadata no longer looks like a failed inference. Authentication, permission and rate-limit errors remain visible.
- Recognize `max_model_len` and `max_context_length` and display position embeddings separately from the deployed context window.
- Invalidate previous metadata when a shared connection changes endpoint or tenant, and label previous values on refresh errors.

## 0.2.7 · 待发布 / Unreleased

- 连接栏的「更多操作」与「预设」改用右对齐的自定义菜单。缺少接口地址或模型 ID、正在获取模型信息时，相关操作置灰并显示原因。DSH 托管模型不要求手填地址。
- 菜单与右侧边界留出 16px，支持窄屏换行、向上展开及键盘导航。保留六个服务商预设和原有验证确认步骤。
- 高度不足时，禁用原因优先显示在菜单顶部；全部操作不可用时仍可用键盘滚动。极窄窗口下模型来源与操作分行显示。
- More actions and Presets now open right-aligned menus. Disabled model actions explain missing fields or a pending lookup. DSH-managed models do not require a manual endpoint.
- Menus keep a 16px right margin, wrap on narrow screens and open above the button when space is limited. Keyboard navigation, all six presets and probe confirmation remain available.
- Short menus show the reason for disabled actions first and still allow keyboard scrolling when all actions are disabled. In very narrow windows, the model picker gets its own row.

## 0.2.6 · 待发布 / Unreleased

- 提示词菜单将「内置模板」与「我的模板」分组显示，空分组自动隐藏。保存和管理操作独立放在底部。「已保存」仅在收起时短暂显示。
- 普通和全屏编辑器共用菜单，支持键盘导航。套用模板时保留全屏状态和正在读取的图片。
- The prompt menu groups built-in and personal templates, omits empty groups and keeps Save and Manage separate. The brief Saved message appears only on the closed button.
- The same keyboard-accessible menu works inline and in full screen. Applying a template keeps the editor open and preserves pending image reads.

## 0.2.5 · 待发布 / Unreleased

- 弹窗、菜单和参数抽屉统一使用浅色白底、深色中性灰底。模型选择器根据可用宽度收窄，区分悬停、键盘焦点和已选项。
- 管理模型将「使用」与「编辑」分开。星标设置默认项，更多菜单提供复制和删除。模型信息折叠未提供的字段，保留明确的能力判断。
- Dialogs, menus and the parameter drawer share a neutral surface in both themes. The model picker adapts to the available width and distinguishes hover, keyboard focus and selection.
- Use and Edit are separate actions. Stars control defaults. More actions groups Duplicate and Delete. Model info collapses missing fields and keeps explicit capability values visible.

## 0.2.4 · 待发布 / Unreleased

- 用户和系统提示词分别保留文本、JSON 草稿。切换输入模式不会转换或清空另一份内容。输入停顿 500 毫秒后检查 JSON，发送、预览和保存模板前立即校验。
- 模板菜单跟随用户提示词输入类型，管理窗口支持按类型筛选。新增四个 JSON 输入示例；旧版 JSON 模板更名为「JSON 输出测试」，保留原有 ID 和默认项。
- User and system prompts now retain independent text and JSON drafts. JSON feedback waits for 500 ms of inactivity. Sending, previewing and saving a template validate immediately.
- The template picker follows the user prompt mode. Filter all templates by type, try four JSON inputs or use the existing JSON output test with its original ID.

## 0.2.3 · 待发布 / Unreleased

- 手动保持思考区展开并滚回末尾后，正文开始输出再切换标签或模型，仍可回到思考末尾。
- 只收到空白片段时隐藏「复制回答」；有正文后，复制保留原始缩进与换行。
- Preserve the end position of manually expanded reasoning across tab and model switches after the answer starts. Hide **Copy answer** for whitespace-only replies without trimming actual answers.

## 0.2.2 · 待发布 / Unreleased

- 流式思考内容或摘要自动展开，正文开始时自动收起。桌面最多显示 6 行，窄窗 4 行。上滚回看暂停跟随，手动展开、收起与阅读位置按请求分别保留。
- 标题和统计页显示从首段有效思考到首段正文的估算耗时。无有效时间区间时不显示估值；停止或中断仍可查看已收到的内容。
- Streamed reasoning or summaries open automatically and fold when the answer starts. View up to six lines (four on narrow screens). Scrolling up pauses follow; manual toggles and scroll positions are kept per request.
- The header and Stats show the observed reasoning-to-answer interval when measurable. Partial content remains available after cancellation or interruption.

## 0.2.1 · 待发布 / Unreleased

- 流式 Chat Completions 默认请求 Token 用量。已保存的「关闭」设置仍然有效；不支持此参数的网关可选「不发送该字段」。
- Streaming Chat Completions now requests token usage by default. Existing exclusions are respected. Select **Omit field** for gateways that reject this option.

## 0.2.0 · 待发布 / Unreleased

- 改用紧凑控制台：左侧模型库按连接分组，可搜索、折叠、在同一连接上添加模型。窄窗口可在输入和结果间切换。正文 14px，操作及辅助信息 12–13px。
- 参数条直接打开对应设置，应用前可取消修改。连接未变时收起保存窗口中的连接详情。每种测试模式保留最近一轮结果，可单独清除；重置表单需要确认。
- 对比和批测使用同列指标表，按模型查看回答、统计和调试信息。发送前检查等效目标并显示请求次数；停止全部剩余任务不再等待后续间隔。
- Compact console with a searchable, collapsible connection tree, a responsive input/results switch, 14px text and 12–13px secondary controls.
- Review parameter edits in a drawer before applying. Unchanged connection details collapse on save. Each mode retains its last result in memory. Clear results independently or confirm a form reset.
- Compare or batch-test models in a metrics table. Inspect each model, check for equivalent targets before sending, and cancel remaining requests without waiting for the batch interval.

## 0.1.1 · 待发布 / Unreleased

- 模型选择器支持按显示名、模型 ID 和连接名搜索。选择器、管理列表和对比目标都标明来源。
- 保存窗口分开显示模型与连接设置。修改共享调用设置时可核对变更和受影响的模型，或改用独立连接。只改连接名称会保留地址、凭据和排队中的请求。
- Added model and connection search, with source labels in the picker, management and comparison views.
- Separated model settings from connection settings. Review changes that affect other models or choose a separate connection. Renaming a connection preserves the endpoint, credentials and queued requests.

## 0.1.0 · 待发布 / Unreleased

- 新增左栏「模型测试」，选择已有模型或填写临时地址即可发送一次独立请求。支持四种直连协议和已配置的 DSH 模型。
- 增加图片粘贴与选择、文本和 JSON 编辑、可选思考与采样设置、原始请求编辑和脱敏 cURL。
- 支持模型发现与五项主动验证、流事件、耗时和用量统计、停止生成、多模型对比及批量测试。
- 支持共享连接、可选凭据保存、模型和模板管理、配置导入导出。
- 提供中英文说明、MIT 许可、离线测试、GitHub Actions 验证及 ZIP 与 SHA-256 打包流程。

- Added one-shot tests for four direct protocols and configured DSH routes in a dedicated sidebar panel.
- Added multimodal input, JSON editing, reasoning and sampling controls, raw requests and redacted cURL.
- Added model discovery, five explicit probes, streaming diagnostics, latency and token metrics, cancellation, comparison and batch runs.
- Added shared connections, optional credential storage, templates, model management and portable configurations.
- Included bilingual documentation, MIT licensing, offline tests, CI and reproducible release archives with SHA-256 checksums.
