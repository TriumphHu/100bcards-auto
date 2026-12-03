(() => {
  'use strict';
  if (location.hostname !== '100bcards.com') {
    throw new Error('请在 https://100bcards.com/ 页面运行。');
  }
  if (window.cardsAuto) {
    if (window.cardsAuto.version === 'extension-v1') {
      window.cardsAuto.show();
      return;
    }
    if (window.cardsAuto.state?.running || window.cardsAuto.state?.busy) {
      throw new Error('请先停止旧版自动开包，再运行新版。');
    }
    window.cardsAuto.stop?.();
    document.querySelector('#cards-auto-panel')?.remove();
  }

  const $ = selector => document.querySelector(selector);
  const visible = el => {
    if (!el || !el.isConnected) return false;
    for (let p = el; p; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (p.hidden || style.display === 'none' || style.visibility === 'hidden' ||
          Number(style.opacity) === 0) return false;
    }
    return el.getClientRects().length > 0;
  };
  const ready = el => visible(el) && !el.disabled;
  const number = el => Number((el?.textContent.match(/\d+/) || ['0'])[0]);
  const total = () => number($('#homeCount'));
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const namesake = key => key?.startsWith('namesake:');
  const MARKET_RECHECK_MS = 60_000;
  const state = {
    running: false, busy: false, opened: 0, claimed: 0, chests: 0,
    namesakeOpened: 0, name: '', upgrades: 0
  };
  let version = window.cardsAutoUserscriptVersion;
  try {
    version = window.chrome?.runtime?.getManifest?.().version || version;
  } catch {}
  version ||= 'dev';
  let baseline = 0;
  let pendingSelection = null;
  let pendingNameTear = false;
  let skipCurrent = false;
  let lastMarketCheck = 0;
  let emptyMarketBadge = null;
  let runFinished = Promise.resolve();
  let finishRun;

  const panel = document.createElement('details');
  panel.id = 'cards-auto-panel';
  panel.open = !window.matchMedia('(max-width: 600px)').matches &&
    !visible($('#binderView')) && !visible($('#trophyView'));
  panel.setAttribute('aria-label', '自动开包控制');
  panel.style.cssText = 'position:fixed;top:12px;right:12px;z-index:2147483647;' +
    'width:255px;max-width:calc(100vw - 24px);box-sizing:border-box;padding:14px;border-radius:12px;background:#221a38;color:white;' +
    'box-shadow:0 4px 22px #0006;font:14px/1.6 sans-serif;text-align:left';
  panel.innerHTML = '<summary style="cursor:pointer;font-weight:700">自动开包 ' +
    '<small data-version style="margin-left:5px;opacity:.7;font-size:.75em"></small></summary><div data-status>准备就绪</div>' +
    '<div data-counts></div><div style="display:flex;gap:8px;margin-top:8px">' +
    '<button type="button" data-start>开始</button>' +
    '<button type="button" data-stop>停止</button></div>' +
    '<label style="display:block;margin-top:8px">卡包名字 ' +
    '<input type="text" data-name autocomplete="off" ' +
    'style="box-sizing:border-box;width:100%;margin-top:4px;padding:5px"></label>' +
    '<small>填写后用于需要名字的卡包；留空时跳过。库存处理完后每分钟检查市场，点停止结束。查看图鉴时自动停止。</small>';
  panel.querySelector('[data-version]').textContent = `v${version}`;
  for (const button of panel.querySelectorAll('button')) {
    button.style.cssText = 'padding:6px 16px;border:0;border-radius:6px;' +
      'background:#ebdcff;color:#211332;cursor:pointer;font:inherit';
  }
  document.body.append(panel);
  const handle = panel.querySelector('summary');
  const mobilePanel = window.matchMedia('(max-width: 600px)');
  let drag = null;
  let suppressClick = false;
  const clampPanel = (left, top) => {
    if (!mobilePanel.matches || !panel.hasAttribute('data-dragged')) return;
    const rect = panel.getBoundingClientRect();
    panel.style.setProperty('--cards-panel-left',
      `${Math.max(0, Math.min(left ?? rect.left, window.innerWidth - rect.width))}px`);
    panel.style.setProperty('--cards-panel-top',
      `${Math.max(0, Math.min(top ?? rect.top, window.innerHeight - rect.height))}px`);
  };
  handle.addEventListener('pointerdown', event => {
    if (!mobilePanel.matches || !event.isPrimary || event.button !== 0) return;
    const rect = panel.getBoundingClientRect();
    suppressClick = false;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY,
      left: rect.left, top: rect.top, moved: false };
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', event => {
    if (!mobilePanel.matches || !drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) <= 6) return;
    drag.moved = true;
    event.preventDefault();
    panel.setAttribute('data-dragged', '');
    clampPanel(drag.left + dx, drag.top + dy);
  });
  const finishDrag = event => {
    if (!drag || drag.id !== event.pointerId) return;
    suppressClick = event.type === 'pointerup' || drag.moved;
    // A mobile browser can omit the compatibility click after a drag.
    if (event.type === 'pointerup' && !drag.moved) panel.open = !panel.open;
    drag = null;
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
  };
  handle.addEventListener('pointerup', finishDrag);
  handle.addEventListener('pointercancel', finishDrag);
  handle.addEventListener('lostpointercapture', finishDrag);
  handle.addEventListener('click', event => {
    if (!mobilePanel.matches || !suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  panel.addEventListener('toggle', () => clampPanel());
  window.addEventListener('resize', () => clampPanel());
  const status = message => {
    state.opened = Math.max(0, total() - baseline);
    panel.querySelector('[data-start]').disabled = state.busy;
    panel.querySelector('[data-status]').textContent = message;
    panel.querySelector('[data-counts]').textContent =
      `本次开 ${state.opened} 包 · 领取 ${state.claimed} 项 · 宝箱领取 ${state.chests} 次 · 同名包 ${state.namesakeOpened} 个 · 升级 ${state.upgrades} 次`;
  };
  const upgradePending = () => {
    const dialog = $('#levelDialog');
    return dialog ? visible(dialog) : visible($('#levelDialogOk'));
  };
  const wait = async (test, label, { interruptOnUpgrade = true } = {}) => {
    const end = Date.now() + 15000;
    while (state.running && Date.now() < end) {
      if (test()) return true;
      if (interruptOnUpgrade && upgradePending()) return false;
      await sleep(100);
    }
    if (!state.running) return false;
    throw new Error(`${label}超时，已停止，请查看页面。`);
  };
  const click = el => {
    if (!state.running || !ready(el)) throw new Error('目标按钮暂不可用，已停止。');
    el.click();
  };
  const settleHome = async () => {
    if (!await wait(() => visible($('#homeView')) && ready($('#pouch')),
      '返回主页')) return false;
    if (upgradePending()) return false;
    // Selecting a tray pack animates the existing DOM; visibility alone is insufficient.
    await sleep(800);
    return state.running && !upgradePending();
  };
  const resultSignature = () => $('#resultView')?.textContent;
  const claimLabel = el => [...el.childNodes].filter(node => node.nodeType === 3)
    .map(node => node.textContent).join('').trim();

  async function step() {
    if (upgradePending()) {
      status('关闭升级提醒');
      if (!await wait(() => ready($('#levelDialogOk')), '等待升级按钮',
        { interruptOnUpgrade: false })) return false;
      click($('#levelDialogOk'));
      const confirmed = await wait(() => !upgradePending(), '关闭升级提醒',
        { interruptOnUpgrade: false });
      if (confirmed) state.upgrades++;
      return true;
    }
    if (visible($('#dialog'))) {
      const dialog = $('#dialog');
      const nameField = [...dialog.querySelectorAll('input')]
        .find(field => ['text', 'search'].includes(field.type) && ready(field));
      if (nameField) {
        if (!state.name) {
          skipCurrent = true;
          status('跳过需要名字的卡包');
          document.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Escape', code: 'Escape', bubbles: true
          }));
          await wait(() => !visible($('#dialog')), '关闭名字输入框');
          return true;
        }
        const beforeTotal = total();
        const beforePile = number($('#pileCount'));
        status('填写卡包名字');
        nameField.focus();
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(nameField, state.name);
        else nameField.value = state.name;
        nameField.dispatchEvent(new Event('input', { bubbles: true }));
        nameField.dispatchEvent(new Event('change', { bubbles: true }));
        const form = nameField.form;
        const submit = [...dialog.querySelectorAll('button')].find(button => {
          const label = `${button.getAttribute('aria-label') || ''} ${button.textContent}`.trim();
          return ready(button) && /(确定|确认|搜索|查找|打开|提交|继续|下一步)/.test(label);
        });
        if (form?.requestSubmit) {
          form.requestSubmit();
        } else if (submit) {
          click(submit);
        } else {
          nameField.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Enter', code: 'Enter', bubbles: true
          }));
          nameField.dispatchEvent(new KeyboardEvent('keyup', {
            key: 'Enter', code: 'Enter', bubbles: true
          }));
        }
        const opened = await wait(() => !visible(dialog) || visible($('#resultView')) ||
          total() > beforeTotal || number($('#pileCount')) < beforePile, '提交卡包名字');
        const packOpened = visible($('#resultView')) || total() > beforeTotal ||
          number($('#pileCount')) < beforePile;
        if (opened && packOpened) state.namesakeOpened++;
        else if (opened && !visible(dialog)) pendingNameTear = true;
        return true;
      }
      throw new Error('遇到需要手动处理的弹窗，已停止。');
    }
    if (visible($('#resultView'))) {
      const next = $('#againButton');
      if (!await wait(() => ready(next),
        '显示下一步按钮')) return true;
      if (upgradePending()) return true;
      const label = next.textContent.trim();
      if (!['下一张', '下一包'].includes(label)) {
        throw new Error(`未识别的操作“${label}”，已停止。`);
      }
      const before = resultSignature();
      status(label);
      click(next);
      if (!await wait(() => visible($('#homeView')) ||
        resultSignature() !== before, label)) return true;
      if (visible($('#homeView'))) await settleHome();
      return true;
    }
    if (visible($('#marketView'))) {
      const claim = [...document.querySelectorAll(
        '#marketFree button[data-free], #baseOffer button[data-base], #marketGrid button[data-claim]'
      )].find(el => ready(el) && /^(免费领取|领取)$/.test(claimLabel(el)));
      if (claim) {
        status('领取免费卡包');
        click(claim);
        const confirmed = await wait(() => !claim.isConnected || claim.disabled ||
          !/^(免费领取|领取)$/.test(claimLabel(claim)), '领取免费卡包');
        if (confirmed) {
          state.claimed++;
          emptyMarketBadge = null;
        }
      } else {
        lastMarketCheck = Date.now();
        emptyMarketBadge = number($('#marketButton'));
        click($('#homeButton'));
        await settleHome();
      }
      return true;
    }
    if (visible($('#homeView'))) {
      const badge = number($('#marketButton'));
      const marketCheckDue = Date.now() - lastMarketCheck >= MARKET_RECHECK_MS;
      const marketBadgeChanged = badge > 0 && badge !== emptyMarketBadge &&
        Date.now() - lastMarketCheck > 3000;
      if (marketCheckDue || marketBadgeChanged) {
        status('检查市场免费卡包');
        click($('#marketButton'));
        await wait(() => visible($('#marketView')),
          '进入市场');
        return true;
      }
      const chest = $('#levelChest');
      const chestCount = number(chest);
      if (chestCount > 0 && ready(chest)) {
        status('领取右上角宝箱');
        click(chest);
        const confirmed = await wait(() => {
          const current = $('#levelChest');
          return !current || number(current) < chestCount;
        }, '领取右上角宝箱');
        if (confirmed) state.chests++;
        return true;
      }
      if (pendingNameTear) {
        status('继续开包');
        click($('#pouch'));
        pendingNameTear = false;
        const opened = await wait(() => visible($('#resultView')) || visible($('#dialog')),
          '开包动画');
        if (opened && visible($('#resultView'))) state.namesakeOpened++;
        return true;
      }
      const packs = [...document.querySelectorAll('#tray button[data-pack]')];
      const safe = packs.find(el => (!namesake(el.dataset.pack) || state.name) && number(el) > 0);
      if (!pendingSelection && safe) {
        pendingSelection = safe.dataset.pack;
        const key = pendingSelection;
        const beforeCount = number(safe);
        status(`选择${safe.getAttribute('aria-label')}`);
        // The tray scrolls horizontally. Bring the chosen pack into view before clicking.
        safe.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' });
        await sleep(100);
        if (!state.running || upgradePending()) {
          pendingSelection = null;
          return state.running;
        }
        click(safe);
        if (!await wait(() => {
          const remaining = [...document.querySelectorAll('#tray button[data-pack]')]
            .find(el => el.dataset.pack === key);
          return !remaining || number(remaining) < beforeCount;
        }, '切换卡包')) {
          pendingSelection = null;
          return state.running;
        }
        skipCurrent = false;
        return true;
      }
      if (number($('#pileCount')) > 0 && !skipCurrent) {
        if (pendingSelection) {
          if (!await settleHome()) return true;
          if (!await wait(() => !$('#packWrap').getAnimations({ subtree: true }).some(animation =>
            animation.playState === 'running' &&
            animation.effect?.getTiming().iterations !== Infinity), '选包动画')) return true;
        }
        if (upgradePending()) return true;
        status('正在开包');
        click($('#pouch'));
        const opened = await wait(() => visible($('#resultView')) ||
          visible($('#dialog')), '开包动画');
        if (opened) pendingSelection = null;
        return true;
      }
      if (safe) {
        pendingSelection = null;
        skipCurrent = false;
        return true;
      }
      status(state.name
        ? '库存已处理完，等待市场刷新；点停止结束。'
        : '库存已处理完，名字包保留；等待市场刷新，点停止结束。');
      await sleep(1000);
      return state.running;
    }
    await wait(() => visible($('#homeView')) || visible($('#resultView')) ||
      visible($('#marketView')) || visible($('#dialog')),
      '页面切换');
    return true;
  }

  const stop = () => {
    state.running = false;
    status('已停止');
    return runFinished;
  };
  async function start() {
    if (state.busy) return;
    if (window.cardsCatalog?.busy) {
      status('图鉴正在读取，请稍后开始开包。');
      return;
    }
    baseline = total();
    Object.assign(state, {
      running: true, busy: true, opened: 0, claimed: 0, chests: 0,
      namesakeOpened: 0, name: panel.querySelector('[data-name]').value.trim(), upgrades: 0
    });
    pendingSelection = null;
    skipCurrent = false;
    lastMarketCheck = 0;
    runFinished = new Promise(resolve => { finishRun = resolve; });
    status('运行中');
    try {
      if (visible($('#resultView')) && !visible($('#againButton')) && ready($('#resultBack'))) {
        click($('#resultBack'));
      }
      if (visible($('#binderView')) || visible($('#trophyView'))) {
        click($('#homeButton'));
        await settleHome();
      }
      while (state.running && await step()) await sleep(200);
    } catch (error) {
      if (state.running) {
        status(error.message);
        console.error('[自动开包]', error);
      }
    } finally {
      state.running = false;
      state.busy = false;
      status(panel.querySelector('[data-status]').textContent);
      finishRun();
    }
  }
  panel.querySelector('[data-start]').addEventListener('click', start);
  panel.querySelector('[data-stop]').addEventListener('click', stop);
  document.addEventListener('click', event => {
    if (event.target.closest('#binderButton, #trophyButton, #binderList [data-person]')) {
      panel.open = false;
      if (state.running) stop();
    }
  }, true);
  window.cardsAuto = {
    start, stop, state, show: () => { panel.hidden = false; panel.open = true; }, version: 'extension-v1'
  };
  baseline = total();
  status('准备就绪，点击开始');
})();
