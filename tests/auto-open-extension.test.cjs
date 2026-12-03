const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const panel = '#cards-auto-panel';
const tools = '#cards-catalog-tools';

async function fixture(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const html = await fs.readFile(path.join(__dirname, 'fixtures/catalog.html'), 'utf8');
  await page.route('https://100bcards.com/**', route => route.fulfill({ contentType: 'text/html', body: html }));
  await page.goto('https://100bcards.com/');
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'extension/manifest.json'), 'utf8'));
  await page.evaluate(version => {
    Object.defineProperty(window, 'chrome', {
      configurable: true,
      value: { runtime: { getManifest: () => ({ version }) } }
    });
  }, manifest.version);
  for (const css of manifest.content_scripts[0].css) {
    await page.addStyleTag({ path: path.join(root, 'extension', css) });
  }
  for (const script of manifest.content_scripts[0].js) {
    await page.addScriptTag({ path: path.join(root, 'extension', script) });
  }
  if (!await page.locator(panel).evaluate(element => element.open)) {
    await page.locator(`${panel} summary`).click();
  }
  return { context, page, manifest };
}

async function stopped(page) {
  await page.waitForFunction(() => !window.cardsAuto.state.running && !window.cardsAuto.state.busy);
}

test('integrated auto opener and catalog share the extension safely', { timeout: 60_000 }, async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());

  await t.test('loads both tools once and waits for an explicit start', async () => {
    const { context, page, manifest } = await fixture(browser);
    try {
      assert.equal(await page.locator(panel).count(), 1);
      assert.equal(await page.locator(tools).count(), 1);
      assert.equal(await page.locator(`${panel} [data-version]`).textContent(), `v${manifest.version}`);
      assert.deepEqual(await page.evaluate(() => window.fixture.events.auto), []);
      assert.equal(await page.evaluate(() => window.cardsAuto.state.running), false);
      await page.addScriptTag({ path: path.join(root, 'extension/auto-open.js') });
      await page.addScriptTag({ path: path.join(root, 'extension/content.js') });
      assert.equal(await page.locator(panel).count(), 1);
      assert.equal(await page.locator(tools).count(), 1);
    } finally {
      await context.close();
    }
  });

  await t.test('claims free packs and a chest, submits a name, and keeps waiting after opening inventory', async () => {
    const { context, page } = await fixture(browser);
    try {
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.locator(`${panel} [data-name]`).fill('测试名字');
      await page.locator(`${panel} [data-start]`).click();
      await page.waitForFunction(() => window.fixture.auto.draws === 3 &&
        document.querySelector('#cards-auto-panel [data-status]').textContent.includes('库存已处理完'), undefined, { timeout: 25_000 });
      const results = await page.evaluate(() => ({
        events: window.fixture.events.auto,
        submitted: window.fixture.auto.submitted,
        state: window.cardsAuto.state
      }));
      assert.equal(results.events.filter(value => value === 'claim').length, 1);
      assert.equal(results.events.filter(value => value === 'chest').length, 1);
      assert.equal(results.events.filter(value => value === 'pouch').length, 3);
      assert.deepEqual(results.submitted, ['测试名字']);
      assert.equal(results.state.running, true);
      await page.waitForTimeout(1_100);
      assert.equal(await page.evaluate(() => window.cardsAuto.state.running), true);
      await page.locator(`${panel} [data-stop]`).click();
      await stopped(page);
      const count = await page.evaluate(() => window.fixture.events.auto.length);
      await page.waitForTimeout(350);
      assert.equal(await page.evaluate(() => window.fixture.events.auto.length), count);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });

  await t.test('entering the catalog stops the active opener before native navigation', async () => {
    const { context, page } = await fixture(browser);
    try {
      await page.locator(`${panel} [data-start]`).click();
      await page.waitForFunction(() => window.cardsAuto.state.busy);
      await page.locator('#binderButton').click();
      await stopped(page);
      assert.equal(await page.locator('#binderView').isVisible(), true);
      const events = await page.evaluate(() => window.fixture.events.auto);
      assert.equal(events.at(-1), 'binder');
      await page.waitForTimeout(350);
      assert.deepEqual(await page.evaluate(() => window.fixture.events.auto), events);
    } finally {
      await context.close();
    }
  });

  await t.test('indexing waits for an in-flight opener to stop and rejects starting during the scan', async () => {
    const { context, page } = await fixture(browser);
    try {
      const during = await page.evaluate(() => {
        window.cardsAuto.start();
        window.fixture.show('binder');
        document.querySelector('#cards-catalog-tools [data-build]').click();
        window.cardsAuto.start();
        return {
          running: window.cardsAuto.state.running,
          scanning: document.querySelector('#cards-catalog-tools').getAttribute('aria-busy'),
          detailCount: window.fixture.events.detail.length
        };
      });
      assert.equal(during.running, false);
      assert.equal(during.scanning, 'true');
      assert.equal(during.detailCount, 0, 'scan must wait for the previous opener loop to settle');
      await page.waitForFunction(() => document.querySelector('#cards-catalog-tools').getAttribute('aria-busy') === 'false' &&
        /已读取 47 张/.test(document.querySelector('#cards-catalog-tools [data-status]').textContent));
      assert.equal(await page.evaluate(() => window.fixture.events.detail.length), 0,
        'the fast base index must not open card details');
      assert.deepEqual(await page.evaluate(() => [...new Set(window.fixture.events.detailAutoBusy)]), []);
      assert.equal(await page.evaluate(() => window.cardsAuto.state.running), false);
      assert.equal(await page.evaluate(() => window.fixture.events.auto.includes('pouch')), false);
      const blocked = await page.evaluate(() => {
        document.querySelector('#cards-catalog-tools [data-build]').click();
        window.cardsAuto.start();
        return {
          running: window.cardsAuto.state.running,
          status: document.querySelector('#cards-auto-panel [data-status]').textContent
        };
      });
      assert.equal(blocked.running, false);
      assert.match(blocked.status, /图鉴正在读取/);
      await page.waitForFunction(() => document.querySelector('#cards-catalog-tools').getAttribute('aria-busy') === 'false');
      await page.locator(`${tools} [data-search]`).fill('跨页目标');
      assert.equal(await page.locator('#binderList [data-person="45:372"]').count(), 1);
    } finally {
      await context.close();
    }
  });
});

