# Adaptive Model Picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 删除重复下拉列表，按侧栏可见性和测试模式复用分组模型库。

**Architecture:** 根据模式和宽度决定顶部是否能切换，用对话框用途决定单选或多选。原顶部组件仅呈现摘要和可选触发器，搜索与选中态统一由 ModelTree 处理。

**Tech Stack:** React、TypeScript、CSS、node:test。

**Spec:** [自适应模型切换](../specs/2026-12-22-adaptive-picker-design.md)

## Global Constraints

保留当前 feature/model-api-test 中的未提交内容，不提交或发布。不访问个人配置或外部模型服务。沿用 780px 窄屏阈值、双语和主题样式。

## Review Focus

- 宽屏快速测试仅在模型库折叠时显示可操作的顶部入口。
- 窄屏和折叠侧栏时复用分组模型库，保留手填、星标、容量和搜索。
- 多选目标与当前表单单选互不混淆，切换保留旧目标，并明确提示而非重叠选择。
- 切换、取消及重新选择保留提示词、图片和原始请求保护。
- 键盘、焦点、长名称、运行中禁用和中英文界面保持可用。

### Task 1: 自适应入口与统一模型库

**Files:** `src/client/{App,Connection,Console,ModelPicker}.tsx`、`src/client/{consoleState,sources,routeSummary}.ts`、`src/client/{model-picker,style}.css`、`tests/{console,sources,routeSummary}.test.ts`。

- [x] 先验证入口、单选多选隔离、键盘与分组搜索，再接入界面并删除旧浮层及其定位逻辑。运行 `node --test tests/console.test.ts tests/sources.test.ts tests/routeSummary.test.ts tests/connectionMenus.test.ts`，预期零失败。

### Task 2: 文档与交付

**Files:** 双语 README、变更记录、开发说明和包版本。

- [x] 更新双语使用说明，运行 `npm run verify`，预期零失败。
- [x] 独立复核、打包、桌面隔离检查和本机启用核验。
