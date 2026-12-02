(() => {
  'use strict';

  const binder = document.querySelector('#binderView');
  const list = document.querySelector('#binderList');
  const nativePager = document.querySelector('#binderPager');
  if (!binder || !list || !nativePager || document.querySelector('#cards-catalog-tools')) return;

  const attributes = ['体质', '智力', '幸福', '名气', '相貌', '运气'];
  const tiers = ['N', 'R', 'SR', 'SSR', 'UR'];
  const pageSize = 20;
  const tools = document.createElement('section');
  tools.id = 'cards-catalog-tools';
  tools.setAttribute('aria-label', '图鉴搜索与排序');
  tools.setAttribute('aria-busy', 'false');
  tools.innerHTML = `
    <div class="cards-catalog-heading"><strong>图鉴助手</strong>
      <button type="button" data-build>读取全部卡片</button></div>
    <label class="cards-catalog-search">按名字搜索
      <input type="search" data-search placeholder="输入完整名字或部分名字" autocomplete="off" disabled>
    </label>
    <div class="cards-catalog-sort">
      <label>排序依据<select data-sort disabled>
        <option value="recent">收录顺序</option><option value="score">卡片总分</option>
        <option value="tier">稀有度</option><option value="age">抽到时年龄</option>
        ${attributes.map((name, i) => `<option value="attribute-${i}">${name}</option>`).join('')}
      </select></label>
      <label>顺序<select data-direction disabled>
        <option value="desc">从高到低 / 最新优先</option><option value="asc">从低到高 / 最早优先</option>
      </select></label>
    </div>
    <p data-status role="status" aria-live="polite">先读取全部卡片，即可跨页搜索和排序。首次读取需要一些时间。</p>`;
  list.before(tools);

  const pager = document.createElement('nav');
  pager.className = 'cards-catalog-pager';
  pager.setAttribute('aria-label', '搜索结果翻页');
  pager.hidden = true;
  pager.innerHTML = '<button type="button" data-page-step="-1">上一页</button>' +
    '<span data-page-label></span><button type="button" data-page-step="1">下一页</button>';
  nativePager.after(pager);

  const search = tools.querySelector('[data-search]');
  const sort = tools.querySelector('[data-sort]');
  const direction = tools.querySelector('[data-direction]');
  const build = tools.querySelector('[data-build]');
  const status = tools.querySelector('[data-status]');
  let records = [];
  let active = false;
  let building = false;
  let cancelled = false;
  let page = 0;
  let sourceCount = '';
  let lastOpenedKey = null;
  let renderTimer = null;
  window.cardsCatalog = { get busy() { return building; } };

  const numeric = text => {
    if (!text?.trim()) return null;
    const value = Number(text.replace(/,/g, '').trim());
    return Number.isFinite(value) ? value : null;
  };
  const normalize = text => text.normalize('NFKC').trim().toLocaleLowerCase();
  const nativeCount = () => document.querySelector('#binderCount')?.textContent.match(/[\d,]+/)?.[0] || '';
  const selectedTier = () => document.querySelector('#tierFilter [aria-pressed="true"]')?.dataset.tier;
  const favoritesOnly = () => document.querySelector('#favoritesTab')?.getAttribute('aria-pressed') === 'true';
  const observe = () => observer.observe(binder, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'aria-pressed']
  });
  const setControls = enabled => {
    for (const control of [search, sort, direction]) control.disabled = !enabled;
  };

  function valueOf(record) {
    if (sort.value.startsWith('attribute-')) return record.attributes[Number(sort.value.slice(10))];
    return record[sort.value];
  }

  function render() {
    renderTimer = null;
    if (!active || building || binder.hidden) return;
    observer.disconnect();
    try {
      const query = normalize(search.value);
      const tier = selectedTier();
      const favorites = favoritesOnly();
      const matches = records.filter(record => (!query || normalize(record.name).includes(query)) &&
        (tier === undefined || record.tier === Number(tier)) && (!favorites || record.favorite));
      matches.sort((a, b) => {
        const av = valueOf(a), bv = valueOf(b);
        if (av === null && bv !== null) return 1;
        if (bv === null && av !== null) return -1;
        return (av === null ? 0 : (av - bv) * (direction.value === 'asc' ? 1 : -1)) || b.recent - a.recent;
      });
      const pages = Math.max(1, Math.ceil(matches.length / pageSize));
      page = Math.min(page, pages - 1);
      const shown = matches.slice(page * pageSize, (page + 1) * pageSize);
      for (const record of shown) {
        let value = record.node.querySelector('.cards-catalog-value');
        if (!value) {
          value = document.createElement('small');
          value.className = 'cards-catalog-value';
          record.node.querySelector('.binder-meta').append(value);
        }
        const label = sort.selectedOptions[0].textContent;
        const score = valueOf(record);
        value.hidden = sort.value === 'recent' || sort.value === 'tier';
        value.textContent = `${label} · ${score === null ? '暂无数据' : sort.value === 'age' ? `${Math.floor(score / 12)} 岁 ${score % 12} 个月` : score}`;
      }
      if (shown.length) list.replaceChildren(...shown.map(record => record.node));
      else {
        const empty = document.createElement('p');
        empty.className = 'empty';
        empty.textContent = query ? '没有匹配这个名字的卡片。' : '当前筛选下没有卡片。';
        list.replaceChildren(empty);
      }
      binder.classList.add('cards-catalog-active');
      pager.hidden = pages <= 1;
      pager.querySelector('[data-page-label]').textContent = `${page + 1} / ${pages}`;
      pager.querySelector('[data-page-step="-1"]').disabled = page === 0;
      pager.querySelector('[data-page-step="1"]').disabled = page === pages - 1;
      const stale = nativeCount() !== sourceCount ? ' · 图鉴有变化，请重新读取' : '';
      status.textContent = `已读取 ${records.length} 张 · 匹配 ${matches.length} 张${stale}`;
    } finally {
      observe();
    }
  }

  const scheduleRender = () => {
    if (!renderTimer) renderTimer = setTimeout(render, 0);
  };
  const observer = new MutationObserver(() => {
    if (!building) scheduleRender();
  });
  observe();

  function readEntry(article, order) {
    const entry = article.querySelector('[data-person]');
    const name = article.querySelector('.binder-meta strong')?.textContent.trim();
    if (!entry || !name) throw new Error('卡片格式已变化，请刷新页面后重试。');
    const node = article.cloneNode(true);
    const canvas = article.querySelector('canvas');
    if (canvas) {
      // Keep a small portrait, rather than retaining a full canvas for every collected card.
      const preview = document.createElement('canvas');
      preview.width = 168;
      preview.height = 88;
      preview.getContext('2d').drawImage(canvas, 0, 0, 168, 88);
      const image = document.createElement('img');
      image.src = preview.toDataURL('image/webp', 0.65);
      image.alt = '';
      node.querySelector('canvas').replaceWith(image);
    }
    return {
      key: entry.dataset.person, name, node, recent: -order,
      score: numeric(article.querySelector('.card-grade strong')?.textContent),
      tier: tiers.findIndex(tier => article.classList.contains(tier)),
      age: numeric(entry.dataset.person.split(':')[1]),
      favorite: article.querySelector('[data-favorite]')?.getAttribute('aria-pressed') === 'true',
      attributes: Array(6).fill(null)
    };
  }

  function readAttributes(record) {
    const entry = [...list.querySelectorAll('[data-person]')].find(el => el.dataset.person === record.key);
    if (!entry) throw new Error('卡片列表已变化，请重新读取。');
    entry.click();
    try {
      if (document.querySelector('#resultView')?.hidden !== false) throw new Error('无法读取人物详情。');
      for (let i = 0; i < 6; i++) {
        record.attributes[i] = numeric(document.querySelector(
          `#personCard [data-attribute="${i}"] .radar-readout b`)?.textContent);
      }
    } finally {
      document.querySelector('#resultBack')?.click();
    }
    if (binder.hidden) throw new Error('无法返回图鉴。');
  }

  async function buildIndex() {
    if (building) {
      cancelled = true;
      return;
    }
    if (binder.hidden) return;
    const wasActive = active;
    const savedTier = selectedTier();
    const savedFavorites = favoritesOnly();
    const viewport = document.querySelector('#frame>main');
    const scroll = viewport?.scrollTop || 0;
    building = true;
    cancelled = false;
    active = false;
    observer.disconnect();
    binder.classList.remove('cards-catalog-active');
    binder.classList.add('cards-catalog-building');
    tools.setAttribute('aria-busy', 'true');
    build.textContent = '取消读取';
    setControls(false);
    pager.hidden = true;
    const collected = [];
    let success = false;
    let message = '';
    try {
      const openerPanel = document.querySelector('#cards-auto-panel');
      if (openerPanel) openerPanel.open = false;
      if (window.cardsAuto?.state.running || window.cardsAuto?.state.busy) {
        status.textContent = '正在停止自动开包，随后读取图鉴…';
        await window.cardsAuto.stop();
      }
      if (cancelled) throw new Error('已取消读取。');
      if (binder.hidden) throw new Error('已离开图鉴，读取已停止。');
      document.querySelector('#allTab').click();
      if (savedTier !== undefined) document.querySelector(`#tierFilter [data-tier="${savedTier}"]`).click();
      const seen = new Set();
      while (true) {
        if (cancelled) throw new Error('已取消读取。');
        if (binder.hidden) throw new Error('已离开图鉴，读取已停止。');
        const entries = [...list.querySelectorAll('article.binder-card')]
          .map((article, i) => readEntry(article, collected.length + i));
        for (const record of entries) {
          if (seen.has(record.key)) throw new Error('图鉴翻页未完成，请重新读取。');
          readAttributes(record);
          seen.add(record.key);
          collected.push(record);
        }
        status.textContent = `正在读取 · ${collected.length} 张，含六项属性…`;
        // Yield only after returning to the binder, so opening card details never paints over it.
        await new Promise(resolve => setTimeout(resolve, 0));
        if (cancelled) throw new Error('已取消读取。');
        if (binder.hidden) throw new Error('已离开图鉴，读取已停止。');
        const next = nativePager.querySelector('[data-page="1"]');
        if (!next || next.disabled) break;
        next.click();
      }
      records = collected;
      sourceCount = nativeCount();
      page = 0;
      success = true;
    } catch (error) {
      message = error.message;
    } finally {
      document.querySelector('#allTab').click();
      if (savedTier !== undefined) document.querySelector(`#tierFilter [data-tier="${savedTier}"]`).click();
      if (savedFavorites) document.querySelector('#favoritesTab').click();
      if (viewport) viewport.scrollTop = scroll;
      binder.classList.remove('cards-catalog-building');
      building = false;
      active = success || wasActive;
      tools.setAttribute('aria-busy', 'false');
      build.textContent = active ? '重新读取卡片' : '读取全部卡片';
      setControls(active);
      observe();
      render();
      if (!success) status.textContent = message;
    }
  }

  function syncFavorite(key, button) {
    const record = records.find(record => record.key === key);
    if (!record || !button) return;
    record.favorite = button.getAttribute('aria-pressed') === 'true';
    const cached = record.node.querySelector('[data-favorite]');
    for (const attribute of ['aria-pressed', 'aria-label', 'title']) {
      cached.setAttribute(attribute, button.getAttribute(attribute) || '');
    }
  }
  document.addEventListener('click', event => {
    if (building) return;
    const entry = event.target.closest('#binderList [data-person]');
    if (entry) lastOpenedKey = entry.dataset.person;
    if (event.target.closest('#favoriteButton')) syncFavorite(lastOpenedKey, document.querySelector('#favoriteButton'));
    if (event.target.closest('#allTab, #favoritesTab, #tierFilter')) page = 0;
    scheduleRender();
  });
  document.addEventListener('click', event => {
    if (building) {
      if (event.isTrusted && event.target.closest('#binderView') &&
          !event.target.closest('#cards-catalog-tools [data-build]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      return;
    }
    const button = event.target.closest('#binderList [data-favorite]');
    if (!button) return;
    const key = button.dataset.favorite;
    const favorite = button.getAttribute('aria-pressed') !== 'true';
    // The native favorites view removes the clicked node before this event bubbles.
    queueMicrotask(() => {
      const record = records.find(record => record.key === key);
      if (!record) return;
      record.favorite = favorite;
      const cached = record.node.querySelector('[data-favorite]');
      cached.setAttribute('aria-pressed', String(favorite));
      cached.setAttribute('aria-label', favorite ? '取消收藏' : '收藏档案');
      cached.setAttribute('title', cached.getAttribute('aria-label'));
      scheduleRender();
    });
  }, true);
  build.addEventListener('click', buildIndex);
  for (const control of [search, sort, direction]) {
    control.addEventListener(control === search ? 'input' : 'change', () => {
      page = 0;
      render();
    });
  }
  pager.addEventListener('click', event => {
    const button = event.target.closest('[data-page-step]');
    if (!button || button.disabled) return;
    page += Number(button.dataset.pageStep);
    render();
    tools.scrollIntoView({ block: 'nearest' });
  });
})();
