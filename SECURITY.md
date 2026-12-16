# 安全政策 / Security Policy

## 报告安全问题 / Reporting a vulnerability

请勿在公开 Issue 中披露未修复漏洞、可用凭据或可复现的私人数据。若本项目的 GitHub 仓库启用了私密漏洞报告，请通过仓库的 **Security → Report a vulnerability** 提交；若未启用，请使用维护者在该仓库明确提供的私下联系渠道。本文不指定未经确认的邮箱、网址或响应时限。

Do not disclose an unpatched vulnerability, usable credentials, or reproducible private data in a public issue. If this project's GitHub repository enables private vulnerability reporting, use **Security → Report a vulnerability**. Otherwise, use a private contact channel explicitly provided by the maintainers in that repository. This policy does not invent an email address, URL, or response-time commitment.

## 安全使用 / Safe use

- 只向你获准使用的服务发送请求，并在提交前核对目标地址、模型和请求内容。
- API 请求可能包含提示词、图片及自定义请求头。服务商可能记录或处理这些内容，并可能收费。
- Issue、日志、终端输出、截图和示例中应删除密钥、授权头、带密 URL、个人信息及私人提示词。
- 如果怀疑凭据泄露，请在相应服务商处撤销或轮换凭据；不要把旧密钥附在报告中。

- Send requests only to services you are authorized to use, and review the endpoint, model, and request content before sending.
- API requests may contain prompts, images, and custom headers. Providers may retain or process this data and may charge for requests.
- Remove keys, authorization headers, credential-bearing URLs, personal information, and private prompts from issues, logs, terminal output, screenshots, and examples.
- If a credential may have been exposed, revoke or rotate it with the relevant provider. Do not attach the old key to a report.
