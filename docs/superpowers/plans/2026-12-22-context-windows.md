# Context Windows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 同时展示服务端窗口和本地参考值，允许在信息弹窗直接修改和恢复跟随。

**Architecture:** ModelInfo.context 保留服务端值，localContext 记录本地值。通过上下文专用保存动作和记录版本检查隔离模型。各入口共用容量格式和优先级。

**Tech Stack:** React、TypeScript、Zod、node:test、DSH 0.3.0-rc.4。

**Spec:** [双窗口设计](../specs/2026-12-22-context-windows-design.md)

## Global Constraints

不改变推理请求，不自动访问服务，不访问用户密钥。保留现有工作树的未提交变更，不切换分支、不提交、不发布。兼容旧记录、双语和明暗主题。

## Review Focus

- 服务端 1,048,576 和本地 262,144 同时存在时展示 256K，刷新仅更新服务端值，恢复后跟随最新服务值。
- 旧手填值、相同数值和没有服务端值的记录不能显示成已验证的服务器值。
- 仅保存窗口不得覆盖未保存的参数、提示词、密钥、连接或同名模型，冲突时拒绝写入。
- 临时模型、托管模型、改址或切换租户不能误存到旧记录，也不应误导为已持久化。
- 精确悬停说明、未知值隐藏、长名称换行、错误反馈与中英文交互均可用。

### Task 1: 双窗口语义和数据边界

**Files:** `src/shared/{types,contextWindow}.ts`、`src/storage/{schema,index}.ts`、`src/client/{overlays,save,contextWindow}.ts`、`tests/{contextWindow,overlays,save,storage}.test.ts`。

**Interfaces:** `normalizeWindows(info)` 解析旧值；`setLocalWindow(info,id,local)` 仅改变本地值；`contextBadge` 返回容量和说明；`contextAction` 只含版本、记录 ID 和窗口数值。

- [x] 先验证旧版不能同时保存服务值和本地值。补充 1M/256K、无值、切换目标、保存恢复、重启导出、陈旧版本和请求不变测试。运行 `node --test tests/contextWindow.test.ts tests/overlays.test.ts tests/save.test.ts tests/storage.test.ts`，应全部通过。

### Task 2: 模型库、顶部、设置弹窗与交付

**Files:** `src/client/{App,Connection,Console,ModelPicker,Library,SaveModel,ui,ModelInfoDialog}.tsx`、`src/client/{style,model-picker}.css`、`src/client/consoleState.ts`、`src/host/index.ts`、`tests/integration/roundtrip.test.ts`、`tests/console.test.ts`、双语 README、开发说明、变更记录、包清单和锁文件。

- [x] 验证同名模型分组、来源以及主题布局，接入保存回执和临时模型说明。运行 `npm run verify`，应零失败。
- [x] 独立复核、`npm run pack:release` 和 `npm run check:desktop`；核验包、链接目录、侧栏注册及可验证边界。

最终验证：v0.2.10，320/320 通过。独立复核后补充临时凭据隔离、原始编辑模式保留和保存冲突恢复。桌面版 0.3.0-rc.4 隔离检查、打包文件对照、模拟刷新与恢复均通过。已核验本机启用及侧栏注册；未访问真实模型服务或进行实机视觉验收。
