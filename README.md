# DSH 模型 API 测试插件

[English](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/README.en.md) · [npm](https://www.npmjs.com/package/dsh-plugin-model-api-test) · [Releases](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/latest) · [MIT](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/LICENSE)

在 DeepSeek Harness 里测试模型 API，用同一条提示词对比不同模型的回答、耗时和 Token 用量。

![在 DSH 中选中模型，发送提示词，查看回答和响应耗时](https://raw.githubusercontent.com/chenmohan123/dsh-plugin-model-api-test/v0.2.16/docs/quick-test.png)

*界面示意，连接和测试数据仅供演示。* [查看大图](https://raw.githubusercontent.com/chenmohan123/dsh-plugin-model-api-test/v0.2.16/docs/quick-test.png)

## 安装

打开 DSH 的 **插件 → 添加插件**，输入以下包名并安装：

```text
dsh-plugin-model-api-test
```

也可以从 [GitHub Releases](https://github.com/chenmohan123/dsh-plugin-model-api-test/releases/latest) 下载插件 ZIP，解压后通过 **本地目录** 安装。

## 第一次测试

打开左侧 **模型测试**，选择已有模型，或点 **手填 API** 填写接口地址和模型 ID。

点击 **发送测试** 或按 `Ctrl+Enter`。保留默认提示词「请只回复 OK」就能检查连通性。

## 还能做什么？

- **多模型对比**：同时测试 2–4 个模型，点选结果行查看回答。
- **批量测试**：设置次数、并发和间隔，查看成功率、平均耗时和 P95。
- **请求调试**：查看直连请求、原始响应和流式事件。
- **模型管理**：复用连接和提示词模板，导入或导出配置。

支持 DSH 已配置的模型，以及兼容以下协议的云端或本地服务：OpenAI Chat Completions、OpenAI Responses、Anthropic Messages 和百炼 DashScope 原生 API。

> 每次请求独立发送，插件不保存测试历史。服务商可能计费。保存新连接时，如不想记住密钥，请取消勾选。

## 更多

[使用指南](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/docs/guide.md) · [协议与参数](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/docs/protocols.md) · [常见问题](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/docs/guide.md#常见问题) · [开发说明](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/docs/development.md) · [变更记录](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/CHANGELOG.md) · [安全政策](https://github.com/chenmohan123/dsh-plugin-model-api-test/blob/main/SECURITY.md)
