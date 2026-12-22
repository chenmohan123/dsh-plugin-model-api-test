# Prompt drafts implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 文本与 JSON 切换不报无关错误、不丢内容；选择和保存模板时模式一致。

**Architecture:** 面板状态分开保存活动 Draft 与非活动提示词，不改请求结构。模板按既有 userMode 分类，systemMode 独立。延时提示与同步提交共用安全的行列诊断。

**Tech Stack:** TypeScript、React、CSS、node:test，沿用 DSH 插件构建。

**Spec:** [已确认的提示词方案](../specs/2026-12-21-prompt-drafts-design.md)

## Global Constraints

中英界面、12–14px、主界面不加行、仅当前模式参与请求。保留原有配置、默认模板 ID、附件和协议。仅离线测试。

## Review Focus

- 保留空串、无效片段、缩进、大数字和独立的系统草稿。
- 换模型、添加图片、应用模板或编辑原始请求时不发送备用内容。
- 连续输入、切换和快速提交不能使用过期错误或漏校验。
- 保留旧 JSON 输出文本模板、混合输入模式和默认项。
- 模板保存、复制、导出只含当前提示词，不含凭据、模型参数、附件或备用草稿。

### Task 1: 草稿及校验

**Files:** `src/client/prompts.ts`, `src/client/App.tsx`, `src/client/state.ts`, `src/editor/index.tsx`, `src/editor/TextEditor.tsx`, `src/editor/json.ts`, `src/shared/defaults.ts`, `tests/prompts.test.ts`。

**Interfaces:** `promptForm(draft, templateId?)`、`editPromptForm(form, patch, en)`、`promptIssue(prompt, t)`。新草稿放在活动 Draft 外，换模型只替换活动 Draft。

- [x] `node --test tests/prompts.test.ts` 先验证首次输入、往返切换和 500ms 校验缺失。
- [x] 实现两组独立的文本/JSON 编辑状态、恢复默认、同步提交拦截；聚焦测试通过。

### Task 2: 模板及交付

**Files:** `src/shared/defaults.ts`, `src/client/prompts.ts`, `src/client/App.tsx`, `src/client/Library.tsx`, `src/client/style.css`, `tests/prompts.test.ts`, `tests/storage.test.ts`, `README*.md`, `CHANGELOG.md`, `docs/development.md`, `package*.json`。

- [x] 先验证两类模板、旧默认、混合模式及保存重载；实现分类与示例、模板管理和提交校验。
- [x] 运行 `npm run verify`、`npm run pack:release`、`npm run check:desktop`；独立复核后验证本机插件及安装包。

复核记录：v0.2.4，246/246 项离线测试通过；补充了保存模型不受提示词 JSON 编辑时序影响的回归测试，以及快捷保存模板后的短暂成功反馈。验证使用离线请求和隔离存储，未操作外部模型，未实机目视验收。
