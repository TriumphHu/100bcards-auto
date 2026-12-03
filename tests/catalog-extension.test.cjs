const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const tools = '#cards-catalog-tools';

async function installExtension(page) {
  await page.addStyleTag({ path: path.join(root, 'extension/content.css') });
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'extension/manifest.json'), 'utf8'));
  for (const script of manifest.content_scripts[0].js) {
    await page.addScriptTag({ path: path.join(root, 'extension', script) });
  }
  await page.locator(tools).waitFor();
}

async function openFixture(browser, { recordCount = 47, storageFailure = false } = {}) {
  const context = await browser.newContext();
  const page = await context.newPage();
  let html = await fs.readFile(path.join(__dirname, 'fixtures/catalog.html'), 'utf8');
  if (recordCount !== 47) html = html.replace('length: 47', `length: ${recordCount}`);
  await page.route('https://100bcards.com/**', route => route.fulfill({ contentType: 'text/html', body: html }));
  await page.goto('https://100bcards.com/');
  if (storageFailure) {
    await page.evaluate(() => Object.defineProperty(window, 'indexedDB', {
      configurable: true,
      value: { open() { throw new DOMException('Storage unavailable', 'SecurityError'); } }
    }));
  }
  await installExtension(page);
  return { context, page };
}

async function buildIndex(page) {
  await page.locator(`${tools} [data-build]`).click();
  await page.waitForFunction(() => {
    const tools = document.querySelector('#cards-catalog-tools');
    const status = document.querySelector('#cards-catalog-tools [data-status]');
    return tools?.getAttribute('aria-busy') === 'false' && /已读取 \d+ 张/.test(status.textContent);
  }, undefined, { timeout: 60_000 });
}

async function waitForIdle(page) {
  await page.waitForFunction(() => document.querySelector('#cards-catalog-tools')?.getAttribute('aria-busy') === 'false',
    undefined, { timeout: 30_000 });
}

async function visibleKeys(page) {
  return page.locator('#binderList article.binder-card [data-person]').evaluateAll(nodes =>
    nodes.map(node => node.dataset.person));
}

async function allKeys(page) {
  const previous = page.locator('#binderView [data-page-step="-1"]');
  const next = page.locator('#binderView [data-page-step="1"]');
  while (await previous.isEnabled()) await previous.click();
  const keys = [];
  for (let index = 0; index < 10; index++) {
    keys.push(...await visibleKeys(page));
    if (!await next.isEnabled()) return keys;
    await next.click();
  }
  throw new Error('Extension pagination did not reach its final page');
}

test('MV3 manifest only injects catalog assets into 100bcards', async () => {
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'extension/manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.content_scripts.length, 1);
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://100bcards.com/*']);
  assert.ok(manifest.content_scripts[0].js.includes('content.js'));
  assert.deepEqual(manifest.content_scripts[0].js, ['auto-open.js', 'content.js']);
  assert.ok(manifest.content_scripts[0].css.includes('content.css'));
  assert.ok(!(manifest.permissions || []).includes('debugger'));
  assert.ok(!(manifest.host_permissions || []).includes('<all_urls>'));
});

