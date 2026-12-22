# Field sources implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用户能从模型信息窗口直接判断每个数值和能力的来源。

**Architecture:** 在同一目标合并元数据时记录非实时字段的来源。以稳定代码而非翻译文案保存必要的手填标识；渲染时为具体字段生成本地化标签与说明。

**Tech Stack:** React、TypeScript、Zod、原生 CSS、node:test。

**Spec:** [模型信息逐字段来源](../specs/2026-12-22-field-sources-design.md)

## Global Constraints

沿用现有紧凑布局、12px 标签、中英文和明暗主题。保持旧配置兼容，不修改用户已存模型、不访问真实服务，保留当前功能分支和未提交内容。

## Review Focus

- 只有名称或隐藏字段来自缓存时，上下文的来源不能被误标。
- 详情、列表、旧值和手填逐字段区分；数值相同、零、false 也按本次响应优先。
- 加载中、空响应、失败与连续刷新时不能把旧数据当作实时值。
- 手填、清除、保存、复制和导入导出不能错误标记其他字段，不跨目标借用资料。
- 窄屏、长名称、价格和中英文提示保持可读，不泄露凭据或影响请求。

### Task 1: 来源合并和保存

**Files:** `src/shared/types.ts`, `src/storage/schema.ts`, `src/client/overlays.ts`, `src/client/save.ts`, `src/client/SaveModel.tsx`, `tests/overlays.test.ts`, `tests/save.test.ts`, `tests/storage.test.ts`。

**Interfaces:** `detailResult` 记录沿用字段，`modelDetails` 生成字段标签与说明，`prepareSave` 标明上下文编辑来源。

- [x] 用失败用例覆盖混合字段、旧配置、空值、重复刷新及存储往返，再实现。`node --test tests/overlays.test.ts tests/save.test.ts tests/storage.test.ts` 应全部通过。

### Task 2: 弹窗与交付

**Files:** `src/client/App.tsx`, `src/client/ui.tsx`, `src/client/style.css`, `README*.md`, `CHANGELOG.md`, `docs/development.md`, `package*.json`。

- [x] 接入刷新状态、来源行、字段小标签和说明，更新说明与版本。`npm run verify` 应全部通过。
- [x] 独立复核，执行 `npm run pack:release` 和 `npm run check:desktop` 并核对本机链接、插件状态和安装包。

终审后修复空详情查询遮蔽后续模型列表、清空唯一手填上下文后误报已有资料的问题。最终验证 v0.2.9，304/304 通过，桌面隔离验证及本机入口通过；未访问真实模型服务，未目视验收界面。
