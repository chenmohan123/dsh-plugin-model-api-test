# Token Usage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在快速测试、对比和批测中直接看输入/输出用量，保留仅总量与未知状态。

**Architecture:** 消费已经标准化的 Usage。批测按结果独立累加各字段并统计报告数；展示层复用格式化、数据行与悬停详情。与账单、请求、用户数据无关。

**Tech Stack:** TypeScript、React、原生 Popover、CSS 容器查询、Node 测试、DSH。

**Spec:** docs/superpowers/specs/2026-12-23-token-usage.md

## Global Constraints

保持中英文、本机开发分支和主题。不得使用真实连接、变更服务商参数、提交或发布。保留原始响应。

## Review Focus

- 缺失字段、零、只有总量、只有单侧，避免错误推算和重复计量。
- 混合批次、失败或取消但有用量、尚未完成和跳过的请求。
- 紧凑模式、表头及跨列错误行，避免隐藏数字和误触发选择。
- 悬停、键盘、焦点清理、滚动容器及深浅主题。
- 统计、复制、对比和批测与快速测试含义一致。

### Task 1: 用量与批量合计

**Files:** `src/shared/jobs.ts`、`src/client/tokenUsage.ts`、`tests/resultState.test.ts`。

- [x] 扩展实际结果测试，运行 `node --test tests/resultState.test.ts`，应因缺少用量拆分与字段覆盖而失败。
- [x] 实现按字段统计、千分位、回退、统计和明细数据，复用现有标准化数值。单次结果和批次不混算。
- [x] 运行 `node --test tests/resultState.test.ts tests/jobs.test.ts tests/response.test.ts` 应无失败。

### Task 2: 接入各结果视图并验证本机版

**Files:** `src/client/Results.tsx`、`src/client/TokenMetrics.tsx`、`src/client/tokenHint.ts`、`src/client/results.css`、测试、指南、版本与变更记录。复核修复涉及 `src/host/run.ts` 和 `tests/integration/host.test.ts`，保留托管流中断前已返回的用量。

- [x] 补充展示和回退的行为测试，先在现有逻辑上观察失败，再实现 UI。
- [x] 快测显示两项，表头与数据保持两列，仅总量跨列；复用提示与统计行。窄屏同时保留两项。
- [x] 更新中英指南和本地版本 0.2.18；`npm run verify`、`npm run pack:release`、`npm run check:desktop` 应通过。
- [x] 一次独立 UI/UX 与代码复核、检查最终 diff，重载已启用的本机插件并查验客户端槽位；如无实机画面，明确说明。
