[中文](README.md)

# 100bcards Auto Pack Opener and Catalog Helper

An auto pack opener and catalog search/sorting helper for [100bcards.com](https://100bcards.com/). **We recommend the Tampermonkey userscript on desktop Chrome / Edge and mobile Edge.** Install it once and let the userscript manager check for updates instead of repeatedly downloading, extracting, and reloading an extension. A manually loaded Chrome / Edge extension remains available as an optional alternative. Both distributions share the same source; pasting a Console script is not required.

## Recommended: Tampermonkey userscript

1. Install [Tampermonkey for Chrome](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo) or [Tampermonkey for Edge](https://microsoftedge.microsoft.com/addons/detail/tampermonkey/iikmkjmpaadaobahmlepeloendndfphd).
2. Open the [100bcards helper install link](https://raw.githubusercontent.com/TriumphHu/100bcards-auto/main/userscript/100bcards-helper.user.js) and confirm installation in Tampermonkey.
3. Refresh `https://100bcards.com/`. The **自动开包** panel will appear.

Tampermonkey checks the script's update URL for new versions. After an update is installed, refresh the game page to run it. See the [userscript guide](userscript/README.md) for full instructions and mobile Edge setup.

If you prefer a browser extension, see [Optional: manually install the extension](#optional-manual-extension-installation). Do not enable both the extension and userscript on the same page.

## Files

- `extension/`: the complete extension. See [installation and usage](extension/README.md) (Chinese).
- `extension/auto-open.js`: the auto opener, loaded by the extension.
- `extension/content.js`: catalog search and sorting, loaded by the extension.
- `userscript/100bcards-helper.user.js`: a self-contained userscript targeting Tampermonkey / Violentmonkey. See the [installation and update guide](userscript/README.md) (Chinese).
- `scripts/build-userscript.cjs`: generates the userscript from the extension sources without additional build dependencies.

## Optional: manual extension installation

We recommend downloading `100bcards-auto-extension-v1.2.3.zip` from the [latest GitHub Release](https://github.com/TriumphHu/100bcards-auto/releases/latest). Extract it, enable Developer mode at `chrome://extensions/` in Chrome or `edge://extensions/` in Edge, click **Load unpacked**, and select the extracted folder that directly contains `manifest.json`. Then refresh the game. The Release ZIP contains only the ready-to-load extension; **Code → Download ZIP** remains available for the full source repository.

If an older extension is installed, remove it in the extension manager before loading the newly extracted folder. **Reload** only rereads the folder already loaded by the browser; it does not download new files from GitHub. For future updates, download the latest Release, extract it to a fixed folder, reload the extension, and refresh the game. Refreshing also ends any previously pasted Console script; use the extension afterward. Game progress is stored by the website, so removing the extension does not erase the game save.

On narrow screens, the opener starts collapsed. Tap its title to expand/collapse, or drag the title to move the panel within the viewport. The panel can also be dragged on desktop.

## Catalog search and sorting

Open the catalog and click **建立基础索引** (Build base index). The fast pass reads names, total scores, rarity, and age without opening person details, so cross-page search and common sorting become available quickly. Only cards already collected in this browser profile are searchable; native favorites and rarity filters continue to apply.

Selecting one of the six attributes (physique, intelligence, happiness, fame, appearance, or luck) automatically starts **补全六项属性** (Enrich six attributes), or you can click that button directly. Enrichment can be canceled. Completed cards are stored in the site's local IndexedDB, so a later scan after canceling or refreshing resumes the saved progress. Rebuild the base index after collecting or removing cards to synchronize the list.

## Auto opener usage

1. Open your game page at `https://100bcards.com/`.
2. Expand the **自动开包** panel (upper-right on desktop, initially lower-right on mobile), enter an optional name, and click **开始** (Start).
3. Click **停止** (Stop) when you want to end the run.

It claims free packs and level chests, handles name dialogs and level-up prompts, and keeps checking the market every minute after the inventory is handled. It stops on request or on an unrecognized page state. Refreshing the page requires starting it manually again.

Opening the catalog or trophies stops the auto opener and collapses its panel. Catalog scanning waits for the opener's loop to finish and blocks restarting until scanning ends. Starting afterward returns to the home view.

## Boundaries

The extension uses the normal page controls for market claims, the level chest, pack selection, “下一张” (next card), “下一包” (next pack), and the level-up prompt. It does not buy packs, call private game APIs, or directly rewrite the save data. The page must remain active; browser minimization or background timer throttling may pause the page.

Unknown dialogs are left for manual handling. The name entered in the panel is submitted to pack dialogs on the current game page that contain a text input; those packs are skipped when the field is empty.

The extension only runs on `100bcards.com` and does not upload card data or directly read/write the game save. Game progress remains specific to the original browser profile.

## Validation

Extension regression tests use Playwright and a locally installed Chrome: `node --test` (the environment must be able to load the `playwright` module). Coverage includes catalog search/sorting, native actions, resuming the auto opener after a Past Life Pack name prompt, recovery when upgrade dialogs interrupt pending actions, and coordination between both features. On Windows, Edge also validates unpacked extension loading. The extension itself needs neither Node.js nor Playwright.

After changing extension sources, run `node scripts/build-userscript.cjs`; use `node scripts/build-userscript.cjs --check` to detect a stale generated file. Userscript tests cover touch-sized narrow viewports, dragging, reinjection and core behavior. These run in desktop Chromium mobile emulation; actual Android Edge and script-manager integration have not yet been verified on a phone.

## License

No specific open-source license is included. Check the target site's rules before use.
