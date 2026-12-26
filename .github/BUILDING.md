# FavoriteTab 开发、测试与发布

FavoriteTab 的运行入口是根目录的 [manifest.json](../manifest.json)。开发时直接加载目录即可。Node.js 依赖只用于测试。

## 本地开发

使用 Node.js 24、npm 和 PowerShell 7。在项目根目录运行以下命令。

```powershell
npm ci --ignore-scripts
npm test
```

日常修改运行单元测试。准备发布或明确要求浏览器测试时，再运行页面回归。Windows 上的入口会核对 Edge 配置文件名称。下面的命令自动查找名为 `test` 的现有配置，重名或不存在时停止。

```powershell
$state = Get-Content -Raw -LiteralPath "$env:LOCALAPPDATA/Microsoft/Edge/User Data/Local State" | ConvertFrom-Json
$profiles = @($state.profile.info_cache.PSObject.Properties | Where-Object { $_.Value.name -ieq 'test' })
if ($profiles.Count -ne 1) { throw 'Expected one Edge test profile' }
$env:EDGE_TEST_PROFILE = $profiles[0].Name
npm run test:browser
```

回归页通过本机回环地址加载真实页面脚本，浏览器接口由测试数据代替。它覆盖交互、窄窗布局、历史滚动和一言队列，不验证商店安装、真实权限弹窗或真实收藏写入。手工检查已安装的扩展时，在 **test** 配置的 `edge://extensions` 加载或重新加载当前目录，再打开新标签页。

## 目录

| 路径 | 职责 |
| --- | --- |
| `newtab.html`、`newtab/` | 新标签页入口、布局与模块调度 |
| `background/worker.js` | 后台唤醒、缓存补充与重置 |
| `quotes/` | 一言来源、排版、缓存、最近展示记录与配置交换 |
| `personalization/`、`personalization/models/` | 颜色模式、壁纸配置、缓存、智能取景和本地模型 |
| `bookmarks/`、`history/` | 收藏读写与撤销、历史分组与按需渲染 |
| `settings.html`、`settings/` | 设置页入口、常规设置、配置交换与关于页 |
| `developer/` | 运行诊断、存储统计与数据查看器 |
| `icons/`、`assets/` | 网站图标获取与缓存、扩展图标资源 |
| `shared/`、`_locales/` | 共享存储、时钟、交互和语言资源 |
| `vendor/` | 第三方依赖及内嵌许可证 |
| `tests/`、`tests/browser/` | 单元测试和页面回归 |
| `.github/scripts/`、`.github/workflows/` | 打包、校验、发布与商店送审 |

## 本地校验 ZIP

在工作区中打开 `pwsh.exe`，从清单读取版本，输出到独立临时目录。

```powershell
$tag = 'v' + (Get-Content -Raw manifest.json | ConvertFrom-Json).version
$out = Join-Path ../.temp/FavoriteTab ([guid]::NewGuid().ToString('N'))
pwsh.exe -NoProfile -File .github/scripts/package.ps1 -Tag $tag -OutputDirectory $out
```

产物为 `FavoriteTab_<版本>.zip`。清单位于压缩包根目录。脚本按运行时目录和文件清单收集资源，保留许可证，逐项对比原文件与解压数据的 SHA-256。测试、开发依赖、文档和工作流不进入扩展包。每次使用新的输出目录，避免覆盖已有包。

## GitHub 发布

1. 从默认分支合入工作流和运行时代码，更新清单版本及根目录 [.releasenote.md](../.releasenote.md)。首行以 `v<版本> ` 开头作为发布标题，其余内容为正文。
2. 在对应提交上创建小写 `v` 版本标签，支持三段或四段。普通提交、PR 和只推送标签均不会发布。手动运行 **FavoriteTab-BuildRelease** 只打包校验并保留 7 天 Artifact。
3. 在 GitHub 发布 Release 或预发布。**FavoriteTab-PostRelease** 显示构建状态，从标签检出源码，校验提交和版本，运行单元测试及托管运行器上的无头 Edge 页面回归。测试失败阻止发布。
4. 上传本次运行生成的 ZIP，通过校验后写入标题和正文。若已有同名附件且摘要不同，流程停止并保留原附件。检查构建输出后再决定如何处理。
5. 构建、上传或说明更新失败时，流程核对 ID、标签和发布时间，将仍匹配的发布退回草稿。修复后重新发布。请勿移动已发布标签。

