# 贡献指南 / Contributing

请先查看[开发说明](docs/development.md)和[协议说明](docs/protocols.md)，确认拟议改动符合单轮请求、用户主动触发和凭据保护等约束。

First review the [development guide](docs/development.md) and [protocol guide](docs/protocols.en.md). Preserve single-turn, user-initiated requests and credential handling.

## 本地准备 / Local setup

- Node.js 24 或更新版本 / Node.js 24 or newer
- npm

在仓库根目录执行 / From the repository root:

```sh
npm ci
npm run verify
npm run pack:release
```

`verify` 的脚本由项目定义为类型检查、构建和测试。运行后请检查命令退出状态及输出；不要在没有实际运行的情况下报告通过。打包命令的输出应依照脚本和本地生成结果确认。

The project defines `verify` as type checking, building, and running tests. Check the exit status and output; do not report success without running it. Confirm the packaging command's output from the script and generated files.

## 测试与模型调用 / Tests and model calls

优先为协议和 UI 行为编写可重复的本地测试，使用模拟服务、固定输入和虚构凭据。常规验证不应要求外部模型、付费 API Key 或真实用户数据。任何真实服务调用都应是单独、明确授权的操作；贡献者不应把其结果描述成普遍兼容性保证。

Prefer reproducible local tests for protocol and UI behavior, using mock services, fixed inputs, and fake credentials. Routine verification should not require external models, paid API keys, or real user data. Any real-service call must be a separate, explicitly authorized action; do not present its result as a general compatibility guarantee.

## 提交内容 / Changes

- 保持文档描述与源码、设计及实际验证记录一致。区分已实现、计划中和已验证的能力。
- 更新影响用户行为、协议映射、安全边界或兼容性的文档。
- 不提交真实密钥、用户提示词、服务商响应样本中的私人信息或本机专属数据。
- Issue 和 Pull Request 中提供最小复现步骤、环境版本及已运行的命令；贴日志前先脱敏。
- 不要在未经授权时创建远程仓库、发布 Release 或上传制品。

- Keep documentation consistent with the source, design, and actual verification records. Distinguish implemented, planned, and verified capabilities.
- Update docs when user behavior, protocol mappings, security boundaries, or compatibility change.
- Do not commit real keys, user prompts, private information from provider responses, or machine-specific data.
- Include minimal reproduction steps, environment versions, and commands actually run in issues and pull requests. Redact logs before sharing.
- Do not create a remote repository, publish a Release, or upload artifacts without authorization.
