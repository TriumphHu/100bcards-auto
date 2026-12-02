[中文](README.md)

# 100bcards Auto Pack Opener

A small set of browser-console scripts for [100bcards.com](https://100bcards.com/). They claim free packs, open available packs, and handle the level-up prompt through the normal page controls.

## Files

- `auto-open.js`: baseline version. Claims free market packs, opens packs that can be handled automatically, and skips the name-required “同名之缘包”.
- `auto-open-with-chests.js`: adds collection of the level chest in the upper-right corner.
- `auto-open-with-chests-and-name.js`: adds an optional name field. When a name is entered, it attempts to process “同名之缘包”; when the field is empty, those packs are skipped.
- `auto-open-continuous.js`: builds on the name-enabled version and keeps running; after the current inventory is handled, it checks the market every minute until you click **停止** (Stop).

## Usage

1. Open your game page at `https://100bcards.com/`.
2. Open the browser developer tools Console.
3. Paste and run one complete script.
4. Enter an optional name in the panel, then click **开始** (Start).
5. Click **停止** (Stop) when you want to end the run.

Run only one version on a page at a time. Stop the current script before switching versions, then refresh the page or run the new script. The continuous version keeps running until you click **停止** (Stop) or it encounters an unrecognized page state.

## Boundaries

The scripts use the normal page controls for market claims, the level chest, pack selection, “下一张” (next card), “下一包” (next pack), and the level-up prompt. They do not buy packs, call private game APIs, or directly rewrite the save data. The page must remain active; browser minimization or background timer throttling may pause the page.

Unknown dialogs are left for manual handling. In the name-enabled version, the entered text is submitted to the current game page for the “同名之缘包” name lookup.

## License

No specific open-source license is included. Check the target site's rules before use.
