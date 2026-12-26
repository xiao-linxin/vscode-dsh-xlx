<div align="center">
  <img src="https://raw.githubusercontent.com/xiao-linxin/vscode-dsh-xlx/main/media/icon.png" width="112" height="112" alt="DSH XLX 图标" />
  <h1>DSH XLX</h1>
  <p><strong>在 VS Code 侧栏里，直接使用本机 DSH。</strong></p>
  <p>把 DeepSeek Harness 的官方 Web UI 原样嵌进 VS Code，共享桌面端的内核、会话与配置。</p>
  <p>
    <a href="https://marketplace.visualstudio.com/items?itemName=xiaolinxin.dsh-xl-xlx"><img src="https://img.shields.io/visual-studio-marketplace/v/xiaolinxin.dsh-xl-xlx?label=VS%20Marketplace" alt="VS Code Marketplace" /></a>
    <a href="https://open-vsx.org/extension/xiaolinxin/dsh-xl-xlx"><img src="https://img.shields.io/open-vsx/v/xiaolinxin/dsh-xl-xlx?label=Open%20VSX" alt="Open VSX" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" /></a>
    <img src="https://img.shields.io/badge/VS%20Code-%5E1.85-007ACC.svg" alt="VS Code ^1.85" />
  </p>
</div>

---

## ✨ 特性一览

- 🖥️ **侧栏即用** —— 在 VS Code 活动栏里直接打开 DSH，保留原有的页面、SSE 流式输出与 WebSocket 实时连接。
- 🔄 **共享现有会话** —— 连接本机正在运行的 DSH Host，已有的会话、模型与工作区配置都在，不用重新开始。
- 🔐 **不用复制 token** —— 让 Webview 只和本机回环代理通信，由代理在内存中完成 DSH 会话认证。
- ♻️ **自动重连** —— DSH 桌面端重启换端口后，扩展会自动重新发现并重建代理；DSH 还没启动时也会定时重试。
- 🪟 **多窗口友好** —— 默认监听 `7411`，被占用时自动顺延（最多 5 个端口），可同时开多个 VS Code 窗口。
- 🧩 **可与 `dsh-open-in-editor` 协作** —— 可选地告诉 DSH「这个文件在哪个 VS Code 窗口、哪一行」，把文件链接送回当前窗口。
- 📦 **零运行时依赖** —— 只用 Node.js 内置模块，没有第三方 npm 包；`npm install` 都不需要。

> [!NOTE]
> 这是一个社区项目，不是 DeepSeek 官方扩展。DSH XLX 自己不含模型、不重写 UI，只把本机 DSH Host 提供的官方 Web UI 搬到 VS Code 侧栏。

## 📦 安装