test('resumes tearing a past-life pack after the name prompt closes', { timeout: 20_000 }, async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const { context, page } = await fixture(browser);
  try {
    await page.evaluate(() => {
      window.fixture.auto.inventory = { 'past:1': 1 };
      window.fixture.renderHome();
      window.fixture.show('home');
      document.querySelector('#marketButton').textContent = '市场 0';
      document.querySelector('#marketFree [data-free]').disabled = true;
      document.querySelector('#levelChest').textContent = '宝箱 0';

      const previousDialog = document.querySelector('#dialog');
      const dialog = document.createElement('dialog');
      dialog.id = 'dialog';
      dialog.setAttribute('aria-labelledby', 'dialogTitle');
      dialog.innerHTML = '<h2 id="dialogTitle" tabindex="-1"></h2><div id="dialogBody"></div>';
      previousDialog.replaceWith(dialog);
      window.fixture.namePack = { accepted: '', prompts: 0, pouchClicks: 0, draws: 0 };
      document.addEventListener('click', event => {
        if (event.target.closest('#pouch')) {
          event.stopImmediatePropagation();
          const flow = window.fixture.namePack;
          flow.pouchClicks++;
          if (!flow.accepted) {
            flow.prompts++;
            dialog.querySelector('#dialogTitle').textContent = '前世回忆包';
            dialog.querySelector('#dialogBody').innerHTML =
              '<input id="pastInput" type="text" placeholder="你的名字">' +
              '<button type="button" data-past>确定</button>';
            dialog.showModal();
          } else {
            flow.draws++;
            window.fixture.auto.draws++;
            window.fixture.auto.pile = 0;
            const pile = document.querySelector('#pileCount');
            if (pile) pile.textContent = '0';
            const count = Number((document.querySelector('#homeCount').textContent.match(/\d+/) || ['0'])[0]);
            document.querySelector('#homeCount').textContent = `已开启 ${count + 1} 包`;
            window.fixture.show('result');
            document.querySelector('#againButton').hidden = false;
            document.querySelector('#againButton').textContent = '下一包';
          }
          return;
        }
        if (event.target.closest('[data-past]')) {
          event.stopImmediatePropagation();
          const name = dialog.querySelector('#pastInput').value.trim();
          if (!name) return;
          window.fixture.namePack.accepted = name;
          dialog.close();
        }
      }, true);
    });

    await page.locator('#cards-auto-panel [data-name]').fill('测试名字');
    await page.locator('#cards-auto-panel [data-start]').click();
    await page.waitForFunction(() => window.fixture.namePack.accepted === '测试名字', undefined, { timeout: 5_000 });
    await page.waitForFunction(() => window.fixture.namePack.draws === 1 &&
      !document.querySelector('#resultView').hidden, undefined, { timeout: 5_000 });
    assert.deepEqual(await page.evaluate(() => ({
      ...window.fixture.namePack,
      namesakeOpened: window.cardsAuto.state.namesakeOpened,
      running: window.cardsAuto.state.running
    })), {
      accepted: '测试名字', prompts: 1, pouchClicks: 2, draws: 1,
      namesakeOpened: 1, running: true
    });
    await page.locator('#cards-auto-panel [data-stop]').click();
    await stopped(page);
  } finally {
    await context.close();
  }
});
