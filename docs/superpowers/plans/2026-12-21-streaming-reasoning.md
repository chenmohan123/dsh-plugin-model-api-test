# Streaming reasoning implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让思考输出可见、可回看，正文开始时自动让出空间。

**Architecture:** 客户端接收分片时记录时点，结束后用现有首内容、首正文测量值校准。滚动与展开状态按请求 ID 隔离，正文和思考分开滚动。

**Tech Stack:** TypeScript、React、CSS 容器查询、node:test。

**Spec:** [已确认的交互方案](../specs/2026-12-21-streaming-reasoning-design.md)

## Global Constraints

桌面 6 行、窄窗 4 行、思考 13px、回答 14px。保留中英界面、宿主主题、手动操作优先、既有调试和批测策略。不改请求或已保存配置。

## Review Focus

- 空白正文不提前收起；正文先于摘要时不倒算。
- 片段同帧到达、替换或重复不会重置计时。
- 上滚时正文到达不抢阅读位置；回到底部后恢复跟随。
- 切换标签和对比目标不串状态，新请求不沿用上轮选择。
- 停止、超时和非流式没有完整区间时不报虚假的耗时。

### Task 1: 计时与交互状态

**Files:** `src/client/reasoning.ts`, `src/client/state.ts`, `src/client/useRuns.ts`, `tests/reasoning.test.ts`。

**Interfaces:** `streamProgress(view, piece, now)` 在合并渲染前跟踪非空输出。`reasoningView(row, now, reading)` 返回可见性、展开、计时与跟随策略。

- [x] 先用 `node --test tests/reasoning.test.ts` 复现上述五类场景；首个有效思考 320 ms、首个正文 4800 ms，断言耗时 4480 ms。
- [x] 实现状态与时点记录，重跑聚焦用例；不改变请求体和协议解码。

### Task 2: 结果展示和交付

**Files:** `src/client/Results.tsx`, `src/client/results.css`, `tests/integration/host.test.ts`, `README*.md`, `CHANGELOG.md`, `docs/development.md`, `package*.json`。

- [x] 接入独立思考滚动区、标题和复制操作，统计页加入估算耗时；用离线流验证实际事件边界。
- [x] 复核手动控制、窄屏与多模型切换，运行 `npm run verify`、`npm run pack:release`、`npm run check:desktop`，核对本机插件版本和入口。

复核记录：切换标签后恢复手动展开时的末尾位置；空白片段不显示「复制回答」。补充两项回归后 232/232 通过，v0.2.3 安装包通过隔离桌面检查。未进行真实窗口的目视或剪贴板验收。
