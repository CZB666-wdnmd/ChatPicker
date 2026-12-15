(() => {
  'use strict';
  const key = 'cp:classic:v1';
  const active = sessionStorage.getItem(key) === '1';
  let rows = new Map();
  document.dispatchEvent(new CustomEvent('cp:read', {detail: data => {rows = data;}}));
  const selectors = '[data-chatgpt-search-message-ids], [data-message-id][data-message-author-role]';
  const button = document.createElement('button');
  button.id = 'cp-classic-toggle';
  button.type = 'button';
  button.setAttribute('aria-pressed', String(active));
  button.textContent = active ? '旧版已开启 · 退出' : '回到旧版选择器';
  button.title = active ? '退出当前标签页的旧版模式并重新加载' : '仅在当前标签页启用旧版模式并重新加载';
  function home() {return location.pathname === '/' && !location.hash &&
      [...new URLSearchParams(location.search).keys()].every(k => k === 'model');}
  function busy() {
    const inputs = document.querySelectorAll('#prompt-textarea,main [contenteditable=true],main textarea');
    return !!([...inputs].some(input => (input.value || input.textContent || '').trim()) ||
      document.querySelector('main [data-testid="stop-button"], main button[aria-label="停止"], main button[aria-label="Stop streaming"], main [data-testid*="attachment"]'));
  }
  button.addEventListener('click', event => {
    if (!event.isTrusted) return;
    if (busy()) {
      window.alert('请先保存草稿、移除待发附件或等待回答结束，再切换选择器。');
      return;
    }
    if (active) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key,'1');
    if (home()) location.replace(active ? '/' : '/?model=gpt-6-thinking');
    else location.reload();
  });

  function toolbar() {
    const h = document.querySelector('main > header, header#page-header');
    const slot = h?.querySelector('.ms-auto.flex.items-center') || document.body;
    if (!slot) return;
    if (active && document.readyState !== 'loading') {
      const boot = document.getElementById('client-bootstrap')?.textContent || '';
      const applied = /merged_picker_existing_chats\\?"\s*:\s*false/.test(boot);
      const text = applied ? '旧版已开启 · 退出' : '旧版待确认 · 退出';
      if (button.textContent !== text) button.textContent = text;
    }
    button.classList.toggle('cp-floating', slot === document.body);
    if (button.parentElement !== slot) slot.prepend(button);
  }
  function roleOf(el) {
    const unit = el.getAttribute('data-chatgpt-search-unit-key') || '';
    const role = el.getAttribute('data-message-author-role') || unit.split(':').pop();
    if (role === 'user' || role === 'assistant') return role;
    if (el.hasAttribute('data-chatgpt-assistant-response')) return 'assistant';
    if (el.closest('[data-transcript-key^="user-message-"]')) return 'user';
    return '';
  }
  function annotate(el) {
    if (el.parentElement?.closest(selectors)) return;
    const role = roleOf(el);
    if (!role) return;
    const ids = (el.getAttribute('data-chatgpt-search-message-ids') || el.getAttribute('data-message-id') || '').trim().split(/\s+/);
    const row = ids.reverse().map(id => rows.get(id)).find(item => item?.role === role);
    let label = el.querySelector(':scope > .cp-model-label');
    if (!label) {
      label = document.createElement('div');
      label.className = 'cp-model-label';
      label.setAttribute('translate','no');
      el.append(label);
    }
    const isUser = role === 'user';
    const name = isUser ? '请求模型' : row?.source === 'model_slug' ? '回复模型（记录值）' : '回复模型';
    const text = name + ' · ' + (row?.slug || (isUser ? '未捕获' : '暂无元数据'));
    if (label.textContent !== text) label.textContent = text;
    const source = row ? '来源 · ' + row.source : isUser ? '没有捕获到该消息的原始请求，不用回复倒推。' : '未收到可匹配的服务器模型记录。';
    if (label.title !== source) label.title = source;
    label.dataset.side = role;
    label.classList.toggle('cp-missing', !row);
  }
  let queued = false;
  function update() {
    queued = false;
    toolbar();
    document.querySelectorAll('main :is(' + selectors + ')').forEach(annotate);
  }
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  }
  document.addEventListener('cp:model', e => {
    if (!Array.isArray(e.detail)) return;
    const [id, row] = e.detail;
    if (typeof id !== 'string' || typeof row?.slug !== 'string') return;
    rows.set(id,row);
    if (rows.size > 3000) rows.delete(rows.keys().next().value);
    schedule();
  });
  const mo = new MutationObserver(records => {
    for (const r of records) {
      if (r.type === 'attributes' || !button.isConnected ||
          [...r.addedNodes].some(el => el.nodeType === 1 &&
            (el.matches('header,main,' + selectors) || el.querySelector('header,' + selectors))) ||
          [...r.removedNodes].some(el => el.classList?.contains('cp-model-label'))) {
        schedule(); break;
      }
    }
  });
  mo.observe(document, {childList:true, subtree:true, attributes:true,
    attributeFilter:['data-message-id','data-chatgpt-search-message-ids','data-chatgpt-search-unit-key','data-message-author-role']});
  window.addEventListener('pageshow', schedule);
  document.addEventListener('DOMContentLoaded', schedule, {once:true});
  schedule();
})();
