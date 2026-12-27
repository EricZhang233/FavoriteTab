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

Use **All settings and data** at the top of Import and export to download a ZIP with `FavoriteTab.config.json`, preferences and quotes, bookmarks HTML, history JSON, wallpaper settings and current images. Cache queues are excluded. The archive is unencrypted and can contain full API URLs and browsing data. Only import trusted archives.

Select sections and bookmark locations before importing. **Add missing** keeps existing settings and wallpapers. **Replace** overwrites selected sections. History always adds missing URLs only. Keep the page open while importing. Browser writes cannot be undone as a single operation.

- **Home mode**　Choose Immersive or Efficient in General. Efficient is the default and shows bookmarks and enabled history immediately. Immersive opens with a full-screen wallpaper and a quote at the bottom. Scroll down or click the arrow to reveal bookmarks and history. Scroll back up to restore the cover. Immersive keeps its own image, API, framing and text styles.
- **Wallpaper cache**　Each API wallpaper has its own persistent queue of up to 20 images. New tabs and timed refreshes take the oldest image, even offline. An empty queue leaves the current image in place until the background worker replenishes it. Changing the API or removing the wallpaper clears its queue.
- **Personalization**　Adjust the quote card height independently or leave it on Auto. Choose a local photo or fetch an image from an HTTPS API. Drag or use the arrow keys to frame the image and adjust zoom. Changes save automatically. Hydrogen mode keeps the header sharp and fills the page with a blurred copy of the original image. Turn it off to restore the separate wallpaper.
- **Automatic framing**　[Pico](https://github.com/nenadmarkus/pico), [lbpcascade_animeface](https://github.com/nagadomi/lbpcascade_animeface) and [U²-NetP](https://github.com/xuebinqin/U-2-Net) run locally. Framing combines face positions, foreground masks and scene detail. The bundled ONNX Runtime Web runs segmentation in a worker and caches a 64 × 64 mask with each analyzed image. Settings shows the full image while the home page adjusts the vertical crop. Turn off automatic framing to zoom or pan.
- **Wallpaper APIs**　Enter one HTTPS URL per line. Leave the field or press Ctrl + Enter to save and fetch an image. Each fetch, including background refills, picks a random URL with equal probability after removing duplicates. Failed requests leave the current image in place.
- **Text halo**　On the quote card, black text gets a soft light halo and white text gets a dark one. This improves contrast on busy wallpapers. The full-screen immersive view stays free of halos.
- **Refresh**　API images update on each new tab by default or at a custom interval in minutes while the page is visible. Failed requests leave the last saved picture in place.
- **General**　Follow the browser language or choose Chinese or English. Set how links open and toggle quotes or history.
- **Import and export**　Settings, favorites and history are saved separately. Standard bookmarks HTML supports adding missing bookmarks or replacing selected folders. Back up first because replacement removes all previous contents of those locations.
- **History files**　JSON preserves URLs, titles and visit times. Import adds missing HTTP(S) URLs at the current time. Original times, titles and visit counts cannot be restored. Keep files private.
- **Developer options**　Inspect provider responses, the queue, icon cache and raw data. Each cache has its own 10-second reset delay. Check screenshots for URLs, API parameters and personal content before sharing.

**Upgrading**　Version 1.2.0 does not migrate older extension preferences or caches. Review your settings after upgrading. The storage change leaves Edge favorites and history intact.

## Project and credits

[Privacy and data flows](../PRIVACY.md) · [Development, tests and releases](../BUILDING.md) · [Release notes](../../.releasenote.md) · [GitHub](https://github.com/EricZhang233/FavoriteTab)

Thanks to Hitokoto, Jinrishici, XY Quotes, DummyJSON and Quotable for content. Configuration files use [js-yaml](../../vendor/js-yaml.mjs), with its license in the file header.

EricSoft · [GPL v3](../../LICENSE) · [NoClaude](../../LICENSE.NoClaude)
