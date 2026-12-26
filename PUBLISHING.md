# 发布指南（维护者）

> 目标：把 **DSH XLX** 发布到 VS Code Marketplace 和 Open VSX。
> 本仓库不存放任何发布令牌。下面所有的命令都只会从当前终端的环境变量或交互式输入读取密钥。
>
> 参考：VS Code 官方发布文档 <https://code.visualstudio.com/api/working-with-extensions/publishing-extension>、Open VSX 官方发布文档 <https://github.com/eclipse-openvsx/openvsx/wiki/Publishing-Extensions>（2026-12-27 核对）。

## 0. 发布信息

| 项 | 值 |
| --- | --- |
| 扩展 ID | `xiaolinxin.dsh-xl-xlx` |
| Publisher | `xiaolinxin` |
| Display Name | `DSH XLX` |
| 首发版本 | `0.3.0` |
| License | MIT |
| 仓库 | <https://github.com/xiao-linxin/vscode-dsh-xlx> |
| Marketplace 页面 | <https://marketplace.visualstudio.com/items?itemName=xiaolinxin.dsh-xl-xlx> |
| Open VSX 页面 | <https://open-vsx.org/extension/xiaolinxin/dsh-xl-xlx> |

发布前检查：

- [ ] 主人已审核并确认 `README.md`、`CHANGELOG.md`、`SECURITY.md` 与 `PUBLISHING.md`。
- [ ] `package.json` 的 `version` 是本次要发布的新版本，且该版本在目标市场没有被发布过（删除过的版本号不能复用）。
- [ ] `package.json` 的 `publisher`、`name`、`icon`、`repository` 正确；图标是 128×128 PNG。
- [ ] `README.md` 用到的绝对图片地址（raw.githubusercontent.com）在 GitHub 公开仓库里可以访问。
- [ ] 发布密钥没有出现在任何待提交文件里。

## 1. 本地校验与打包

要求 Node.js 22+。项目零运行时依赖，不需要 `npm install`。

```bash
npm run check          # node --check + node:test 单元测试
npm run scan:secrets   # 密钥 / 隐私扫描（--strict：WARN 也阻断）；必须输出 No credential or privacy findings. 且退出码为 0
npx --yes @vscode/vsce@latest package --no-dependencies
```

成功后生成 `dsh-xl-xlx-0.3.0.vsix`（版本号取自 `package.json`）。`.vsix` 已在 `.gitignore` 中，**不要提交**。

确认包内只包含运行时需要的文件（可以看 `npx --yes @vscode/vsce@latest ls --no-dependencies` 或解压 `.vsix` 查看 `extension/` 目录）：`extension.js`、`lib/*.js`、`media/dsh.svg`、`media/icon.png`、`package.json`、`README.md`、`CHANGELOG.md`、`LICENSE`。`test/`、`scripts/`、`docs/`、`.github/` 不会被打进扩展。

## 2. 密钥从哪里来

### 2.1 VS Code Marketplace：`VSCE_PAT` 或 Trusted Publishing（OIDC）

> ⚠️ **时效提醒（2026-12-27）**：VS Code 官方发布文档顶部注明：Azure DevOps 的全局 Personal Access Token 将在 **2027-01-27 退役**，之后需要使用 **GitHub Actions + Trusted Publishing（OIDC）** 或 **Azure Pipelines + Microsoft Entra ID** 发布。
>
> 短期手动发布仍可用 PAT；长期请尽快切到 OIDC。

#### 路线 A（官方推荐，长期）：GitHub Actions + Trusted Publishing，无需 PAT

1. 登录 <https://marketplace.visualstudio.com/manage>，打开 publisher `xiaolinxin`，进入 **Trusted Publishing** → **Create**。
2. 填写策略：
   - Policy name：例如 `Release workflow`
   - Repository owner：`xiao-linxin`
   - Repository：`vscode-dsh-xlx`
   - Workflow：`publish.yml`（需在 `.github/workflows/publish.yml` 里建同名工作流）
   - Environment：留空（除非你的 workflow 用了 environment）
