<div align="center">

<img src="assets/icon.png" width="64" height="64" alt="FavoriteTab 图标" />
<h1>FavoriteTab</h1>
<p><strong>打开新标签页，就能看到自己的收藏夹。</strong></p>
<p>
<a href="https://github.com/EricZhang233/FavoriteTab/releases/latest"><img alt="最新版本" src="https://img.shields.io/github/v/release/EricZhang233/FavoriteTab?label=version&amp;color=512BD4" /></a>
<a href="https://github.com/EricZhang233/FavoriteTab/releases"><img alt="GitHub 下载量" src="https://img.shields.io/github/downloads/EricZhang233/FavoriteTab/total?label=downloads&amp;color=0078D4" /></a>
<a href="https://github.com/EricZhang233/FavoriteTab/stargazers"><img alt="星标" src="https://img.shields.io/github/stars/EricZhang233/FavoriteTab?label=stars&amp;color=E3B341" /></a>
</p>
<p>
<a href="https://microsoftedge.microsoft.com/addons/detail/favoritetab/dnakamdnleebbfhkollabgcgkkfgbklb"><img alt="在 Microsoft Edge 中获取" src="https://img.shields.io/badge/Microsoft_Edge-获取扩展-0078D4" /></a>
<img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-00857C" />
<a href="LICENSE"><img alt="GPL v3" src="https://img.shields.io/badge/License-GPLv3-blue.svg?logo=gnu" /></a>
</p>
<p>
<a href="#start">快速开始</a> · <a href="#favorites">收藏夹</a> · <a href="#quotes">一言</a> · <a href="#history">历史记录</a> · <a href="#settings">设置与备份</a> · <a href=".github/PRIVACY.md">隐私与权限</a> · <a href=".github/BUILDING.md">开发与发布</a> · <a href=".github/readme_res/readme_en.md">English</a>
</p>

<img src=".github/readme_res/banner.png" width="92%" alt="FavoriteTab 宣传头图，银白发少女托起发光书签，身旁是层叠的收藏夹卡片" />

</div>

<a id="start"></a>
## 快速开始

