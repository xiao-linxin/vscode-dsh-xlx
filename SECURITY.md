# 安全策略

## 支持的版本

| 版本 | 是否接收安全修复 |
| --- | --- |
| `0.3.x`（`xiaolinxin.dsh-xl-xlx`） | ✅ 是 |
| 低于 `0.3.0` 的旧版 `xpro.dsh-webui-sidebar` | ❌ 否，请先升级到 DSH XLX |

## 上报漏洞

- 请优先使用 GitHub 的私密漏洞报告：在仓库页面进入 **Security → Advisories → Report a vulnerability**。请不要先开公开 Issue。
- 报告里请写清：受影响版本、复现步骤、影响范围、期望行为。**不要附带** `.credentials.yaml`、cookie、发布令牌或任何真实凭据；需要复现材料时请先脱敏。
- 普通使用问题、功能建议可以通过 GitHub Issues 反馈。

## 威胁模型

### 扩展做什么

- 读取本机 `$DSH_HOME` 下的 DSH 配置文件、近期日志、`desktop-preferences.json` 与 `.credentials.yaml`。
- 在 `127.0.0.1:<listenPort>` 启动本地 HTTP / WebSocket 代理，把请求转发到本机回环上的 DSH Host。
- 使用 `.credentials.yaml` 中的 `client-connection/browser-session.secret` 为 `127.0.0.1:<上游端口>` 签发 DSH 浏览器会话 cookie，用于访问 DSH Host 的 Web UI。

### 安全边界内

- **只监听回环**：代理只绑定 `127.0.0.1`；扩展不会把端口映射到外网，也不做公网隧道。
- **网站隔离**：代理强制校验 `Host` 为自身地址；请求携带 `Origin` 或 `Sec-Fetch-Site` 时，校验为自身源或本页导航，拒绝跨站浏览器请求，降低其他网站通过浏览器访问本地 DSH 的风险。
- **凭据最小暴露**：cookie 只在内存中存在，只随发往已验证 DSH Host 的请求发送；不会写入扩展目录，也不会发往外部网络。
- **本机控制端点**：`/__dsh/open`、`/__dsh/reveal`、`/__dsh/pick-workspace` 仅在回环代理上提供；调用需携带每个窗口随机生成的 token，请求体上限 64 KiB。
- **无遥测**：扩展本身不收集也不上传任何使用数据。

### 不在防护范围

- 同一操作系统用户权限下的恶意本地进程：它们本来就可以读取同一用户的 DSH 凭据文件或访问回环端口，扩展不以防御此类进程为目标。
- 用户本机 DSH Host / DSH 桌面端自身的安全漏洞，或 DSH 页面内加载的第三方内容。
- 用户机器被入侵、凭据文件权限配置不当、或用户主动把令牌写进公开位置。
- 其他窗口或其他 VS Code 扩展对 workspace / 本机资源的访问。

## 发布密钥

本仓库不包含任何发布令牌或账号密码。`VSCE_PAT` / `OVSX_PAT` 必须由维护者从各自控制台生成，只放到当前终端的环境变量或 CI 的受保护 Secret 中，**绝不要提交到 Git、写进 README、Issue 或命令历史**。发布前请运行 `npm run scan:secrets`；如果令牌不慎泄露，请立即在对应控制台吊销并重新生成。
