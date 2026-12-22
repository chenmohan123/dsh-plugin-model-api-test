# Neutral overlays implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 统一模型测试浮层，消除蓝灰底与白色按钮的反差，精简模型操作和元数据展示。

**Architecture:** 共用插件内的主题变量，保留原生对话框与编辑器。管理动作复用已有保存模型和共享变更校验；模型资料由纯函数区分已知值和未提供项。

**Tech Stack:** DSH React、CSS 容器查询、TypeScript、node:test。

**Spec:** [已确认的中性浮层方案](../specs/2026-12-21-neutral-overlays-design.md)

## Global Constraints

沿用 DSH 主题与中英界面，12–14px，保留紧凑主布局。仅离线验证和本机重载，不向真实模型发送请求，不写用户数据。

## Review Focus

- 弹窗、固定页脚、下拉框、编辑器与抽屉在明暗主题下协调，焦点可见。
- 窄窗口、长名称与底部行，菜单能操作，键盘和 Escape 不误关父窗口。
- 实际选中项和搜索高亮、悬停不同；仅使用动作切换到模型。
- 编辑与复制不得混用当前表单的临时配置，星标保留模板偏好，删除仍需确认。
- 缺失、空数组、false、零和长价格说明正确区分，不重复标题。

### Task 1: 统一浮层和选择器

**Files:** `src/client/style.css`, `src/client/model-picker.css`, `src/client/ModelPicker.tsx`, `src/client/ui.tsx`, `src/editor/editor.css`。

- [x] 依据运行版主题定义选择白/深灰表面、遮罩、强调及回退。调整选择器宽度、状态和焦点。
- [x] 运行 `node --test tests/sources.test.ts tests/routeSummary.test.ts` 和主题检查。

### Task 2: 模型管理、信息与交付

**Files:** `src/client/overlays.ts`, `src/client/Library.tsx`, `src/client/SaveModel.tsx`, `src/client/App.tsx`, `src/client/ui.tsx`, `src/client/style.css`, `src/client/Console.tsx`, `tests/overlays.test.ts`, `package*.json`, `README*.md`, `CHANGELOG.md`, `docs/development.md`。

**Interfaces:** `modelDetails(info,t)`、`modelAction(d,lib,id,action)`、`defaultPreference(lib,id,kind)`；编辑和复制使用独立的 `SaveModel`，不提交时不替换活动草稿。

- [x] 先跑 `node --test tests/overlays.test.ts` 验证缺失项、模型操作和偏好。实现管理菜单、编辑与信息展示，重跑相关测试。
- [x] `npm run verify`、`npm run pack:release`、`npm run check:desktop`，独立评审并核查本机安装状态。

交付验证：v0.2.5，257 项离线测试通过。独立复核后修复了清除共享凭据时临时目标被覆盖、已选行键盘指示和星标焦点恢复。桌面版 0.3.0-rc.4 隔离检查通过，本机插件与侧栏入口处于活动状态。未操作实机界面，窄屏和明暗主题实际显示仍待目视确认。