3. 在 workflow 的 job 里授予 `permissions: id-token: write`，用 Node 22+，执行 `npx @vscode/vsce@latest publish --oidc --no-dependencies`。
4. 官方说明：`--oidc` 需要 `@vscode/vsce` 4.0.0 或更高版本；每个 GitHub OIDC token 只能兑换一次；Marketplace 凭据 15 分钟过期。参考 [VS Code 官方文档的 Trusted Publishing 章节](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#secure-automated-publishing-to-visual-studio-marketplace) 与 [vscode-vsce README](https://github.com/microsoft/vscode-vsce#trusted-publishing)。

> 目前仓库**没有**内置发布 workflow；首次使用请按上面三步填写策略后再加 `.github/workflows/publish.yml`。也可以先用路线 B 手动发首发，之后再切 OIDC。

#### 路线 B（短期 / 手动）：Azure DevOps PAT

1. 用有 publisher `xiaolinxin` 权限的 Microsoft 账号登录 <https://dev.azure.com/>。
2. 右上角 **User settings → Personal access tokens → New Token**：
   - Organization：**All accessible organizations**
   - Scopes：**Marketplace → Manage**（以页面当前显示为准）
   - 设置较短有效期，复制生成的 token（只显示一次）。
3. 在 PowerShell 里交互式读入环境变量（不要把 token 写进任何文件）：

   ```powershell
   $env:VSCE_PAT = Read-Host "VSCE_PAT"
   npx --yes @vscode/vsce@latest publish --no-dependencies
   Remove-Item Env:VSCE_PAT
   ```

   想先确认凭据：`npx --yes @vscode/vsce@latest login xiaolinxin`（会提示输入 PAT）。

### 2.2 Open VSX：`OVSX_PAT`

1. 用 GitHub 账号登录 <https://open-vsx.org/>；按官方当前流程，发布前还需要有 Eclipse 账号并在 Profile 里签署 **Publisher Agreement**（若之前签过则不用重复）。
2. 打开 <https://open-vsx.org/user-settings/tokens> → **Generate New Token** → 复制 token（关闭弹窗后不再显示）。
3. 命名空间 `xiaolinxin` 已在 2026-12-27 经 Open VSX API 确认存在（`verified: true`）；如果发布时报 namespace 不存在，再运行：

   ```powershell
   $env:OVSX_PAT = Read-Host "OVSX_PAT"
   npx --yes ovsx@latest create-namespace xiaolinxin
   ```

4. 本地手动发布已打好的 `.vsix`（`ovsx` 会自动读取环境变量 `OVSX_PAT`，也可以显式加 `-p $env:OVSX_PAT`）：

   ```powershell
   $env:OVSX_PAT = Read-Host "OVSX_PAT"
   npx --yes ovsx@latest publish "dsh-xl-xlx-0.3.0.vsix"
   Remove-Item Env:OVSX_PAT
   ```

5. Open VSX 也支持 Trusted Publishing（OIDC），详见 `ovsx` 官方 README：<https://github.com/eclipse-openvsx/openvsx/blob/master/cli/README.md>。本文先给出最直接的手动发布路径。

> 🔑 密钥到底写在哪？**不写在仓库里**。它们只在上面这些控制台生成后临时放进环境变量；旧 `md` 里的 `ovsxat_xxxxxxxx` 只是占位示例，不是可用密钥。

## 3. 推送 GitHub（必须先经主人确认 README）

> 本次发布流程要求：**Markdown 文档先给主人审核，确认前不 push**。

```powershell
git remote -v
# 若还没有 remote：
git remote add origin git@github.com:xiao-linxin/vscode-dsh-xlx.git

git push -u origin main
```

- 如果目标仓库还不存在：先在 GitHub 创建空的公开仓库 `xiao-linxin/vscode-dsh-xlx`（不要勾选自动生成 README / .gitignore），再 push。
- 如果远端已有提交：先 `git fetch origin`，确认无冲突后再合并；**不要 force push**。
- 推送后确认 `README.md` 里的图片（`raw.githubusercontent.com/.../main/media/icon.png`）和 badges 都能打开；如果仓库是私有的，Marketplace 页面无法加载这些图片，应先设为公开。

## 4. 发布

### VS Code Marketplace

**手动 PAT（路线 B）**——在仓库根目录，先 `package` 或直接让 `vsce publish` 打包：

```powershell
$env:VSCE_PAT = Read-Host "VSCE_PAT"
npx --yes @vscode/vsce@latest publish --no-dependencies
Remove-Item Env:VSCE_PAT
```

也可以上传已经打包好的 `.vsix`：`npx --yes @vscode/vsce@latest publish --packagePath "dsh-xl-xlx-0.3.0.vsix"`（若版本已是当前最新则不会重复发布，请按 CLI 提示处理）。

**Trusted Publishing（路线 A）**——在已配置策略的 GitHub Actions workflow 中：

```yaml
permissions:
  contents: read
  id-token: write
steps:
  - uses: actions/checkout@v4
  - uses: actions/setup-node@v4
    with:
      node-version: 22
  - run: npx --yes @vscode/vsce@latest publish --oidc --no-dependencies
```

### Open VSX

```powershell
$env:OVSX_PAT = Read-Host "OVSX_PAT"
npx --yes ovsx@latest publish "dsh-xl-xlx-0.3.0.vsix"
Remove-Item Env:OVSX_PAT
```

`ovsx publish` 会触发 Open VSX 的扩展扫描（密钥检测 / blocklist / namespace similarity）。若被误报，按官方提示在对应行加上 `secret-detector:ignore` 之类的标记后再发；发布前先跑 `npm run scan:secrets` 可以减少这种情况。

## 5. 发布后验收

- [ ] VS Code Marketplace 页面可打开，名称显示 **DSH XLX**，图标、描述、README 渲染正常。
- [ ] Open VSX 页面可打开，版本与 Marketplace 一致，README / 图标正常。
- [ ] `code --install-extension xiaolinxin.dsh-xl-xlx` 能从市场安装；装完在 VS Code 侧栏确认能连上本机 DSH Host。
- [ ] 用全新用户配置（`--user-data-dir` 临时目录）再装一遍，确认不依赖本机已有扩展状态。
- [ ] 在 GitHub 检查 Actions 日志 / Secret scanning 没有告警，仓库历史里没有任何发布令牌。

## 6. 密钥失窃时

- Marketplace PAT：立即到 <https://dev.azure.com/> → Personal access tokens 吊销该 token，再新生成一个；如启用了 Trusted Publishing，删除可疑策略。
- Open VSX token：立即到 <https://open-vsx.org/user-settings/tokens> 删除该 token，再生成新 token。
- 如果曾经 `git push` 过令牌：仅删除文件不够，必须吊销令牌并清理 Git 历史（例如 git-filter-repo）；必要时联系市场下架已发布版本。
