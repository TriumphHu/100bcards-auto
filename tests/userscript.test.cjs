const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const script = path.join(root, 'userscript/100bcards-helper.user.js');
const panel = '#cards-auto-panel';
const tools = '#cards-catalog-tools';

async function fixture(browser, width = 390) {
  const context = await browser.newContext({
    viewport: { width, height: 844 }, hasTouch: true, isMobile: true
  });
  const page = await context.newPage();
  const html = (await fs.readFile(path.join(__dirname, 'fixtures/catalog.html'), 'utf8'))
    .replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">');
  await page.route('https://100bcards.com/**', route => route.fulfill({ contentType: 'text/html', body: html }));
  await page.goto('https://100bcards.com/');
  await page.addScriptTag({ path: script });
  return { context, page };
}

async function stopped(page) {
  await page.waitForFunction(() => !window.cardsAuto.state.running && !window.cardsAuto.state.busy);
}

test('userscript is self-contained, site-scoped and synchronized with extension sources', async () => {
  execFileSync(process.execPath, [path.join(root, 'scripts/build-userscript.cjs'), '--check'], { cwd: root });
  const source = await fs.readFile(script, 'utf8');
  const metadata = source.match(/^\/\/ ==UserScript==\r?\n([\s\S]*?)^\/\/ ==\/UserScript==/m)?.[1];
  assert.ok(metadata, 'missing userscript metadata');
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'extension/manifest.json'), 'utf8'));
  assert.equal(metadata.match(/^\/\/\s+@version\s+(\S+)/m)?.[1], manifest.version);
  assert.deepEqual([...metadata.matchAll(/^\/\/\s+@match\s+(\S+)/gm)].map(match => match[1]), ['https://100bcards.com/*']);
  assert.deepEqual([...metadata.matchAll(/^\/\/\s+@grant\s+(\S+)/gm)].map(match => match[1]), ['none']);
  assert.match(metadata, /^\/\/\s+@run-at\s+document-idle\s*$/m);
  assert.match(metadata, /^\/\/\s+@noframes\s*$/m);
  assert.doesNotMatch(metadata, /^\/\/\s+@(require|connect|resource)\b/m);
});

