# README Preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 带一张使用效果示意图的简短中英文介绍，先本地预览。

**Architecture:** 以静态插图还原示例场景，在 HTML 中展示完整介绍并提供正文宽度与语言选择。所有候选发布材料保存在 `release/readme-preview/`，不改当前插件和线上版本。

**Tech Stack:** Markdown、HTML、CSS、PNG，离线排版检查。

**Spec:** [介绍页本地预览](../specs/2026-12-22-readme-preview-design.md)

## Global Constraints

不使用私人截图内容、不调用模型、不发布、不改运行逻辑。保留原宣传图和已有界面设计稿。示例数据明确标注，不当成实测。

## Review Focus

- 只展示当前模型摘要，不重复显示选择下拉框。
- 虚构服务地址从请求到结果一致，无私人内容。
- 中英文等价，正文宽度变化时主图不裁切，可放大。
- 首页没有表格，按协议拆分参数，保留故障排查和凭据提示。
- 本地文档与图片能离线打开，不依赖未发布的版本链接。

### Task 1: 制作示例场景

**Files:** `release/readme-preview/docs/quick-test.png`, `release/readme-preview/docs/quick-test.en.png`。

- [x] 用同一组演示数据完成 3:2 双语插图，核查文本边界、尺寸、示意内容和隐私。

### Task 2: 向用户交付本地预览

**Files:** `release/readme-preview/` 下的 `README.md`、`README.en.md`、`docs/guide.md`、`docs/guide.en.md`、`docs/protocols.md`、`index.html`。

- [x] 保留详细内容并重排每种协议，生成精简首页和可离线阅读的 HTML。
- [x] 逐项检查导航、图文一致性、宽度、隐私及文档链接，独立复核后交用户确认。不得发布。
