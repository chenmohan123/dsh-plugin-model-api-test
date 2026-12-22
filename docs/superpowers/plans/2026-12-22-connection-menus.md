# Connection menus implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 解释右上角不可用的模型操作，并让更多操作和预设都有足够的右侧留白。

**Architecture:** 提取模板菜单内现有的顶层定位、键盘和焦点逻辑。连接栏继续使用已有的草稿、模型查询、验证与切换回调。

**Tech Stack:** React、Popover API、TypeScript、CSS、node:test。

**Spec:** [连接栏菜单](../specs/2026-12-22-connection-menus-design.md)

## Global Constraints

保留中英文、明暗主题和原有功能。仅在当前链接的插件工作区修改，不提交、不发布、不使用真实服务或用户数据。

## Review Focus

- 直连三种缺失组合、空白字符、等待状态均能看到原因；API Key 不参与判断。
- DSH 无需 URL，已保存和共享连接原有操作不丢失，验证不跳过确认。
- 右边界至少 16px、按钮间距 6px，窄屏和英文长标签不截断。
- 全部禁用时仍可打开、阅读和退出，导航不触发禁用项或发送。
- 预设的协议、凭据隔离和草稿保持，模板菜单的键盘、定位与全屏行为不回退。

### Task 1: 菜单状态和位置

**Files:** `src/client/routeSummary.ts`、`src/client/templateOptions.ts`、`src/client/menu.ts`、`tests/connectionMenus.test.ts`、`tests/templateMenu.test.ts`。

**Interfaces:** `modelActionHint(d,waiting,t)`、`presetDraft(d,id)`、`menuPlacement(anchor,viewport,size,footerHeight,align)`。

- [x] 新增处于空表单、部分填写、托管、查询、预设切换和右边界的回归用例，确认缺失行为。实现后 `node --test tests/connectionMenus.test.ts tests/templateMenu.test.ts tests/routeSummary.test.ts` 零失败。

### Task 2: 连接工具栏与交付

**Files:** `src/client/ToolbarMenu.tsx`、`src/client/TemplateMenu.tsx`、`src/client/Connection.tsx`、`src/client/Console.tsx`、`src/client/App.tsx`、`src/client/model-picker.css`、`src/client/style.css`、`README*.md`、`CHANGELOG.md`、`docs/development.md`、`package*.json`。

- [x] 共用浮层、规范禁用提示和图标，保留六项预设与其他连接操作。运行 `npm run verify`，期望全部通过。
- [x] 独立复核、`npm run pack:release`、`npm run check:desktop`，核验安装包和本机插件活动状态。

复核收尾：短屏优先展示不可用原因，全禁用时允许键盘滚动；连接栏宽度不超过 280px 时模型来源独占一行。v0.2.7 最终 275/275 项测试通过，桌面隔离验证、安装包、本机加载检查通过。未实机目视确认。
