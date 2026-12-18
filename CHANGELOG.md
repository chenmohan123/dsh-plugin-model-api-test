# 变更记录 / Changelog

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
