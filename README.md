# 访问密钥生成器

这是资料领取网站配套的独立纯静态管理项目。两位管理员使用各自独立的密码，任意一个密码验证成功后，都可以在浏览器中自动生成带 ECDSA P-256 数字签名的访问密钥并一键复制。每枚密钥固定有效 365 天，生成后可立即在资料网站使用，无需再次修改或部署资料项目。

## 安全模型

- 两个管理员密码分别通过 PBKDF2-HMAC-SHA-256（300,000 次）派生 AES-256-GCM 密钥。
- ECDSA 私钥和资料内容密钥以两个独立加密槽保存在 `data/admin-vault.json`，任一密码均可解锁。
- 管理网站解锁私钥后只保存在当前页面内存，不使用 Cookie、localStorage 或 sessionStorage。
- 资料网站只持有公开验证密钥，能够验证访问密钥，但不能签发新密钥。
- GitHub Pages 是纯静态托管。攻击者可以下载加密保险库并离线尝试管理员密码，因此管理员密码应至少 16 位，最好由密码管理器随机生成。
- 真正的发布权限仍由 GitHub 仓库写权限控制。

## 首次初始化

确保这个项目目录位于资料网站项目目录内或附近，然后在本项目终端运行：

```bash
npm install
npm run setup-auth
```

脚本依次询问：

1. 资料网站项目目录；
2. 当前所有资料共同使用的内容加密密钥；
3. 管理员 1 的登录密码及确认；
4. 管理员 2 的登录密码及确认。

初始化会验证全部资料确实使用同一个内容密钥，然后生成签名密钥对，并写入：

- 本项目的 `data/admin-vault.json`：加密后的私钥和内容密钥；
- 资料网站的 `data/site-auth.json`：公开验证密钥。

两个管理员密码都不会写入任何文件。任意一个密码仍可使用时，管理网站就能正常签发密钥；两个密码都忘记后只能重新初始化，并让旧访问密钥全部失效。初始化产生的 `*.backup.json` 已被 `.gitignore` 忽略。

## 本地预览与生成密钥

```bash
npm run serve
```

打开终端显示的本地地址，输入管理员密码，点击“自动生成新密钥”，然后复制即可。刷新或退出页面会清除管理员会话。

## 部署到独立 GitHub Pages 仓库

把本项目作为独立仓库提交到 `main` 分支。进入仓库 **Settings → Pages → Build and deployment**，将 Source 设为 **GitHub Actions**。工作流只部署 `index.html`、`404.html`、`.nojekyll`、`assets/` 和加密后的 `data/`。

不要把资料网站的 `materials.json`、明文内容密钥、管理员明文密码或 GitHub Token 放进这个仓库。

## 日常使用

1. 打开管理网站；
2. 输入管理员密码；
3. 点击自动生成；
4. 复制完整的 `AK1...` 访问密钥；
5. 将密钥交给用户。

访问密钥较长是正常现象，其中包含签名载荷和防伪签名。用户只需完整复制粘贴，不需要手动输入。

生成和复制访问密钥不需要登录 GitHub，也不会修改 GitHub 仓库。管理员只需打开已经部署的管理网站，输入两个管理员密码中的任意一个即可。

## macOS 更新管理网站代码

打开“终端”，运行：

```bash
cd /Users/liu/Documents/Codex/2026-07-12/material-download-verification-github-pages-1/material-key-manager
git add .
git status
git commit -m "Update key manager"
git push origin main
```

## Windows 更新管理网站代码

先安装 Node.js 20 或更高版本以及 Git for Windows，然后在 PowerShell 或 Windows Terminal 运行：

```powershell
cd "C:\你的项目路径\material-download-verification-github-pages-1\material-key-manager"
git add .
git status
git commit -m "Update key manager"
git push origin main
```

第一次 `git push` 时，Git Credential Manager 可能打开浏览器要求登录 GitHub并授权。已经保存凭据后，日常推送通常不需要重新登录。查看仓库 Settings、Pages 和 Actions 时需要在浏览器登录拥有仓库权限的账号；仅使用部署好的密钥生成网页不需要登录 GitHub。

提交前务必检查 `git status`，不要提交 `.env`、`*.backup.json` 或 `node_modules`。重新运行 `npm run setup-auth` 会更换签名密钥对，让此前生成的全部访问密钥失效；不要把它当作日常更新命令。

## 无终端临时更新资料

在没有项目文件、Node.js 或终端的电脑上，可以直接使用管理网站完成资料加密，再通过 GitHub 网页提交：

1. 建议打开浏览器无痕/隐私窗口；不要在网吧、公共机房或无法信任的电脑上输入管理员密码。
2. 打开管理网站，输入两个管理员密码中的任意一个。
3. 找到“临时网页更新资料”，点击“读取线上资料”。如果跨域读取失败，可从 GitHub 下载 `data/materials.json`，再选择本地文件。
4. 在网页里新增、编辑或删除资料。所有明文链接只保存在当前页面内存。
5. 点击“生成加密 materials.json”，再点击“复制全部 JSON”。
6. 点击“打开 GitHub 编辑页面”。此时需要在浏览器登录拥有 `kongjy318/material-download-site` 写权限的 GitHub 账号。
7. 在 GitHub 打开 `data/materials.json` 的铅笔编辑界面：
   - macOS 按 `Command + A`；
   - Windows 按 `Ctrl + A`。
8. 粘贴新 JSON，点击 **Commit changes…**，填写例如 `Update materials from web manager`，并提交到 `main`；如果仓库规则不允许直接提交，就创建分支和 Pull Request。
9. 打开 Actions 页面，等待部署变绿。
10. 完成后退出管理网站、退出 GitHub、关闭无痕窗口，并删除下载过的 `materials.json`。

这个流程不需要 GitHub Token，也不会让管理网站直接获得仓库权限。GitHub 官方支持在浏览器文件编辑器中修改并提交文件；如果当前账号对他人的仓库没有写权限，GitHub 会改为创建 Fork 和 Pull Request。

## 自检

```bash
npm run check
```