1. 从 [Microsoft Edge 扩展商店](https://microsoftedge.microsoft.com/addons/detail/favoritetab/dnakamdnleebbfhkollabgcgkkfgbklb) 安装 FavoriteTab。
   如果 Edge 提示「为了保护你的浏览器设置，此扩展已关闭」，请在地址栏输入 `edge://extensions` 并按回车，找到 **FavoriteTab**，打开它的开关。
2. 按 **Ctrl+T** 打开新标签页。如果 Edge 询问是否保留更改，选择保留。
3. 收藏栏中的网站和文件夹会直接显示。需要搜索时，在地址栏输入关键词即可。

也可以从 [GitHub Releases](https://github.com/EricZhang233/FavoriteTab/releases) 下载扩展 ZIP，解压到固定目录。在 `edge://extensions` 开启开发人员模式，选择「加载解压缩的扩展」，选中包含 `manifest.json` 的目录。更新时覆盖同一目录并重新加载。

<a id="favorites"></a>
## 收藏夹

FavoriteTab 直接读写当前浏览器配置文件的收藏。**删除文件夹会同时删除其中的全部内容，点击删除后立即生效。** 如有误操作，在页面下方点击「撤销」，入口保留 12 秒。

| 想做什么 | 操作 |
| --- | --- |
| 展开多级文件夹 | 点击文件夹，沿下方展开的卡片继续进入。按 Esc 逐级收起 |
| 改名、改网址或移动 | 右键点击项目，选择「编辑」，在「位置」中更换文件夹 |
| 调整顺序 | 拖到两张卡片之间或末尾，拖到文件夹中可移入该文件夹 |
| 新增或排序 | 右键点击当前层的空白处，添加收藏、新建文件夹或按名称排序 |
| 整理失效和重复链接 | 打开「设置 → 收藏夹」。检查只列出结果，由你决定如何处理 |

<a id="quotes"></a>
## 一言

点击右上角齿轮，在「一言与来源」里同时启用多个在线源，也可以添加自己的接口或句子。右键点击主页上的句子可复制或保存到本地。左下角时钟按本机格式显示时间，点击可打开 [time.is](https://time.is/)。

「导入与导出」提供**一言批量导入模板**。复制或下载后保留首行标记，只填写需要的部分。选中文件后先查看预览，再决定合并或替换。

一言从最多 100 条的本地队列中依次取出。断网时可以继续显示已缓存的句子。修改来源或句子会重建队列，单独切换总开关会保留队列。

<a id="history"></a>
## 历史记录

最近一小时的访问单独列出，更早的记录按日期分组。各列独立向下延伸，滚动时再加载更多。当天同一地址的连续两次访问相隔不超过五分钟时合并显示，比较时忽略问号后的参数。

点击眼睛图标可临时收起列表。要隐藏整个区域，在「常规」中关闭「历史记录」。这两种操作都不会删除浏览器的访问记录。

<a id="settings"></a>
## 设置与备份

- **颜色模式**　在「个性化」中选择浅色、深色或跟随系统。新标签页和设置页共用该选项，默认跟随系统。
- **主页模式**　在「常规」中切换「沉浸模式」和「效率模式」。默认的效率模式直接展示收藏夹和已启用的历史记录。沉浸模式首屏显示全屏壁纸和底部一言，向下滚动或点击下箭头后，壁纸收为头图，露出收藏夹和历史记录。向上滚回首屏即可恢复。沉浸模式的图片、接口、取景和文字样式独立保存。
- **个性化**　一言卡片高度默认自动，可独立调整。头图和首页背景均支持本地选图和 HTTPS 图片接口，拖动或按方向键取景并调整缩放。头图铺满整张卡片，包含时间和出处。开启氢壁纸模式后，头图保持清晰，原图经高斯模糊后铺满首页。独立背景暂停刷新，关闭该模式后恢复。
- **壁纸缓存**　头图、首页背景和沉浸模式壁纸各自最多预存 20 张接口图片。每次打开或按设定间隔依次取图，离线也可使用。用完后保留当前图，等待后台补充。切换模式暂停未使用的队列，更换接口或移除壁纸会清空对应队列。
- **自动取景**　头图和沉浸模式壁纸使用内置的 [Pico](https://github.com/nenadmarkus/pico) 和 [lbpcascade_animeface](https://github.com/nagadomi/lbpcascade_animeface) 在本地检测真人与动漫人脸，结合上身对比度和多人位置取景。没有可靠人脸时，按可见区域的色彩、边缘和细节分布选取横带。只上下移动，保留水平位置和缩放。手动上下调整后，自动取景在下次换图时恢复。
- **头图可读性**　将遮罩调至 0% 可保留原图亮度。自动模式按整张头图的可见亮度为一言、时间、出处和设置图标统一选择黑色或白色。也可手动指定颜色，单独开关反色描边。
- **自动换图**　接口支持直接返回图片、图片网址或包含 `url`、`data.url` 的 JSON。默认每次打开新标签页更新，也可按分钟刷新。新标签页不可见时暂停定时刷新，回来时检查是否到期。获取失败时保留上次的图片。
- **常规**　选择跟随浏览器、中文或英文，设置链接打开方式，切换一言和历史记录。
- **导入与导出**　扩展配置备份包含常规设置和一言配置。收藏、历史记录和缓存不在备份内。请使用 Edge 自带的收藏夹管理功能另行备份收藏。
- **开发者选项**　查看来源响应、队列、图标缓存和原始数据。两类缓存可独立重置，分别等待 10 秒后恢复。分享诊断截图前请检查其中的网址、接口参数和个人内容。

**从旧版升级**　1.2.0 不迁移旧版扩展设置和缓存。升级后请重新检查偏好。浏览器中的收藏和历史记录不受此次存储变更影响。

## 项目与致谢

[使用说明与数据流](.github/PRIVACY.md) · [开发、测试与发布](.github/BUILDING.md) · [版本说明](.releasenote.md) · [GitHub](https://github.com/EricZhang233/FavoriteTab)

感谢 Hitokoto、今日诗词、XY 一言、DummyJSON 和 Quotable 提供内容。配置文件使用 [js-yaml](vendor/js-yaml.mjs)，其许可证保留在文件头。

EricSoft · [GPL v3](LICENSE) · [NoClaude](LICENSE.NoClaude)
