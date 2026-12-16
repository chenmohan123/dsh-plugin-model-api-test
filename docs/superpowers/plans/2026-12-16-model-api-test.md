# Model API Test Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 从 DSH 桌面左栏打开单轮测试，选模型即可发送，完整支持四协议的调试、保存、对比和批测。

**Architecture:** 一个 bundle，Host 对接 DSH 认证、凭据和模型服务。直接调用路径将纯请求编码、流式解码、发现与传输分开，React 页和 Host 使用同一组 TypeScript 类型。测试正文只存在于运行内存。

**Tech Stack:** TypeScript, esbuild, DSH React, Node 24+ 的 node:test 与 fetch，Zod，npm。

**Spec:** [已确认的设计](../specs/2026-12-16-model-api-test-design.md)

## Global Constraints

- `dsh-plugin-model-api-test`，MIT，`engines.dsh` 为 `^0.3.0-rc.3`。仅本地开发和安装验证，外部发布和付费实测单独授权。
- 初始用户提示词为 `请只回复 OK`，英文 `Reply with OK only.`，温度 `0`，流式开启，思考默认，120 秒，Messages 默认 `max_tokens=1024`。
- 每笔请求独立、无历史、不执行工具、不自动重试。临时输入不落盘，保存时显式记住密钥，按目标绑定。界面跟随宿主语言和主题。
- 仓库内统一 `.ts` 导入后缀，测试使用 `node --test tests/<name>.test.ts`，每个任务通过后按文件范围提交。

## Review Focus

- URL 带运营商前缀、重复版本或查询字符串时应保持目标正确。
- 流在汉字中间断开，返回累计事件或末尾错误时不得重复或误报成功。
- 切换主机、导入同名条目后，旧凭据绝不跟随。
- 仅改了一次提示词后粘贴、删除多张图片，不应覆盖用户输入。
- 一份旧的运行结束事件不得覆盖新结果，停止队列不再发起请求。

---

### Task 1: 共享契约与构建

**Files:** `src/shared/types.ts`, `src/shared/defaults.ts`, `package.json`, `tsconfig.json`, `scripts/build.mjs`, `tests/defaults.test.ts`。

**Interfaces:** `defaults(en?:boolean): Draft`、`imagePrompt(text:string, before:number, after:number, en:boolean):string`。共享类型以 `src/shared/types.ts` 为准。Host 导出 `apply(ctx)`，Client 使用宿主模块工厂。

- [x] 测试 `assert.equal(defaults().params.temperature,0)`、`assert.equal(imagePrompt('自写',0,2,false),'自写')` 及默认切换，先看缺失实现的失败。
- [x] 实现纯默认值和图片切换，构建脚本输出 `dist/index.js` 和 `dist/client.js`，React 从模块表加载。
- [x] 运行 `node --test tests/defaults.test.ts`，预期所有断言通过。提交共享接口和配置。

### Task 2: 四协议请求与单轮限制

**Files:** `src/protocols/request.ts` 及 `src/protocols/encode/`、`tests/request.test.ts`。

**Interfaces:** 消费 `src/shared/types.ts`，导出 `buildRequest(d:Draft): WireRequest`、`inferProtocol(url:string):Protocol|undefined`、`modelsUrl(d:Draft):string`。纯函数，必须可在浏览器运行。读取设计第 2、4、5 节，按原生格式生成 Body、Headers、完整 URL。密钥仅来自传入草稿，`stored` 标识不产生凭据。`params.extra` 是顶层额外 JSON。校验原始 JSON 单轮、无会话、Responses store=false，支持显式非流式。对图片数量、大小、声明类型和实际内容做一致性检查。不把远程图片地址转成本地请求。扩展错误使用可读文本。

- [x] 用四种协议真实形状编写失败测试，含 `assert.equal(buildRequest(chat).body.temperature,0)`、`assert.equal(modelsUrl(prefixed),'https://example.com/a/v1/models')`、空密钥无认证头、Responses 历史拒绝和图片。运行 `node --test tests/request.test.ts` 观察失败。
- [x] 实现地址归一化、参数映射、思考、工具声明、单轮限制和图片校验，支持认证选择及 DashScope 多模态。模板中 `params.tools` 已经是目标协议格式。Chat 使用可选 `params.thinkingFormat`。
- [x] 运行同一测试确认通过并提交指定路径。

### Task 3: 直连响应解码

