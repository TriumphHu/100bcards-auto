const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');

test('upgrade dialogs interrupt pending opener actions without stranding the loop', { timeout: 20_000 }, async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());

  for (const source of ['extension/auto-open.js', 'userscript/100bcards-helper.user.js']) {
    await t.test(`${source}: upgrade during chest confirmation is dismissed and opening resumes`, async () => {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        await page.clock.install({ time: new Date('2026-12-03T00:00:00Z') });
        const html = await fs.readFile(path.join(__dirname, 'fixtures/catalog.html'), 'utf8');
        await page.route('https://100bcards.com/**', route => route.fulfill({ contentType: 'text/html', body: html }));
        await page.goto('https://100bcards.com/');
        await page.clock.pauseAt(new Date('2026-12-03T00:01:00Z'));
        await page.evaluate(() => {
          window.fixture.auto.inventory = { 'base:1': 1 };
          window.fixture.renderHome();
          window.fixture.show('home');
          document.querySelector('#marketButton').textContent = '市场 0';
          document.querySelector('#marketFree [data-free]').disabled = true;

          const modal = document.createElement('div');
          modal.id = 'levelDialog';
          modal.setAttribute('role', 'dialog');
          modal.setAttribute('aria-modal', 'true');
          modal.hidden = true;
          const ok = document.querySelector('#levelDialogOk');
          ok.before(modal);
          modal.append(ok);
          ok.hidden = false;
          window.upgradeFixture = { shown: 0, closed: 0, attempts: 0, ignored: 0, claimed: 0 };
          document.addEventListener('click', event => {
            if (!event.target.closest('#levelChest')) return;
            // The real claim handler ignores a click while the upgrade modal is open.
            event.stopImmediatePropagation();
            const fixture = window.upgradeFixture;
            fixture.attempts++;
            if (!fixture.shown) {
              fixture.shown++;
              modal.hidden = false;
            }
            if (!modal.hidden) {
              fixture.ignored++;
              return;
            }
            fixture.claimed++;
            window.fixture.events.auto.push('chest');
            document.querySelector('#levelChest').textContent = '宝箱 0';
          }, true);
          ok.addEventListener('click', () => {
            window.upgradeFixture.closed++;
            modal.hidden = true;
          });
        });
        await page.addScriptTag({ path: path.join(root, source) });
        await page.evaluate(() => { window.cardsAuto.start(); });
        await page.clock.runFor(20_000);
        const result = await page.evaluate(() => ({
          ...window.upgradeFixture,
          visible: !document.querySelector('#levelDialog').hidden,
          draws: window.fixture.auto.draws,
          chests: window.cardsAuto.state.chests,
          running: window.cardsAuto.state.running,
          status: document.querySelector('#cards-auto-panel [data-status]').textContent
        }));
        assert.equal(result.shown, 1, 'the fixture must reach the interrupting upgrade');
        assert.equal(result.closed, 1, `upgrade must close during the pending claim: ${JSON.stringify(result)}`);
        assert.equal(result.visible, false, 'upgrade must not remain on screen');
        assert.equal(result.attempts, 2, 'retry the ignored claim once after dismissing the upgrade');
        assert.equal(result.ignored, 1, 'only the race-triggering click may be ignored');
        assert.equal(result.claimed, 1, 'claim exactly one chest after the upgrade closes');
        assert.equal(result.chests, 1, 'only a completed chest claim may increment the opener count');
        assert.equal(result.draws, 1, 'the existing pack must open after dismissing the upgrade');
        assert.equal(result.running, true, 'the opener must keep waiting instead of stopping on timeout');
        await page.evaluate(() => { window.cardsAuto.stop(); });
        await page.clock.runFor(1_000);
      } finally {
        await context.close();
      }
    });

    for (const mode of ['disabled', 'hidden', 'replacement', 'css-hidden-dialog']) {
      await t.test(`${source}: ${mode} upgrade prompts finish and opening resumes`, async () => {
        const context = await browser.newContext();
        try {
          const page = await context.newPage();
          await page.clock.install({ time: new Date('2026-12-03T00:00:00Z') });
          const html = await fs.readFile(path.join(__dirname, 'fixtures/catalog.html'), 'utf8');
          await page.route('https://100bcards.com/**', route => route.fulfill({ contentType: 'text/html', body: html }));
          await page.goto('https://100bcards.com/');
          await page.clock.pauseAt(new Date('2026-12-03T00:01:00Z'));
          await page.evaluate(mode => {
            window.fixture.auto.inventory = { 'base:1': 1 };
            window.fixture.renderHome();
            window.fixture.show('home');
            document.querySelector('#marketButton').textContent = '市场 0';
            document.querySelector('#marketFree [data-free]').disabled = true;
            document.querySelector('#levelChest').textContent = '宝箱 0';

            const modal = document.createElement('div');
            modal.id = 'levelDialog';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            if (mode === 'css-hidden-dialog') modal.style.display = 'none';
            const heading = document.createElement('h2');
            heading.textContent = '等级提升：2';
            modal.append(heading);
            let ok = document.querySelector('#levelDialogOk');
            ok.before(modal);
            modal.append(ok);
            ok.hidden = mode === 'hidden';
            ok.disabled = mode === 'disabled';
            window.upgradeFixture = {
              shown: mode === 'css-hidden-dialog' ? 0 : mode === 'replacement' ? 3 : 1,
              closed: 0
            };
            const acknowledge = () => {
              const fixture = window.upgradeFixture;
              fixture.closed++;
              modal.hidden = true;
              if (fixture.closed < fixture.shown) {
                setTimeout(() => {
                  heading.textContent = `等级提升：${fixture.closed + 2}`;
                  const next = ok.cloneNode(true);
                  ok.replaceWith(next);
                  ok = next;
                  ok.addEventListener('click', acknowledge);
                  modal.hidden = false;
                }, 100);
              }
            };
            ok.addEventListener('click', acknowledge);
            if (mode === 'disabled' || mode === 'hidden') {
              setTimeout(() => { ok.disabled = false; ok.hidden = false; }, 300);
            }
          }, mode);
          await page.addScriptTag({ path: path.join(root, source) });
          await page.evaluate(() => { window.cardsAuto.start(); });
          await page.clock.runFor(20_000);
          const result = await page.evaluate(() => ({
            ...window.upgradeFixture,
            visible: !document.querySelector('#levelDialog').hidden &&
              getComputedStyle(document.querySelector('#levelDialog')).display !== 'none',
            draws: window.fixture.auto.draws,
            running: window.cardsAuto.state.running,
            status: document.querySelector('#cards-auto-panel [data-status]').textContent
          }));
          const expectedShown = mode === 'css-hidden-dialog' ? 0 : mode === 'replacement' ? 3 : 1;
          assert.equal(result.closed, expectedShown, `all ${mode} upgrade prompts must be acknowledged: ${JSON.stringify(result)}`);
          assert.equal(result.visible, false, 'upgrade must not remain on screen');
          assert.equal(result.draws, 1, 'the existing pack must open after the upgrade prompts');
          assert.equal(result.running, true, 'the opener must keep waiting instead of stopping on timeout');
          await page.evaluate(() => { window.cardsAuto.stop(); });
          await page.clock.runFor(1_000);
        } finally {
          await context.close();
        }
      });
    }

    for (const phase of ['startup', 'selection-delay']) {
      await t.test(`${source}: upgrade during ${phase} resumes without losing the selected pack`, async () => {
        const context = await browser.newContext();
        try {
          const page = await context.newPage();
          await page.clock.install({ time: new Date('2026-12-03T00:00:00Z') });
          const html = await fs.readFile(path.join(__dirname, 'fixtures/catalog.html'), 'utf8');
          await page.route('https://100bcards.com/**', route => route.fulfill({ contentType: 'text/html', body: html }));
          await page.goto('https://100bcards.com/');
          await page.clock.pauseAt(new Date('2026-12-03T00:01:00Z'));
          await page.evaluate(phase => {
            window.fixture.auto.inventory = { 'base:1': 1 };
            window.fixture.renderHome();
            window.fixture.show(phase === 'startup' ? 'binder' : 'home');
            document.querySelector('#marketButton').textContent = '市场 0';
            document.querySelector('#marketFree [data-free]').disabled = true;
            document.querySelector('#levelChest').textContent = '宝箱 0';
            const modal = document.createElement('div');
            modal.id = 'levelDialog';
            modal.hidden = true;
            const ok = document.querySelector('#levelDialogOk');
            ok.before(modal);
            modal.append(ok);
            ok.hidden = false;
            window.upgradeFixture = { shown: 0, closed: 0, ignored: 0 };
            const showUpgrade = () => {
              if (window.upgradeFixture.shown) return;
              window.upgradeFixture.shown++;
              modal.hidden = false;
            };
            ok.addEventListener('click', () => {
              window.upgradeFixture.closed++;
              modal.hidden = true;
            });
            document.addEventListener('click', event => {
              if (phase === 'startup' && event.target.closest('#homeButton') && !window.upgradeFixture.shown) {
                setTimeout(showUpgrade, 50);
              }
              if (event.target.closest('#tray [data-pack]') && !modal.hidden) {
                window.upgradeFixture.ignored++;
                event.stopImmediatePropagation();
              }
            }, true);
            if (phase === 'selection-delay') {
              const observer = new MutationObserver(() => {
                if (!document.querySelector('#cards-auto-panel [data-status]')?.textContent.startsWith('选择')) return;
                observer.disconnect();
                setTimeout(showUpgrade, 50);
              });
              observer.observe(document.body, { subtree: true, childList: true, characterData: true });
            }
          }, phase);
          await page.addScriptTag({ path: path.join(root, source) });
          await page.evaluate(() => { window.cardsAuto.start(); });
          await page.clock.runFor(20_000);
          const result = await page.evaluate(() => ({
            ...window.upgradeFixture,
            draws: window.fixture.auto.draws,
            selections: window.fixture.events.auto.filter(event => event.startsWith('select:')).length,
            running: window.cardsAuto.state.running,
            status: document.querySelector('#cards-auto-panel [data-status]').textContent
          }));
          assert.equal(result.shown, 1, `the ${phase} interrupt must actually occur`);
          assert.equal(result.closed, 1, `the ${phase} upgrade must close: ${JSON.stringify(result)}`);
          assert.equal(result.ignored, 0, 'do not click a pack while the upgrade blocks it');
          assert.equal(result.selections, 1, 'select the existing pack exactly once');
          assert.equal(result.draws, 1, 'the selected pack must open after the upgrade');
          assert.equal(result.running, true, 'startup must not exit early after an upgrade interrupt');
          await page.evaluate(() => { window.cardsAuto.stop(); });
          await page.clock.runFor(1_000);
          const stopped = await page.evaluate(() => ({
            events: window.fixture.events.auto,
            running: window.cardsAuto.state.running,
            busy: window.cardsAuto.state.busy
          }));
          assert.equal(stopped.running, false);
          assert.equal(stopped.busy, false);
          await page.clock.runFor(2_000);
          assert.deepEqual(await page.evaluate(() => window.fixture.events.auto), stopped.events, 'stopping must prevent later page actions');
        } finally {
          await context.close();
        }
      });
    }
  }
});
