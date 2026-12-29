母法：https://github.com/EricZhang233/EricRepoRule —— 需要完全读取并遵守此仓库所有规范，本文件其余部分为本仓库私有规范。

---

## FavoriteTab 私有规范

以下编号对应仓库所有者逐项审批的 21 项决定。第 1 至 14 项对应母法 `agents.md` 的同号条款，第 15 至 21 项对应附属规范。所有者已明确批准下列适配和豁免，仅限 FavoriteTab。其余事项遵循母法。母法正文只在 EricRepoRule 维护。

### 直接适用

- 第 2、5、9、11、13 项按母法执行。
- 第 15 项按 `releasenoteguide.md` 执行。仓库根目录的 `.releasenote.md` 用于发布，关于页不展示更新日志。
- 每次编写 `.releasenote.md` 时，在所有分类之后保留固定页脚，不归入「发布流程」或其他分类。用水平分隔线隔开正文，用 `<p align="center">` 将徽章和提示一起居中。沿用 README 的商店链接，使用微软官方简体中文 Edge Add-ons 徽章 `https://raw.githubusercontent.com/EricZhang233/FavoriteTab/main/.github/readme_res/edge-addons-zh-cn.png`，设置 `height="56"` 并保持原始比例。链接后紧接 `<br>`，下一行写 `<sub>受微软商店审核进度影响，商店版本可能晚于 GitHub 正式版发布。</sub>`，中间不留空行。
- 第 18 项按 `github-workflows.md` 的预发布自动转正规则执行。

### 扩展开发

- 第 1 项适用于全部自有源码和测试，包括既有文件。保留第三方依赖原文、版权声明及面向用户的 YAML 模板识别标记和填写说明。
- 第 3 项中，收到 `run` 时，先核实已有 Edge 配置文件的显示名称为 `test`，在该配置中加载或重载当前工作目录的扩展并打开新标签页。无法确认目标配置时停止。不得使用日常配置、默认配置回退或浏览器副本。
- 第 4 项要求各模块接入统一诊断，记录操作、耗时和错误。默认不向日志额外复制收藏内容、浏览历史正文或凭据。
- 第 7 项以共享 JavaScript 模块承载业务逻辑。页面负责交互和渲染，Service Worker 负责后台调度。不同入口复用同一份业务实现。
- 第 8 项将用户文案集中到扩展语言资源，保留品牌和图形占位符例外。产品开发者署名统一为 EricSoft，GitHub 链接保留真实账号。
- 第 10 项以根目录 `manifest.json` 的 `version` 为唯一版本来源，界面、打包和发布均据此取值或校验。
- 第 14 项在日常变更后自动运行单元测试。仅在准备发布 Release 或用户明确要求时运行浏览器测试。发布前两类测试均须通过，失败则停止发布。

### 发布与存储

- 第 17 项采用 `github-workflows.md` 的 GitHub Release 流程。发布附件为扩展 ZIP，须核对发布标签与清单版本。允许接入 Microsoft Edge 扩展商店发布流程。GitHub 预发布转正规则仅约束 GitHub Release。
- 第 20 项由扩展使用 IndexedDB 存储本地配置，使用 `chrome.storage.sync` 存储需同步的偏好。遵循浏览器配置文件边界。
- 第 21 项使用 IndexedDB 持久缓存，使用 `chrome.storage.session` 保存会话状态。保留图标有效期、一言队列容量和失效规则。开发临时文件统一放在工作区的 `.temp/FavoriteTab/`。

### 不适用

- 第 6、12 项豁免全功能 CLI 和 ESI 接入。
- 第 16 项不引入 `build-flow.md`。第 19 项不采用 `devrules.md` 中的桌面应用安装路径。