test('Edge loads the unpacked MV3 extension and automatically enhances the catalog', { timeout: 30_000 }, async t => {
  const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  if (process.platform !== 'win32' || !await fs.access(edge).then(() => true, () => false)) {
    t.skip('Requires the regular Windows Edge installation');
    return;
  }
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'cards-catalog-mv3-'));
  let context;
  t.after(async () => {
    if (context) await context.close();
    const resolved = path.resolve(profile);
    assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep));
    assert.ok(path.basename(resolved).startsWith('cards-catalog-mv3-'));
    await fs.rm(resolved, { recursive: true, force: true });
  });
  const extension = path.join(root, 'extension');
  context = await chromium.launchPersistentContext(profile, {
    channel: 'msedge', headless: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [`--load-extension=${extension}`, `--disable-extensions-except=${extension}`]
  });
  const html = await fs.readFile(path.join(__dirname, 'fixtures/catalog.html'), 'utf8');
  await context.route('https://100bcards.com/**', route => route.fulfill({ contentType: 'text/html', body: html }));
  const page = context.pages()[0] || await context.newPage();
  await page.goto('https://100bcards.com/');
  await page.locator(tools).waitFor();
  assert.equal(await page.locator('#cards-auto-panel').count(), 1);
  await page.locator('#cards-auto-panel summary').click();
  await page.locator('#cards-auto-panel [data-start]').click();
  await page.waitForFunction(() => window.fixture.events.auto.includes('claim'));
  await page.locator('#binderButton').click();
  await page.waitForFunction(() =>
    !document.querySelector('#cards-auto-panel [data-start]').disabled &&
    document.querySelector('#cards-auto-panel [data-status]').textContent === '已停止');
  assert.equal(await page.locator('#binderView').isVisible(), true);
  await buildIndex(page);
  assert.match(await page.locator(`${tools} [data-status]`).textContent(), /已读取 47 张/);
  await page.locator(`${tools} [data-search]`).fill('跨页目标');
  assert.deepEqual(await visibleKeys(page), ['45:372']);
});