test('userscript works with touch input and a narrow viewport', { timeout: 60_000 }, async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());

  await t.test('fits narrow screens and does not duplicate its UI or style on reinjection', async () => {
    for (const width of [360, 390]) {
      const { context, page } = await fixture(browser, width);
      try {
        const manifest = JSON.parse(await fs.readFile(path.join(root, 'extension/manifest.json'), 'utf8'));
        assert.equal(await page.locator(`${panel} [data-version]`).textContent(), `v${manifest.version}`);
        await page.locator(`${panel} summary`).tap();
        const bounds = await page.locator(`${panel}, ${panel} input, ${panel} button, ${tools}, ${tools} input, ${tools} select, ${tools} button`)
          .evaluateAll(nodes => nodes.map(node => {
            const rect = node.getBoundingClientRect();
            return { tag: node.tagName, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
          }));
        for (const bound of bounds) {
          assert.ok(bound.width > 0 && bound.left >= -0.5 && bound.right <= width + 0.5,
            `${width}px: ${bound.tag} extends outside viewport: ${JSON.stringify(bound)}`);
          if (['INPUT', 'SELECT', 'BUTTON'].includes(bound.tag)) {
            assert.ok(bound.height >= 44, `${width}px: ${bound.tag} touch target is only ${bound.height}px high`);
          }
        }
        await page.addScriptTag({ path: script });
        assert.equal(await page.locator(panel).count(), 1);
        assert.equal(await page.locator(tools).count(), 1);
        assert.equal(await page.locator('#cards-userscript-style').count(), 1);
        assert.equal(await page.evaluate(() => window.cardsAuto.state.running), false);
        assert.deepEqual(await page.evaluate(() => window.fixture.events.auto), []);
      } finally {
        await context.close();
      }
    }
  });

  await t.test('touch dragging moves the panel without toggling it and keeps it inside the viewport', async () => {
    const { context, page } = await fixture(browser, 360);
    try {
      const client = await context.newCDPSession(page);
      const summary = page.locator(`${panel} summary`);
      const assertInside = async () => {
        await page.waitForFunction(() => {
          const rect = document.querySelector('#cards-auto-panel').getBoundingClientRect();
          return rect.left >= -0.5 && rect.top >= -0.5 && rect.right <= innerWidth + 0.5 && rect.bottom <= innerHeight + 0.5;
        });
      };
      const dragTo = async (x, y) => {
        const rect = await summary.boundingBox();
        const start = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...start, id: 1 }] });
        for (let step = 1; step <= 5; step++) {
          await client.send('Input.dispatchTouchEvent', {
            type: 'touchMove', touchPoints: [{ id: 1, x: start.x + (x - start.x) * step / 5, y: start.y + (y - start.y) * step / 5 }]
          });
        }
        await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await assertInside();
      };
      await summary.tap();
      assert.equal(await page.locator(panel).evaluate(element => element.open), true);
      const before = await page.locator(panel).boundingBox();
      for (const [x, y] of [[1, 1], [359, 1], [359, 843], [1, 843]]) {
        await dragTo(x, y);
        assert.equal(await page.locator(panel).evaluate(element => element.open), true, 'dragging must not toggle the panel');
      }
      const after = await page.locator(panel).boundingBox();
      assert.ok(Math.abs(before.x - after.x) > 20 || Math.abs(before.y - after.y) > 20, 'touch dragging must move the panel');
      await summary.tap();
      assert.equal(await page.locator(panel).evaluate(element => element.open), false, 'a tap must still collapse the panel');
      await dragTo(359, 843);
      assert.equal(await page.locator(panel).evaluate(element => element.open), false, 'dragging the collapsed panel must keep it collapsed');
      await summary.tap();
      assert.equal(await page.locator(panel).evaluate(element => element.open), true, 'a tap must still expand after dragging');
      await assertInside();
      await page.setViewportSize({ width: 320, height: 568 });
      await assertInside();
      await summary.focus();
      await page.keyboard.press('Enter');
      assert.equal(await page.locator(panel).evaluate(element => element.open), false, 'keyboard activation must still collapse the panel');
      await page.keyboard.press('Enter');
      assert.equal(await page.locator(panel).evaluate(element => element.open), true, 'keyboard activation must still expand the panel');
      await assertInside();
    } finally {
      await context.close();
    }
  });

  await t.test('submits a name through the bundled opener and stops further actions', async () => {
    const { context, page } = await fixture(browser);
    try {
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.locator(`${panel} summary`).tap();
      await page.locator(`${panel} [data-name]`).fill('手机测试');
      await page.locator(`${panel} [data-start]`).tap();
      await page.waitForFunction(() => window.fixture.auto.submitted.length === 1, undefined, { timeout: 25_000 });
      assert.deepEqual(await page.evaluate(() => window.fixture.auto.submitted), ['手机测试']);
      await page.locator(`${panel} [data-stop]`).tap();
      await stopped(page);
      const events = await page.evaluate(() => window.fixture.events.auto);
      await page.waitForTimeout(350);
      assert.deepEqual(await page.evaluate(() => window.fixture.events.auto), events);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  await t.test('keeps scanning exclusive and supports cross-page search and numeric sorting', async () => {
    const { context, page } = await fixture(browser);
    try {
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const during = await page.evaluate(() => {
        window.cardsAuto.start();
        window.fixture.show('binder');
        document.querySelector('#cards-catalog-tools [data-build]').click();
        window.cardsAuto.start();
        return {
          running: window.cardsAuto.state.running,
          scanning: document.querySelector('#cards-catalog-tools').getAttribute('aria-busy')
        };
      });
      assert.deepEqual(during, { running: false, scanning: 'true' });
      await page.waitForFunction(() => document.querySelector('#cards-catalog-tools').getAttribute('aria-busy') === 'false' &&
        /已读取 47 张/.test(document.querySelector('#cards-catalog-tools [data-status]').textContent));
      assert.deepEqual(await page.evaluate(() => [...new Set(window.fixture.events.detailAutoBusy)]), []);
      assert.equal(await page.evaluate(() => window.fixture.events.detail.length), 0,
        'the userscript base index must not open card details');
      await page.locator(`${tools} [data-search]`).fill('跨页目标');
      assert.deepEqual(await page.locator('#binderList [data-person]').evaluateAll(nodes => nodes.map(node => node.dataset.person)), ['45:372']);
      await page.locator(`${tools} [data-search]`).fill('');
      await page.locator(`${tools} [data-sort]`).selectOption('score');
      await page.locator(`${tools} [data-direction]`).selectOption('desc');
      const scores = await page.locator('#binderList [data-person]').evaluateAll(nodes => nodes.map(node =>
        window.fixture.records.find(record => record.key === node.dataset.person).score));
      assert.equal(scores[0], 100);
      assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
      await page.locator(`${tools} [data-sort]`).selectOption('attribute-0');
      await page.waitForFunction(() => document.querySelector('#cards-catalog-tools').getAttribute('aria-busy') === 'false' &&
        new Set(window.fixture.events.detail).size === 47, undefined, { timeout: 60_000 });
      assert.equal(await page.evaluate(() => window.fixture.events.detail.length), 47,
        'attribute sorting should enrich each card once in the userscript');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
});