| 渠道 | 安装方式 |
| --- | --- |
| **VS Code Marketplace** | 在扩展面板搜索 `DSH XLX`，或打开 [市场页面](https://marketplace.visualstudio.com/items?itemName=xiaolinxin.dsh-xl-xlx) |
| **Open VSX** | 在支持 Open VSX 的编辑器（如 VSCodium）里搜索 `DSH XLX`，或打开 [扩展页面](https://open-vsx.org/extension/xiaolinxin/dsh-xl-xlx) |
| **本地 VSIX** | 运行 `code --install-extension dsh-xl-xlx-0.3.0.vsix`，或在扩展面板里选择「Install from VSIX...」 |

### 前置条件

- VS Code `1.85` 或更高版本（其他兼容 VS Code 扩展 API 的编辑器请确认支持 `^1.85`）。
- 本机已安装并启动 **DeepSeek Harness 桌面端**。DSH XLX 不内置 DSH 内核；DSH Host 没在运行时，侧栏会提示「没找到 DSH Host」。
- 当前版本在 **Windows + DSH 桌面端** 上实测通过；macOS / Linux 走同一套 `$DSH_HOME` 文件与日志发现逻辑，但未实测。

> 💡 默认读取 `~/.dsh`（Windows 为 `%USERPROFILE%\.dsh`）。如果 DSH 装在别处，请先设置环境变量 `DSH_HOME`，再启动 VS Code。

## 🚀 三步开始

1. **启动 DSH 桌面端**，确认它已经在运行。
2. 点击 VS Code 活动栏里的 **DSH XLX** 图标。
3. 视图描述会显示 `上游端口 → 本地端口`（例如 `28080 → 7411`），看到 `DSH XLX` 页面就表示连接成功。

没连上时，按这个顺序排查：

| 现象 | 处理 |
| --- | --- |
| 视图显示「没找到 DSH Host」 | 确认 DSH 桌面端已启动，然后执行命令 `DSH XLX: 重启本地代理` |
| 视图显示「读取 DSH 登录凭据失败」 | 确认本机 DSH 至少成功登录过一次，且 `$DSH_HOME/.credentials.yaml` 存在、当前用户可读 |
| 页面一直「重新连接中」 | 执行 `DSH XLX: 显示日志` 查看上游端口与报错；必要时先 `重启本地代理` |
| 想换一个本地端口 | 修改设置 `dshWebui.listenPort`（默认被占用也会自动顺延） |

## 🎛 配置

在 VS Code 设置里搜索 **DSH XLX**，或直接编辑 `settings.json`：

| 设置 | 默认值 | 说明 |
| --- | --- | --- |
| `dshWebui.autoStart` | `true` | 扩展激活时自动探测 DSH Host 并启动本地代理。 |
| `dshWebui.listenPort` | `7411` | 本地代理监听端口，只绑定 `127.0.0.1`。被占用时依次尝试 `+1` … `+4`，最多 5 个端口。 |
| `dshWebui.upstreamPort` | `0` | DSH Host 端口。`0` = 自动探测；填非 `0` 值会优先验证该端口，但它是优先候选而不是强制绑定，验证失败会继续尝试后续候选。 |
| `dshWebui.cookieDays` | `30` | 启动时为本次代理签发的 DSH 浏览器会话 cookie 有效期（天）。每次启动都会重新签发。 |
| `dshWebui.autoRecover` | `true` | 上游失联后自动重新发现并重连，同时在 DSH 未启动时每 10 秒重试。 |

自动探测的候选顺序：`desktop-preferences.json` 里的固定端口 → 上次成功的端口 → 你配置的上游端口 → DSH 近期日志 → DSH 进程的监听端口 → 历史默认端口 `63425` / `3080`。每个候选都会先被验证，确认是 DSH 才会使用；即使填写了 `dshWebui.upstreamPort`，验证失败后也会继续尝试后面的候选。

## 🧭 命令

命令面板（`Ctrl+Shift+P` / `Cmd+Shift+P`）里输入 `DSH XLX`：

| 命令 | 作用 |
| --- | --- |
| `DSH XLX: 在浏览器中打开 DSH` | 在系统浏览器中打开同一个本地代理地址。 |
| `DSH XLX: 重启本地代理` | 停止并重新探测 DSH Host、重建本地代理。配置改完后执行这一步即可生效。 |
| `DSH XLX: 显示日志` | 打开 **DSH XLX** 输出面板，查看端口探测、鉴权与代理日志。 |

## 🔒 安全与隐私

DSH XLX 的设计目标很简单：**只在本机回环上搬运 DSH 原有的 Web UI，不引入云端中转。**

- **只听回环**：本地代理只绑定 `127.0.0.1`，不监听 `0.0.0.0`，也不做端口转发。
- **请求栅栏**：所有 HTTP 与 WebSocket 请求的 `Host` 必须是代理自己的地址（`127.0.0.1:<端口>` 或 `localhost:<端口>`）；若请求携带 `Origin` 或 `Sec-Fetch-Site`，还会校验它来自代理自己的源（`http://127.0.0.1:<端口>` 或 `http://localhost:<端口>`）。这可以阻止其他网站在浏览器里借道访问本地 DSH。
- **认证在本机内存完成**：DSH Host 的浏览器会话是 `dsh-auth-*` cookie。扩展只读 `$DSH_HOME/.credentials.yaml` 里的 `client-connection/browser-session.secret`，在内存中为 `127.0.0.1:<上游端口>` 用 HMAC-SHA256 现签一个会话 cookie；它只随转发到已验证 DSH Host 的请求发送，不写入本扩展自己的文件，也不会发往任何外部地址。
- **不收集数据**：扩展本身不发外网请求、不接入遥测或统计，不上传会话内容。
- **最小权限**：为了发现本机 DSH Host，会只读 `$DSH_HOME/desktop-preferences.json`、近期 DSH 日志；在 Windows 下可能只读调用 `tasklist` / `netstat` 作为兜底。
- **受保护的本地控制端点**：给 `dsh-open-in-editor` 用的 `/__dsh/open`、`/__dsh/reveal`、`/__dsh/pick-workspace` 只在回环代理上提供，必须携带每个窗口随机生成的专用 token，请求体上限 64 KiB，token 使用定时安全比较。

> 更完整的威胁模型与漏洞上报方式见 [SECURITY.md](SECURITY.md)。请不要在公开 Issue 里粘贴 `.credentials.yaml`、cookie 或发布令牌。

## 🧱 工作原理

```mermaid
flowchart LR
  W["VS Code 侧栏 Webview<br/>iframe"] -->|"HTTP · SSE · WebSocket"| P["DSH XLX 本地代理<br/>127.0.0.1:7411"]
  P -->|"改写 Host / Origin<br/>注入会话 cookie"| H["DSH Host<br/>127.0.0.1:动态端口"]
  C["$DSH_HOME/.credentials.yaml"] -.->|"只读：签发 cookie"| P
  W -.->|"可选：窗口注册"| R["dsh-open-in-editor 集成"]
  R -.->|"打开文件 / 定位行"| W
```

1. **发现**：按上面说的候选顺序探测 DSH Host 端口。只有响应是带 `DeepSeek Harness` 标题的页面，或 DSH 自己的 401 登录页，才会被认作 DSH。
2. **鉴权**：确认上游后才读取本机 DSH 的 `browser-session` 密钥，在内存里签发会话 cookie；本地代理只把 cookie 加给这个上游。
3. **代理**：DSH Web UI 运行在一个指向 `http://127.0.0.1:<本地端口>/` 的 iframe 中，HTTP、SSE 和 WebSocket 都经由本地代理转发到 DSH Host。
4. **自愈**：watchdog 每 4 秒探测一次上游，连续 2 次无响应（或转发报错）会触发重新发现与重建代理；上游确实起来后自动恢复。

### 与 `dsh-open-in-editor` 一起使用

如果 DSH 侧安装了 `dsh-open-in-editor` 插件，DSH XLX 启动代理后会把当前窗口的本地控制端点注册到 DSH Host（`POST /dsh-open-in-editor/register`，带本次会话的鉴权 cookie）。这样在 DSH 里点击文件链接，文件会在**当前 VS Code 窗口**的正确行打开。

- 没装这个插件不影响侧栏正常使用，只是文件链接不会跳回当前窗口。
- 新版扩展 ID 是 `xiaolinxin.dsh-xl-xlx`。旧版 `xpro.dsh-webui-sidebar` 的 `vscode://` 回退链接不会命中新扩展；如果点击链接没有反应，请确认插件版本支持窗口注册，或把宿主插件里的扩展 ID 映射更新为新 ID。

## 🛠 开发

无需安装任何依赖，克隆后即可验证（要求 Node.js 22+，开发时使用 Node.js 24.14.1）：

```bash
git clone https://github.com/xiao-linxin/vscode-dsh-xlx.git
cd vscode-dsh-xlx

npm run check        # 语法检查 + node:test 单元测试
npm run scan:secrets # 发布前敏感信息 / 隐私信息扫描（--strict，WARN 也阻断）
```

仓库结构：

```text
extension.js             # 扩展入口：端口探测、本地代理、Webview、命令
lib/
  dsh-probe.js           # 识别 DSH Host 的响应
  proxy-guard.js         # Host / Origin / Sec-Fetch-Site 请求栅栏
  util.js                # clamp、HTML 转义、定时安全 token 比较
media/
  dsh.svg                # 活动栏图标
  icon.png               # Marketplace / Open VSX 图标（128×128）
test/                    # node:test 单元测试（无需依赖）
scripts/scan-secrets.mjs # 发布前密钥与隐私扫描
PUBLISHING.md            # 维护者发布指南（Marketplace / Open VSX）
SECURITY.md              # 安全策略与威胁模型
CHANGELOG.md             # 更新日志
```

想改代码？在 VS Code 里按 `F5` 启动 Extension Development Host，并确保本机 DSH 桌面端在运行即可调试。提交前请跑 `npm run check && npm run scan:secrets`。

## ❓ FAQ

**Q：为什么还需要本机运行 DSH 桌面端？**
A：DSH XLX 不打包 DSH 内核，也不是一个独立的聊天客户端。它复用本机 DSH Host 提供的 Web UI、会话与模型配置，所以桌面端必须先运行。

**Q：端口被占用怎么办？**
A：`dshWebui.listenPort` 默认 `7411`，被占用会自动尝试 `7412`–`7415`。也可以改成你喜欢的端口并重启本地代理。

**Q：DSH 重启后端口变了，要重新打开 VS Code 吗？**
A：不用。开启 `dshWebui.autoRecover`（默认开启）后，扩展会自动重新探测并重建代理；也可手动执行 `DSH XLX: 重启本地代理`。

**Q：和旧的 `xpro.dsh-webui-sidebar` 是什么关系？**
A：DSH XLX 是它的公开发布版本，扩展 ID 改为 `xiaolinxin.dsh-xl-xlx`。建议先卸载旧版再安装新版；同时安装时两个扩展会各自占用端口，新版会按规则自动顺延。

**Q：能把 DSH XLX 装到其他编辑器吗？**
A：可以试 Open VSX 或手动安装 VSIX，前提是编辑器兼容 VS Code 扩展 API `^1.85` 且在本机 UI 扩展宿主中运行扩展。扩展对本机回环的访问依赖本地运行，请自行确认所用编辑器的扩展宿主位置。

## 📄 许可证

MIT © 2026 xiao-linxin。详见 [LICENSE](LICENSE)。

DSH XLX 与 DeepSeek 无官方关联；DeepSeek Harness、VS Code 等名称与商标归各自权利人所有。

## English (short)

**DSH XLX** embeds the official DeepSeek Harness Web UI into a VS Code sidebar. It reuses the DSH Host already running on your machine through a loopback-only local proxy, shares its existing sessions and config, needs no token copy/paste, and ships with zero runtime dependencies. Requires VS Code 1.85+ and a locally running DeepSeek Harness desktop app. Not affiliated with DeepSeek. See [SECURITY.md](SECURITY.md) for the threat model and [PUBLISHING.md](PUBLISHING.md) for release instructions.
