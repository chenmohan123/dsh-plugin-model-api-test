# Template menu implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在紧凑工具栏中清楚区分内置模板、个人模板和两项操作。

**Architecture:** 复用既有模板过滤与应用逻辑。菜单使用浏览器顶层浮层，普通与全屏编辑共用，独立计算边缘位置和键盘移动。

**Tech Stack:** React、TypeScript、Popover API、CSS、node:test。

**Spec:** [提示词模板菜单](../specs/2026-12-22-template-menu-design.md)

## Global Constraints

双语和明暗主题，12/14/13px，180–240px 且不超出视口。不提交或发布，不访问真实模型，不覆盖用户原有编辑。

## Review Focus

- 仅展示当前用户模式，空个人组隐藏，同名或与命令同名的模板不串用。
- 标题和成功反馈不是候选项，保存与管理入口不受模板数量影响。
- 长名称、长列表、边缘触发及窄视口不遮挡操作。
- 键盘导航跨组且不误发送，Esc 只收起当前菜单。
- 应用模板不退出全屏、不打断附件读取；保留另一份草稿。

### Task 1: 分组、键盘和位置

**Files:** `src/client/templateOptions.ts`、`tests/templateMenu.test.ts`。

**Interfaces:** `templateSections(saved,mode,en)`、`menuKey(event,index,count)`、`menuPlacement(anchor,viewport,size)`。

- [x] 先测分组、同名、跳过标题、快捷键和边界定位；旧行为应失败。实现后 `node --test tests/templateMenu.test.ts tests/prompts.test.ts` 零失败。

### Task 2: 工具栏菜单和交付

**Files:** `src/client/TemplateMenu.tsx`、`src/client/App.tsx`、`src/client/style.css`、`src/editor/index.tsx`、`src/editor/editor.css`、`README*.md`、`CHANGELOG.md`、`docs/development.md`、`package*.json`。

- [x] 接入第一步的分组、定位和键盘逻辑，底部独立操作，移除旧模板选择框和专用样式。复用保存、管理及反馈路径，不重挂编辑器。
- [x] `npm run verify`、`npm run pack:release`、`npm run check:desktop` 均成功，独立复核并验证本机链接、入口和包内容。

交付：v0.2.6，266/266 离线测试通过。复核后补充异步加载时保持当前菜单项焦点，以及按操作区实际高度保留底部入口的测试。本机已启用，未操作实机界面进行目视确认。
