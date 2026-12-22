# Compact Model Console Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将已选 C 方案用于真实插件，以 14px 正文、12–13px 控件与辅助信息完成模型控制台。

**Architecture:** 客户端复用现有模型来源、请求编码与运行队列。侧栏与多目标选择共用同一份来源列表。输入、连接与结果各用独立组件，不引入浏览器框架或新服务。

**Tech Stack:** TypeScript、DSH React、CSS 容器查询、node:test、esbuild。

**Spec:** [C 方案](../specs/2026-12-20-compact-console-design.md)

## Global Constraints

支持中英文和宿主主题。保持单轮、凭据绑定、共享保存确认、测试上限以及本地配置兼容性。只用离线样例和本地回环验证，交付本机插件和 ZIP，不推送、不发布。

## Review Focus

- 同名但不同连接/路由、长模型 ID、无已保存记录时要可辨认与选择。
- 搜索或打开对话框时不能误触发送，切换模式不能误清空结果。
- 当前表单与已保存来源重合时，不能无提示重复发出相同请求。
- 窄窗口生成中应始终可达停止和返回输入，不打断草稿。
- 错误、拒绝、停止、无用量与未匹配 OK 等结果要如实表达。

---

### Task 1: 控制台与目标

**Files:** `src/client/App.tsx`, `src/client/Console.tsx`, `src/client/consoleState.ts`, `src/client/useRuns.ts`, `src/client/style.css`, `src/client/Connection.tsx`, `src/client/ModelPicker.tsx`, `src/client/model-picker.css`, `tests/console.test.ts`, `tests/routeSummary.test.ts`。

**Interfaces:** `modelGroups(lib, catalog, t)`, `toggleTarget(ids, id, current)`，`useRuns(t, mode, signature)`，保留 `ConnectionBar` 入口。

- [x] 聚焦测试 `node --test tests/console.test.ts` 先确认分组、重名、选择和模式保留等行为的缺失。
- [x] 实现紧凑桌面导航、分组搜索、多选、手填、原始草稿保护、窄窗输入结果与分模式内存结果。复测后集成。

### Task 2: 输入、参数和结果

**Files:** `src/editor/`, `src/client/Results.tsx`, `src/client/resultState.ts`, `src/client/results.css`, `src/client/Library.tsx`, `src/client/SaveModel.tsx`, `src/shared/types.ts`, `tests/resultState.test.ts`, `tests/editor.test.ts`。

**Interfaces:** `Advanced` 提供受控参数抽屉。`Results` 接收只读行与中止、清除回调。

- [x] 对参数草稿、结果分类和统计补回归用例，先运行对应聚焦测试。
- [x] 实现参数与工具条、结果及批测指标表、紧凑保存管理。核对字号和现有调试功能，重跑测试。

### Task 3: 验证和打包

**Files:** `README.md`, `README.en.md`, `CHANGELOG.md`, `docs/development.md`, `package.json`, `package-lock.json`。

- [x] 在集成分支运行 `npm run verify`、`npm run pack:release`、`npm run check:desktop`、静态样式与包内容检查。独立审查后修正可复现问题，重载插件，核对实时入口与目录读取。

验证记录：v0.2.0，215 项测试通过；离线桌面检查使用 DSH 0.3.0-rc.4。复核了本机链接的两端构建与 ZIP 一致、侧栏注册和只读目录。未对真实窗口进行目视验收，也未调用外部模型。
