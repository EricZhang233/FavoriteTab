<div align="right"><a href="../../README.md">For the latest updates, please refer to the Chinese README.</a></div>

<div align="center">

<img src="../../assets/icon.png" width="64" height="64" alt="FavoriteTab icon" />
<h1>FavoriteTab</h1>
<p><strong>Open a new tab and find your favorites.</strong></p>
<p>
<a href="https://github.com/EricZhang233/FavoriteTab/releases/latest"><img alt="Latest version" src="https://img.shields.io/github/v/release/EricZhang233/FavoriteTab?label=version&amp;color=512BD4" /></a>
<a href="https://github.com/EricZhang233/FavoriteTab/releases"><img alt="GitHub downloads" src="https://img.shields.io/github/downloads/EricZhang233/FavoriteTab/total?label=downloads&amp;color=0078D4" /></a>
<a href="https://github.com/EricZhang233/FavoriteTab/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/EricZhang233/FavoriteTab?label=stars&amp;color=E3B341" /></a>
</p>
<p>
<a href="https://microsoftedge.microsoft.com/addons/detail/favoritetab/dnakamdnleebbfhkollabgcgkkfgbklb"><img alt="Get it for Microsoft Edge" src="https://img.shields.io/badge/Microsoft_Edge-Get_extension-0078D4" /></a>
<img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-00857C" />
<a href="../../LICENSE"><img alt="GPL v3" src="https://img.shields.io/badge/License-GPLv3-blue.svg?logo=gnu" /></a>
</p>
<p>
<a href="#start">Quick start</a> · <a href="#favorites">Favorites</a> · <a href="#quotes">Quotes</a> · <a href="#history">History</a> · <a href="#settings">Settings and backup</a> · <a href="../PRIVACY.md">Privacy and permissions</a> · <a href="../BUILDING.md">Development and releases</a> · <a href="../../README.md">中文</a>
</p>

<img src="banner.png" width="92%" alt="FavoriteTab banner with a silver-haired girl holding a glowing bookmark beside layered favorites cards" />

</div>

<a id="start"></a>
## Quick start

1. Install FavoriteTab from [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/favoritetab/dnakamdnleebbfhkollabgcgkkfgbklb).
2. Press **Ctrl+T**. If Edge asks whether to keep the change, accept it.
3. Your favorites bar sites and folders appear automatically. Use the address bar to search.

You can also download the extension ZIP from [GitHub Releases](https://github.com/EricZhang233/FavoriteTab/releases). Extract it to a permanent folder. Open `edge://extensions`, enable Developer mode, choose **Load unpacked** and select the folder containing `manifest.json`. To update, replace the files in that folder and reload the extension.

<a id="favorites"></a>
## Favorites

FavoriteTab reads and edits the favorites of the current browser profile. **Deleting a folder immediately removes everything inside it.** To recover an accidental deletion, click **Undo** at the bottom of the page within 12 seconds.

| Task | How |
| --- | --- |
| Browse nested folders | Click a folder and continue through the cards below it. Press Esc to close one level |
| Rename, change a URL or move | Right-click an item, select **Edit** and change its **Location** to move it |
| Rearrange | Drag between cards or to the end. Drop onto a folder to move inside |
| Add or sort | Right-click empty space at the current level to add a favorite, create a folder or sort by name |
| Review duplicates and broken links | Open **Settings → Bookmarks**. Checks report results and leave all changes to you |

<a id="quotes"></a>
## Quotes

Click the gear in the upper right and open **Quotes and sources** to combine online providers with custom endpoints and local quotes. Right-click a quote on the new tab to copy or save it. The clock uses your local format and opens [time.is](https://time.is/) when clicked.

Find the **Bulk quote import template** under **Import and export**. Copy or download it, keep the first line and fill in only the sections you need. Preview the file before choosing whether to merge or replace entries.

A local queue holds up to 100 quotes in display order. Cached quotes remain available offline. Editing sources or quotes rebuilds the queue. Toggling the master switch preserves it.

<a id="history"></a>
## History

Visits in the past hour appear separately. Older visits are grouped by date. Columns load more entries independently as you scroll. Successive visits to the same address within five minutes on the same day are grouped, ignoring query parameters.

Click the eye icon to collapse the list. Turn off **History** in **General** to hide the entire section. Both actions preserve browser history.

<a id="settings"></a>
## Settings and backup

- **General**　Follow the browser language or choose Chinese or English. Set how links open and toggle quotes or history.
- **Import and export**　Extension backups include general preferences and quote configuration. Favorites, history and caches are excluded. Back up your favorites separately through Edge.
- **Developer options**　Inspect provider responses, the queue, icon cache and raw data. Each cache has its own 10-second reset delay. Check screenshots for URLs, API parameters and personal content before sharing.

**Upgrading**　Version 1.2.0 does not migrate older extension preferences or caches. Review your settings after upgrading. The storage change leaves Edge favorites and history intact.

## Project and credits

[Privacy and data flows](../PRIVACY.md) · [Development, tests and releases](../BUILDING.md) · [Release notes](../../.releasenote.md) · [GitHub](https://github.com/EricZhang233/FavoriteTab)

Thanks to Hitokoto, Jinrishici, XY Quotes, DummyJSON and Quotable for content. Configuration files use [js-yaml](../../js-yaml.mjs), with its license in the file header.

EricSoft · [GPL v3](../../LICENSE) · [NoClaude](../../LICENSE.NoClaude)
