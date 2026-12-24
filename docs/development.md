# 开发说明 / Development Guide

本仓库使用 TypeScript、npm、Node.js `node:test`、esbuild 和 DSH 插件清单。`package.json` 当前声明插件版本 `0.2.19` 和 DSH 引擎范围 `^0.3.0-rc.3 || ^0.4.0-alpha.1`。具体兼容性以实际验证记录为准。开发要求 Node.js 24 或更新版本。

This repository uses TypeScript, npm, Node.js `node:test`, esbuild, and a DSH plugin manifest. `package.json` declares plugin version `0.2.19` and DSH engine range `^0.3.0-rc.3 || ^0.4.0-alpha.1`. Check the verification records for tested versions. Development requires Node.js 24 or newer.

## 获取依赖与验证 / Install dependencies and verify

从仓库根目录运行 / From the repository root, run:

```sh
npm ci
npm run verify
npm run pack:release
```

`verify` 检查源码和测试类型、构建两端入口并运行离线测试。`pack:release` 在 `release/` 生成可解压安装的 ZIP 和同名 `.sha256` 校验文件。解压目录不需要安装依赖。开发时也可以直接在 DSH 插件管理器选择构建后的仓库根目录。修改后执行 `npm run build` 并在 DSH 重新加载插件。

`verify` checks source and test types, builds both entry points and runs offline tests. `pack:release` creates an installable ZIP and companion `.sha256` file in `release/`. The extracted plugin requires no dependency installation. For development, link the built repository directory through DSH Plugins. Rebuild and reload the plugin after changes.

在 DSH 桌面开发会话中执行 `npm run check:desktop`，可进一步验证刚生成的 ZIP。脚本先调用 DSH 的版本检查函数，验证本地和打包清单均无需豁免，再在临时目录使用桌面版自带的 Cordis、存储、凭据和连接服务，测试离线模型响应、保存、重启读取、脱敏预览、导出、清除凭据和卸载。两个模型共用一条连接时还会验证改名、未确认的地址修改被拦截，以及拆分后的凭据隔离。测试使用虚拟凭据，不修改当前用户配置，也不发送外部请求。此步骤不覆盖桌面界面交互。

Inside a DSH Desktop development session, run `npm run check:desktop` after packaging. This checks both manifests with Desktop's version gate without exemptions, then verifies the ZIP using Desktop's Cordis, storage, credential and connection services in a temporary directory. It checks offline streaming, saves a fixture, reloads it, verifies the masked preview and export, clears the dummy credential, and unloads the plugin. It also checks that a shared connection can be renamed, an unconfirmed endpoint change is blocked, and a separate connection does not inherit saved credentials. No user profile or external service is needed. It does not exercise the desktop UI.

## 发布步骤 / Preparing a release

1. 核对 MIT 署名、版本号、变更记录、已验证的 DSH 版本和两份 README 的主图、下载链接。主图使用示例数据，不作为真实服务商的测试证据。
2. 在 GitHub 创建对应版本的 Git 标签，例如 `v0.2.19`。可手动运行 **Prepare draft release**，指定已有标签；也可将同一提交生成的 ZIP 和 SHA-256 校验文件上传到草稿。
3. 核对下载的 ZIP 与本地验证过的包一致，在干净环境验证安装和卸载，写明已知限制后再发布。
4. npm 发布前执行 `npm pack --dry-run`，核对构建入口、清单、语言文件、主图、说明与许可。只发布已核对的版本，不要将源码归档当作可安装包。

Check attribution, version, release notes, DSH compatibility and README links. The cover uses illustrative data. Tag the release commit, then dispatch **Prepare draft release** or upload its verified ZIP and checksum to a draft. Verify the downloaded ZIP in isolation and document any limitations. Inspect `npm pack --dry-run` before publishing the npm package.

## 代码边界 / Code boundaries

- `src/shared/types.ts` 定义连接、草稿、请求、响应、结果、模型资料、保存条目和主动探测等共享类型。
- 设计将 Host 的 DSH 路由和直连请求分开：直连请求使用当前目标连接；DSH 管理路由使用宿主提供的模型调用服务。不要混用两个来源的凭据。
- 每次调用只包含当前输入，不携带上一轮历史。模型返回的工具调用数据用于展示或检查，不由插件执行。
- 请求、错误信息、复制内容和测试样本不得泄露密钥。只在本地模拟服务中测试协议和失败路径；默认验证不依赖真实模型或付费服务。
- 对于设计或实现尚未完成的功能，文档应明确标记为计划中，不要用规划内容代替实现或验证证据。

- `src/shared/types.ts` defines shared types for connections, drafts, wire requests, decoded results, outcomes, model metadata, saved records, and explicit probes.
- The design separates DSH-managed routes from direct requests: direct requests use the selected connection, while DSH routes use the host-provided model service. Do not mix credentials from these sources.
- Each call contains only the current input, without prior-turn history. Tool-call data returned by a model is displayed or inspected; the plugin does not execute it.
- Requests, errors, copied content, and test fixtures must not expose credentials. Test protocols and failure paths with local mock services; routine verification must not depend on real models or paid services.
- Mark unfinished designed or implemented features as planned. Do not present plans as implementation or verification evidence.

## 发布包与验证边界 / Release package and verification boundary

安装用户可使用本地生成的 `dsh-plugin-model-api-test-0.2.19.zip`，或从 [GitHub Releases](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases) 下载。解压后，在 DSH 的 **插件 → 添加插件 → 本地目录** 选择直接包含 `package.json` 清单的目录。GitHub 自动生成的源码压缩包需要先构建。

Build `dsh-plugin-model-api-test-0.2.19.zip` locally or download it from [GitHub Releases](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases). Extract it and use DSH's **Plugins → Add Plugin → Local Directory** to select the directory containing the `package.json` manifest. GitHub source archives require a build first.

真实服务商测试、实际桌面兼容性、发布包安装和 GitHub 发布状态必须分别记录实际证据。本地单元测试、manifest 中的版本范围或生成 ZIP 本身都不能替代这些验证。

Record real-provider tests, desktop compatibility, installation of the release package, and GitHub publication status separately with actual evidence. Local unit tests, a manifest version range, or a generated ZIP do not substitute for those checks.