**Files:** `src/protocols/response.ts` 及 `src/protocols/decode/`、`tests/response.test.ts`。

**Interfaces:** `decodeResponse(response:Response, protocol:Protocol, emit:(event:Piece)=>void, incremental?:boolean):Promise<Decoded>`。消费 `src/shared/types.ts`。仅处理成功 HTTP 响应，包括协议内失败。增量正文/思考发 Piece，原始流事件按原文发 raw，非流式原文放在 Decoded.raw。终态返回完整文本、思考、原始工具数据、用量、状态和结束原因。累计模式用 replace 标识。错误须显式失败，保留已经发送的片段。

- [x] 用真实 Response 和分片 ReadableStream 覆盖四协议 JSON、SSE、NDJSON、工具与推理块、用量、中文跨字节、提前断开和流内错误。断言 `assert.equal(result.text,'你好')`、`assert.equal(result.usage.output,6)`、`assert.notEqual(broken.status,'success')`，先运行 `node --test tests/response.test.ts`。
- [x] 实现设计第 4、6 节的流式和非流式解析。处理多行、累计、结束对象和体积上限，原始事件上限 4 MiB，正文与思考共 8 MiB。`incremental` 仅用于 DashScope，默认 true。
- [x] 重跑同一测试直至全绿并提交指定路径。

### Task 4: 存储与凭据

**Files:** `src/storage/index.ts` 及 `src/storage/` 子模块、`tests/storage.test.ts`。

**Interfaces:** 消费 `src/shared/types.ts` 和 Host `ctx.storageDomain`、`ctx.credentials`。导出 `openStore(ctx:any):Promise<Store>`。`Store` 接口与 `LibraryAction` 定义见共享类型。模型与连接分层、模板和默认偏好持久化，连接可共享。更新使用版本校验，运行前 `resolve` 仅对匹配版本和目标补插件自己的凭据，不能从页面接受任意凭据引用。明确的清除与删除，导入冲突支持跳过、复制和覆盖。导出只包含可分享字段，模板需主动包含。参考设计第 7 节。

- [x] 编写真实存储逻辑测试，替换外部 DSH 服务，断言 `assert.ok(!JSON.stringify(snapshot).includes('demo-secret'))`、`await assert.rejects(store.resolve(stale))`。覆盖导入冲突、更改地址、重启、模板和部分写入错误。先运行 `node --test tests/storage.test.ts`。
- [x] 实现符合 `storageDomain.open` 的领域规范对象及 Zod schema（仅依赖 zod，Host 注入 DSH 服务），凭据使用 `model-api-test/<id>`，只使用插件持有的记录。禁止读取其他插件数据。开关与偏好、导入导出满足共享接口。
- [x] 重跑同一测试并提交指定路径。

### Task 5: 编辑器、图片和高级参数

**Files:** `src/editor/index.tsx`, `src/editor/` 下的组件和样式、`tests/editor.test.ts`。

**Interfaces:** 消费 `src/shared/types.ts`，导出 `PromptEditor`、`Advanced`、`JsonView`，props 见 `PromptProps`、`AdvancedProps`、`JsonProps`。样式用 `import css from './editor.css'` 并在组件树内输出一次，类名 `mat-` 前缀。`t(中文,English)` 由主页面提供，页面只使用宿主 React 和主题变量。`PromptEditor` 含图片、系统折叠、提示词编辑模式及格式化。模板选择、原始模式入口由主面板处理。`Advanced` 覆盖设计第 5 节的参数、请求头、额外 JSON、原始请求体编辑和恢复。主面板调用 `onRaw()` 以当前表单产生原始草稿，退出用 `change({raw:undefined})`。`JsonView` 供结果面板使用。

- [x] 编写输入行为的纯函数测试，覆盖 `assert.equal(parseNumeric('0'),0)`、`assert.equal(parseNumeric(''),undefined)`、错误 JSON 不应覆盖源文本和图片处理。先运行 `node --test tests/editor.test.ts`。
- [x] 实现可键盘操作的双语组件和 JSON 高亮，输入期间允许临时无效并用 `invalid` 回调锁定发送。图片增删调用共享 `imagePrompt`，不覆盖手输。无需额外编辑器依赖，禁止内联执行返回 HTML。
- [x] 重跑同一测试并提交指定路径。

### Task 6: 模型发现与主动验证

**Files:** `src/discovery/index.ts`, `src/discovery/` 下的辅助模块、`tests/discovery.test.ts`。

