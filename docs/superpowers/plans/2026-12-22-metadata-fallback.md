# Metadata fallback implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让可调用但未提供单项详情的模型也能获取准确资料，区分资料缺失和真实失败。

**Architecture:** 在已有 `discover` 内按 HTTP 状态决定是否转查列表，不改变 Host 的数组响应接口。客户端按目标匹配已有资料，独立显示查询来源及状态。

**Tech Stack:** TypeScript、React、Node.js fetch、node:test、本地回环服务。

**Spec:** [模型信息兼容查询](../specs/2026-12-22-metadata-fallback-design.md)

## Global Constraints

保留既有协议、凭据和请求边界。离线验证，不访问真实服务器或更改用户配置，不暂存、提交或发布。

## Review Focus

- 详情成功只请求一次，404/405 回退到原目录，分页精确匹配且找到即停。
- 认证、权限、限流、格式和服务错误不可被误判为缺资料，普通列表错误不降级。
- 复用超时、取消、字节与条目限制，保留自定义目录和跨域凭据保护。
- 区分服务窗口、输入输出和架构位置编码，保留明确的 false 和未返回字段。
- 同名不同连接或列表无匹配不能套用错误资料；提示不污染测试结果或后续操作。

### Task 1: 请求回退与元数据解析

**Files:** `src/discovery/index.ts`、`src/discovery/metadata.ts`、`src/shared/types.ts`、`src/storage/schema.ts`、`tests/discovery.test.ts`、`tests/integration/roundtrip.test.ts`。

**Interfaces:** `discover(...,detail): Promise<ModelInfo[]>`；列表回退成功使用 `source: 'catalog'`，无可用资料返回空数组；`maxPositionEmbeddings?: number`。

- [x] 先复现详情 404/405 和字段缺失，再覆盖分页、无匹配、非兼容性错误、取消和脱敏。运行 `node --test tests/discovery.test.ts tests/integration/roundtrip.test.ts tests/storage.test.ts`，预期零失败。

### Task 2: 资料来源、显示与交付

**Files:** `src/client/App.tsx`、`src/client/overlays.ts`、`src/client/ui.tsx`、`src/client/save.ts`、`src/client/SaveModel.tsx`、`tests/overlays.test.ts`、`tests/save.test.ts`、`README*.md`、`docs/protocols.md`、`docs/development.md`、`CHANGELOG.md`、`package*.json`。

- [x] 测试同一连接的资料保留、来源标识、空结果与位置编码展示。将详情错误、提示局限于弹窗，保留列表原有路径。
- [x] 运行 `npm run verify`、`npm run pack:release` 和 `npm run check:desktop`；独立复核并核验最终包及本机入口。

交付验证：v0.2.8，295/295 通过。复核后加入共享连接保存和覆盖导入时的资料失效、租户请求头隔离、保存前提醒，以及刷新失败时对已有资料的标注。最终安装包通过 DSH 0.3.0-rc.4 隔离验证和 168 种模拟响应组合。本机已启用，未访问真实模型服务，未实机目视验收。
