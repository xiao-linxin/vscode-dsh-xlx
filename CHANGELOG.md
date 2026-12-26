# 更新日志

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的写法，版本号遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [0.3.0] - 2026-12-27

首个以 **DSH XLX** 名称公开发布的版本，扩展 ID 为 `xiaolinxin.dsh-xl-xlx`。

### 改名与品牌

- 插件名称由原 `xpro.dsh-webui-sidebar` 更名为 **DSH XLX**，扩展 ID 改为 `xiaolinxin.dsh-xl-xlx`。
- 活动栏视图、Webview 标题、命令分类、配置标题、输出面板与提示文案统一为 `DSH XLX`。
- 新增 128×128 扩展图标 `media/icon.png`，完善 `package.json` 元数据（repository、bugs、homepage、keywords、icon、galleryBanner）。
- 重写中文 README，补充安装、使用、配置、命令、安全隐私、工作原理、开发与 FAQ；新增 `CHANGELOG.md`、`SECURITY.md`、`PUBLISHING.md`。

### 安全加固

- 本地代理新增请求栅栏：强制校验 `Host` 为代理自己的地址；若请求携带 `Origin` 或 `Sec-Fetch-Site`，也校验为代理自己的源或本页导航，阻止其他网站从浏览器借道访问本地 DSH（CSRF / DNS rebinding）。
- 上游探测改为同时识别带 `DeepSeek Harness` 标题的 200 页面与 DSH 自己的 401 登录页；只对通过验证的 DSH Host 使用会话 cookie。
- 本地控制端点（`/__dsh/open`、`/__dsh/reveal`、`/__dsh/pick-workspace`）增加 64 KiB 请求体上限、非法 JSON 返回 400、token 使用 `crypto.timingSafeEqual` 比较。
- 上游 HTTP / WebSocket 错误的连接清理补齐，避免异常后残留连接。
- 新增零依赖密钥 / 隐私扫描脚本 `scripts/scan-secrets.mjs`，并在 `.gitignore` / `.vscodeignore` 中排除令牌、证书与构建产物。

### 稳定性

- 启动流程增加 `starting` 去重与 `lifecycle` 版本号：启动 / 停止交错时，过期的异步启动会自行退出，避免旧实例覆盖新状态。
- 启动全流程捕获异常（包括读取凭据失败），失败时在面板显示原因并按设置定时重试，不再留下未处理的 Promise 拒绝。
- 修正启动失败时在旧 Webview 上重复写 `html` 的问题；端口越界、非整数配置会被安全地限制在有效范围内。
- 保留并整理自动恢复、多端口顺延、Watchdog 探测与 `dsh-open-in-editor` 窗口注册能力。
- 停止或重启代理时主动销毁已升级的 WebSocket 隧道（`server.closeAllConnections()` 不会关闭它们），修复侧栏已连接时「重启本地代理」或停用扩展会卡住的问题。
- 停止后作废旧 watchdog 探测回调，避免延迟返回触发 `recover()` 拆掉新建代理；`null`、空串、数组等异常配置回退到默认值，不再被强制夹到最小值。

### 工程化

- 新增 `test/` 单元测试（`node:test`，零依赖），覆盖配置整数限制、HTML 转义、定时安全比较、DSH 响应识别、代理请求栅栏（Host / Origin / Sec-Fetch-Site）、活跃 WebSocket 下的 `Mirror.stop()`，以及密钥/隐私扫描器（`.pem` / `.key` / DSH browser-session 密钥形态 / `--strict`）。
- `scripts` 新增 `npm run check`、`npm test`、`npm run scan:secrets`。
- 新增 MIT `LICENSE`。

### 兼容性说明

- 扩展 ID 变更后，旧版 `vscode://xpro.dsh-webui-sidebar/...` URI 回退链接不会命中新版。`dsh-open-in-editor` 若支持窗口端点注册（`POST /dsh-open-in-editor/register`），新版会自动注册；若仍依赖 URI 回退，请把宿主插件内的扩展 ID 映射更新为 `xiaolinxin.dsh-xl-xlx`。

[0.3.0]: https://github.com/xiao-linxin/vscode-dsh-xlx/releases/tag/v0.3.0