### 转正与送审门槛

| 情况 | 处理 |
| --- | --- |
| 直接发布正式版 | 发布工作流成功后立即检查 Edge 送审条件，不等 48 小时 |
| 发布预发布版 | 每日 UTC 22:00 或手动运行 **FavoriteTab-PromotePrerelease**，从 `published_at` 起满 48 小时才可转正。转正成功后调用商店流程 |
| 暂停转正和送审 | 在标题或正文保留 `[no-release]`，或打开带 `block-release` 标签的 Issue。构建中的 `[build-in-progress]` 也会阻断 |
| 解除暂停 | 预发布可等待下一次检查。正式版在默认分支手动运行 **FavoriteTab-EdgeStore**，输入准确标签，仍执行完整检查 |

只检查按发布时间排序的最新非草稿版本。较新的预发布也会挡住旧正式版。标签必须仍指向对应提交，最近一次同标签、同提交的 Release 发布运行必须成功，且不能早于本次发布。ZIP 必须已上传、非空，与构建记录的摘要一致。转正前重新读取发布状态，商店上传前和正式送审前各复核一次。

## Microsoft Edge 扩展商店

在 GitHub 仓库 **Settings → Environments** 创建 `edge-store`，将部署分支限制为默认分支。为该环境配置以下三个 Secrets。不要将值写到仓库、发布说明或 Actions 输入里。

| 名称 | 来源 |
| --- | --- |
| `EDGE_PRODUCT_ID` | Partner Center 中 FavoriteTab 的产品 GUID。商店详情页末尾的 32 位扩展 ID 不能用于此处 |
| `EDGE_CLIENT_ID` | Partner Center 的扩展更新 API Client ID |
| `EDGE_API_KEY` | 与该 Client ID 配对的 API v1.1 密钥 |

商店工作流使用默认分支的脚本。它先查询公开商店版本，同版或更旧的包会跳过。下载已验证的 GitHub Release 附件并校验 SHA-256 后，上传至对应产品的草稿。上传操作成功后才提交当前草稿，随后轮询提交结果。**送审成功不代表审核通过或已经上架。**

同一时间只运行一个商店提交流程。送审前确认 Partner Center 的草稿没有其他待发布更改。若接口超时、已有审核中的版本或出现网络错误，请先在 Partner Center 查看操作状态。确认未提交后，再手动运行商店工作流。商店失败不会回退已经完成的 GitHub Release。

### 商店要求补充资料

在 GitHub 的 Settings → Environments 中为 `edge-store-review` 指定仓库所有者 EricZhang233 为必需审批人，只允许 `main` 分支部署，允许本人审批。此环境无需密钥。正常送审使用独立的 `edge-store` 环境，无需经过补充资料审批。

上传成功后，如果商店送审接口返回 `ModuleStateUnPublishable` 或 `SubmissionValidationError`，工作流在 Review deployments 等待。GitHub 按个人通知偏好发送部署审批请求。请在 [通知设置](https://github.com/settings/notifications) 开启邮件和站内通知，在 GitHub Mobile 开启部署审批推送。

1. 查看本次 Actions 的 Summary，核对商店错误。在 Partner Center 确认草稿包与任务版本一致。若需补字段，填写并保存草稿，勿替换包或点击提交。
2. 在 Review deployments 选择 `edge-store-review`。在评论第一行填写任务标题中的确认文字，例如 `确认 1`。从第二行起可填写完整审核说明，留空则沿用默认说明。公开仓库的审批评论可见，请勿填写账号、密码或密钥。
3. 点击 Approve and deploy。工作流核对审批人、运行次数、正式版门槛和发布附件摘要，直接提交商店当前草稿。附件校验无法证明后台草稿未被他人替换，版本不符时请拒绝审批。

若审批内容有误或再次出现校验错误，确认草稿尚未送审后，在 FavoriteTab-EdgeStore 的 Run workflow 选择 `main`，填写正式版标签并勾选 `existing_draft`。此入口会重新请求审批，跳过上传。不要直接重跑整个原任务。已受理后的人工审核反馈需要在 Partner Center 查看。

首次创建产品、调整商店资料和管理密钥在 Partner Center 完成。详见微软的 [更新流程](https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/using-addons-api) 和 [接口参考](https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/addons-api-reference)。
