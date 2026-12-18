# Shared Connection UX Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans or superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让模型来源和保存影响范围清楚可见，保持快速发送的操作数。

**Architecture:** 来源标签在选择、对比和管理中复用。保存界面从即将提交的同一操作计算影响，凭据绑定与地址归一化沿用 Host 规则。

**Tech Stack:** TypeScript、React、DSH、node:test、esbuild。

**Spec:** [共享连接设计](../specs/2026-12-18-connection-scope-design.md)

## Global Constraints

保留已有配置和凭据绑定格式。支持中文、英文、宿主主题与窄窗口。禁止使用用户的接口、密钥和真实模型作为测试样本。

## Review Focus

- 同名模型或同名连接需要可区分，DSH 路由单独标识。
- 只改温度、上下文或备注不触发共享警告。
- 切换目标后原凭据失效，确认页不能暴露敏感值。
- 复制模型继续使用原连接时，旧模型计入受影响对象。
- 独立连接不覆盖原连接，不继承凭据或清除原凭据。

---

### Task 1: 变更判断和保存

**Files:** `src/client/save.ts`, `src/shared/connection.ts`, `src/storage/credentials.ts`, `src/storage/schema.ts`, `src/client/SaveModel.tsx`, `src/client/Library.tsx`, `src/client/style.css`, `tests/save.test.ts`, `tests/storage.test.ts`。

**Interfaces:** `prepareSave(lib, draft, fields)` 返回标准保存操作和展示用影响范围，复用 `configDraft` 和旧凭据目标序列化。

- [x] 使用 `node --test tests/save.test.ts tests/storage.test.ts` 复现 `impact.changed` 和 `impact.confirm` 缺失或错误。用真实存储逻辑检查模型单独保存、复制和独立连接。
- [x] 实现变更判断，保存窗口分区并在共享的实际运行设置变更时确认。核对脱敏、凭据移除、取消和再编辑。
- [x] 同一命令全部通过后提交本任务。

### Task 2: 来源和管理

**Files:** `src/client/Connection.tsx`, `src/client/sources.ts`, `src/client/ModelPicker.tsx`, `src/client/model-picker.css`, `src/client/App.tsx`, `src/client/Library.tsx`, `tests/sources.test.ts`。

**Interfaces:** `modelLabel(m, lib)` 和 `sourceLabel(m, lib)` 提供模型加来源、单独来源两种形式。

- [x] 以同名模型、不同连接和 DSH 路由验证来源过滤与标签，先运行 `node --test tests/sources.test.ts`。
- [x] 接入选择器、管理列表、批测和结果，检查窄屏样式、键盘逻辑和脱敏。重跑测试并提交。

### Task 3: 发布验证

**Files:** 中英文 README、CHANGELOG、`docs/development.md`、npm 包清单和锁文件。现有 `npm run check:desktop` 消费打包后的 ZIP。

- [x] 更新文档和候选版本。完成独立体验复核、`npm run verify`、`npm run pack:release`、`npm run check:desktop`、Git 差异和 DSH 注册检查。记录实际覆盖和限制。

### 本地验证记录

172 项测试通过。独立评审提出的同名模型区分和地址路径脱敏问题均已复现并添加回归测试。在 Windows DSH Desktop `0.3.0-rc.4` 核对了插件加载、侧栏和目录读取，用临时数据验证了共享变更拦截、独立连接和凭据隔离。另用旧版和新版 ZIP 在内存中验证默认模型、已保存凭据及修改连接名称的兼容性。界面布局与键盘操作经过代码审查和逻辑测试，未在桌面实机上目视或点击验收。未调用真实模型或发布到 GitHub。