test('catalog enhancement uses native pagination, details and favorites', { timeout: 90_000 }, async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const { context, page } = await openFixture(browser);
  t.after(() => context.close());
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  await t.test('preserves native first page until indexing is requested', async () => {
    assert.equal((await visibleKeys(page)).length, 20);
    assert.equal(await page.locator('#binderPager [data-page="1"]').isEnabled(), true);
    assert.equal(await page.evaluate(() => window.fixture.events.detail.length), 0);
    await buildIndex(page);
    assert.equal(await page.evaluate(() => window.fixture.events.detail.length), 0,
      'the fast index must not open card details');
    assert.ok(await page.evaluate(() => window.fixture.events.pager) > 0);
    assert.deepEqual(await allKeys(page), await page.evaluate(() => window.fixture.records.map(record => record.key)));
  });

  await t.test('search reaches other pages, matches case-insensitively and clears empty results', async () => {
    const search = page.locator(`${tools} [data-search]`);
    await search.fill('跨页目标');
    assert.deepEqual(await allKeys(page), ['45:372']);
    await search.fill('alpha');
    assert.deepEqual(new Set(await allKeys(page)), new Set(['1:240', '26:315']));
    await search.fill('不存在的名字');
    assert.deepEqual(await visibleKeys(page), []);
    await search.fill('');
    assert.equal((await allKeys(page)).length, 47);
  });

  await t.test('score, age, rarity and all six attributes sort numerically in both directions', async () => {
    const records = await page.evaluate(() => window.fixture.records);
    const byKey = new Map(records.map(record => [record.key, record]));
    const fields = ['score', 'tier', 'age', ...Array.from({ length: 6 }, (_, i) => `attribute-${i}`)];
    await page.locator(`${tools} [data-sort]`).selectOption('attribute-0');
    await page.waitForFunction(count => new Set(window.fixture.events.detail).size === count,
      records.length, { timeout: 60_000 });
    await waitForIdle(page);
    assert.equal(await page.evaluate(() => window.fixture.events.detail.length), records.length,
      'choosing an attribute sort should enrich each card once');
    for (const field of fields) {
      for (const direction of ['asc', 'desc']) {
        await page.locator(`${tools} [data-sort]`).selectOption(field);
        await page.locator(`${tools} [data-direction]`).selectOption(direction);
        const values = (await allKeys(page)).map(key => {
          const record = byKey.get(key);
          return field.startsWith('attribute-') ? record.attributes[Number(field.slice(10))] : record[field];
        });
        assert.equal(values.length, records.length, `${field} ${direction}: lost records`);
        const known = values.filter(value => value !== null);
        assert.deepEqual(known, [...known].sort((a, b) => direction === 'asc' ? a - b : b - a), `${field} ${direction}`);
        if (values.includes(null)) assert.equal(values.at(-1), null, `${field} ${direction}: missing values must be last`);
      }
    }
  });

  await t.test('retains native tier and favorites filters and native card actions', async () => {
    await page.locator('#tierFilter [data-tier="0"]').click();
    await page.locator('#tierFilter [data-tier="2"]').click();
    await page.locator('#favoritesTab').click();
    const expected = await page.evaluate(() => window.fixture.records
      .filter(record => [0, 2].includes(record.tier) && record.favorite).map(record => record.key));
    assert.deepEqual(new Set(await allKeys(page)), new Set(expected));
    await buildIndex(page);
    assert.equal(await page.locator('#favoritesTab').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#tierFilter [data-tier="0"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#tierFilter [data-tier="2"]').getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator(`${tools} [data-status]`).textContent(), /已读取 47 张/);
    assert.deepEqual(new Set(await allKeys(page)), new Set(expected));
    const key = (await visibleKeys(page))[0];
    const before = await page.evaluate(() => window.fixture.events.detail.length);
    await page.locator(`#binderList [data-person="${key}"]`).click();
    await page.locator('#resultView').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => window.fixture.events.detail.length), before + 1);
    await page.locator('#resultBack').click();
    await page.locator('#binderView').waitFor({ state: 'visible' });
    const beforeFavorite = await page.evaluate(() => window.fixture.events.favorite.length);
    await page.locator(`#binderList [data-favorite="${key}"]`).click();
    assert.equal(await page.evaluate(() => window.fixture.events.favorite.length), beforeFavorite + 1);
    await page.waitForFunction(key => ![...document.querySelectorAll('#binderList [data-person]')].some(node => node.dataset.person === key), key);
    assert.ok(!(await allKeys(page)).includes(key), 'unfavorited card should leave favorites view');
    await page.locator('#allTab').click();
    await page.locator('#tierFilter [data-tier="0"]').click();
  });

  await t.test('re-reading discovers cards added after the previous index', async () => {
    await page.locator('#allTab').click();
    for (const tier of await page.locator('#tierFilter [aria-pressed="true"]').all()) await tier.click();
    await page.locator(`${tools} [data-search]`).fill('');
    await page.evaluate(() => window.fixture.addRecord());
    await buildIndex(page);
    await page.locator(`${tools} [data-search]`).fill('新增卡片');
    assert.deepEqual(await allKeys(page), ['999:720']);
    await page.locator(`${tools} [data-search]`).fill('');
    assert.equal((await allKeys(page)).length, 48);
    await page.evaluate(() => window.fixture.removeRecord('999:720'));
    await buildIndex(page);
    assert.match(await page.locator(`${tools} [data-status]`).textContent(), /已读取 47 张/);
    await page.locator(`${tools} [data-search]`).fill('新增卡片');
    assert.deepEqual(await visibleKeys(page), []);
    await page.locator(`${tools} [data-search]`).fill('');
    assert.deepEqual(errors, []);
  });

  await t.test('canceling a re-read restores native filters and leaves existing results usable', async () => {
    await page.locator('#tierFilter [data-tier="2"]').click();
    await page.locator('#favoritesTab').click();
    await page.evaluate(() => {
      const button = document.querySelector('#cards-catalog-tools [data-build]');
      button.click();
      if (document.querySelector('#cards-catalog-tools').getAttribute('aria-busy') !== 'true') throw new Error('Indexing did not start');
      button.click();
    });
    await page.waitForFunction(() => document.querySelector('#cards-catalog-tools').getAttribute('aria-busy') === 'false');
    assert.equal(await page.locator('#favoritesTab').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#tierFilter [data-tier="2"]').getAttribute('aria-pressed'), 'true');
    const expected = await page.evaluate(() => window.fixture.records.filter(record => record.favorite && record.tier === 2).map(record => record.key));
    assert.deepEqual(new Set(await allKeys(page)), new Set(expected));
    assert.deepEqual(errors, []);
  });

  await t.test('favorites changed inside native details stay synchronized after returning', async () => {
    await page.locator('#allTab').click();
    for (const tier of await page.locator('#tierFilter [aria-pressed="true"]').all()) await tier.click();
    await page.locator(`${tools} [data-search]`).fill('Alpha');
    const key = (await visibleKeys(page))[0];
    const before = await page.locator(`#binderList [data-favorite="${key}"]`).getAttribute('aria-pressed');
    await page.locator(`#binderList [data-person="${key}"]`).click();
    await page.locator('#favoriteButton').click();
    await page.locator('#resultBack').click();
    await page.waitForFunction(({ key, before }) => document.querySelector(`#binderList [data-favorite="${key}"]`)?.getAttribute('aria-pressed') !== before, { key, before });
    const after = await page.locator(`#binderList [data-favorite="${key}"]`).getAttribute('aria-pressed');
    assert.equal(after, before === 'true' ? 'false' : 'true');
    assert.deepEqual(errors, []);
  });
});