**Interfaces:** 以 `src/shared/types.ts` 为准。导出 `discover(d:Draft, url:string, headers:Record<string,string>, signal:AbortSignal, detail:boolean):Promise<ModelInfo[]>`、`makeProbe(d:Draft, probe:Probe):Draft`、`judgeProbe(p:Probe, r:Decoded):string`。只依赖共享类型。`url` 为已拼好的列表地址，`headers` 为仅含该目标鉴权和必要自定义头的对象。`detail=true` 查询指定模型。设计第 7 节含分页去重、元数据来源、能力项目，包含工具声明，明确不执行工具。测试不使用真实服务。`judgeProbe` 返回 `observed`、`unsupported` 或 `unknown`。

- [x] 先用本地 HTTP 服务覆盖 OpenAI 基础/扩展、Anthropic、DashScope 分页与 404，`assert.equal(info.context,131072)`、`assert.equal(makeProbe(d,'vision').images.length,1)`，验证主动测试不用当前图片文字。运行 `node --test tests/discovery.test.ts` 观察用例失败。
- [x] 实现有界、可取消的模型列表及精确查询，拒绝跟随重定向，不跨站转发。主动测试五项均只构建一笔请求。内置简单图片应可解码，协议细节见设计稿。
- [x] 重跑同一测试并提交指定路径。

### Task 7: Host 和主面板集成

**Files:** `src/host/index.ts`, `src/host/run.ts`, `src/shared/jobs.ts`, `src/client/index.tsx`, `src/client/App.tsx`, `src/client/Library.tsx`, `src/client/Results.tsx`, `src/client/style.css`, `tests/integration/host.test.ts`, `tests/jobs.test.ts`。

**Interfaces:** `apply(ctx):Promise<void>` 注册 owner POST 路由，`run(d:Draft,signal:AbortSignal,emit:(e:Piece)=>void):Promise<Outcome>`。客户端对每次请求读 NDJSON，停止使用 AbortController，结果与请求分开保留。调用前由 Host 验证配置版本、域和凭据。所有测试和 UI 复用前六项的契约。

- [x] 本地模拟服务测试 `assert.equal(calls,1)`、`assert.equal(outcome.text,'OK')`、无认证、流式与取消、无 DSH 历史和脱敏，`assert.equal(started,1)` 验证并发 1 时取消后队列停止。运行 `npm test` 识别尚未实现的场景。
- [x] 完成设计第 2、3、6、7、8 节。默认一键测试、原始报文与复制、目标变更、模板管理、批量和对比按调用分离。主面板显示各目标、进度和统计，迟到事件按运行 ID 忽略。
- [x] 运行 `npm run check`、`npm test`、`npm run build`，检查桌面注册、目录读取与可用的离线交互，提交代码。

### Task 8: 开源发布候选

**Files:** `README.md`, `README.en.md`, `LICENSE`, `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, `docs/protocols.md`, `docs/development.md`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `scripts/pack.mjs`, `tests/integration/package.test.ts`。

**Interfaces:** `npm run pack:release` 在 `release/` 生成可解压安装的 ZIP 和 SHA-256。仅打入运行文件和公开材料。

- [x] 用 `assert.ok(files.includes('dist/client.js'))`、`assert.ok(!files.some(x=>x.startsWith('tests/')))` 检查真实包和插件注册。先运行 `node --test tests/integration/package.test.ts` 验证缺失产物。
- [x] 按设计第 9、10 节完成文档与打包、CI 和手动发布流程。无真实 GitHub 账号时采用项目贡献者署名，避免猜测远端地址。
- [x] 运行 `npm ci`, `npm run verify`, `npm run pack:release` 并校验产物和 Git 差异。记录实际验证范围，提交，保留在本地开发分支。

### 本地验收记录（2026-12-17）

- Windows DSH Desktop `0.3.0-rc.3` 已安装本地目录版。侧栏和主面板均注册了 `model-api-test`，只读模型目录可以正常返回。
- 四协议的流式和普通 JSON 请求均经过本机回环 HTTP 服务验证。`npm run check:desktop` 在隔离目录加载解压后的 ZIP，使用桌面运行时和离线模型适配器，检查单轮流式结果、重启读取、修改模板后的排队请求、脱敏、导出、清除凭据及卸载。
- 桌面控制授权超时，尚未实测界面显示、粘贴图片、主题切换和快捷键操作。没有调用真实云模型，也没有向 GitHub 推送或发布。