test('catalog indexes large collections quickly and resumes attribute enrichment', { timeout: 90_000 }, async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());

  await t.test('builds a 1000-card base index without opening any details', async () => {
    const { context, page } = await openFixture(browser, { recordCount: 1_000 });
    try {
      await page.evaluate(() => { window.fixture.records[46].score = null; });
      await buildIndex(page);
      assert.match(await page.locator(`${tools} [data-status]`).textContent(), /已读取 1000 张/);
      assert.equal(await page.evaluate(() => window.fixture.events.detail.length), 0);
      assert.equal(await page.evaluate(() => window.fixture.events.pager), 49);
    } finally {
      await context.close();
    }
  });

  await t.test('cancels after committed cards, resumes without duplicates, and survives reload', async () => {
    const { context, page } = await openFixture(browser);
    try {
      await buildIndex(page);
      const count = await page.evaluate(() => window.fixture.records.length);
      await page.evaluate(() => {
        const status = document.querySelector('#cards-catalog-tools [data-status]');
        const cancelAfterCheckpoint = new MutationObserver(() => {
          const match = status.textContent.match(/正在补全六项属性 · 已提交 (\d+) \/ 47 张/);
          if (match && Number(match[1]) >= 5) {
            cancelAfterCheckpoint.disconnect();
            document.querySelector('#cards-catalog-tools [data-build]').click();
          }
        });
        cancelAfterCheckpoint.observe(status, { childList: true, characterData: true, subtree: true });
        document.querySelector('#cards-catalog-tools [data-enrich]').click();
      });
      await waitForIdle(page);
      const partial = await page.evaluate(() => window.fixture.events.detail.length);
      assert.ok(partial > 0 && partial < count, `expected a partial checkpoint, got ${partial}/${count}`);

      await page.locator(`${tools} [data-enrich]`).click();
      await page.waitForFunction(count => document.querySelector('#cards-catalog-tools')?.getAttribute('aria-busy') === 'false' &&
        new Set(window.fixture.events.detail).size === count, count, { timeout: 60_000 });
      const resumed = await page.evaluate(() => window.fixture.events.detail);
      assert.equal(resumed.length, count, 'resuming should visit only cards not already checkpointed');
      assert.equal(new Set(resumed).size, count, 'each card detail should be opened exactly once');

      await page.reload();
      await installExtension(page);
      await buildIndex(page);
      assert.equal(await page.evaluate(() => window.fixture.events.detail.length), 0);
      await page.locator(`${tools} [data-sort]`).selectOption('attribute-0');
      assert.equal(await page.evaluate(() => window.fixture.events.detail.length), 0,
        'a completed attribute index should be reused after reload');
    } finally {
      await context.close();
    }
  });

  await t.test('finishes the in-memory scan when IndexedDB is unavailable', async () => {
    const { context, page } = await openFixture(browser, { storageFailure: true });
    try {
      await buildIndex(page);
      assert.match(await page.locator(`${tools} [data-status]`).textContent(), /已读取 47 张/);
      assert.equal(await page.evaluate(() => window.fixture.events.detail.length), 0);
      assert.deepEqual(await page.evaluate(() => window.fixture.events.pager), 2);
    } finally {
      await context.close();
    }
  });
});
