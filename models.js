(() => {
  'use strict';
  const key = 'cp:models:v1';
  const idOK = id => typeof id === 'string' && /^[A-Za-z0-9_-]{6,160}$/.test(id);
  const slugOK = slug => typeof slug === 'string' && /^[A-Za-z0-9_.:/-]{1,140}$/.test(slug);
  let rows = new Map();
  try { rows = new Map(JSON.parse(sessionStorage.getItem(key) || '[]')); } catch {}
  let save;
  function record(id, role, slug, source) {
    if (!idOK(id) || !slugOK(slug)) return;
    const previous = rows.get(id);
    if (previous?.role === role && (previous.source === 'resolved_model_slug' &&
        source !== previous.source || previous.slug === slug && previous.source === source)) return;
    rows.delete(id);
    rows.set(id, {role, slug, source});
    while (rows.size > 3000) rows.delete(rows.keys().next().value);
    clearTimeout(save);
    save = setTimeout(flush, 150);
    document.dispatchEvent(new CustomEvent('cp:model', {detail: [id, rows.get(id)]}));
  }
  function flush() {
    try { sessionStorage.setItem(key, JSON.stringify([...rows])); } catch {}
  }
  window.addEventListener('pagehide', flush);
  document.addEventListener('cp:read', event => {
    if (typeof event.detail === 'function') event.detail(new Map(rows));
  });

  function request(data) {
    if (!Array.isArray(data?.messages)) return;
    for (const message of data.messages) {
      if (message?.author?.role !== 'user') continue;
      record(message.id, 'user', data.model ?? message.metadata?.model_slug, 'request.model');
    }
  }
  function responseMessage(m) {
    if (m?.author?.role !== 'assistant') return;
    const meta = m.metadata || {};
    if (slugOK(meta.resolved_model_slug)) {
      record(m.id, 'assistant', meta.resolved_model_slug, 'resolved_model_slug');
    } else {
      record(m.id, 'assistant', meta.model_slug, 'model_slug');
    }
  }
  function history(data) {
    if (Array.isArray(data?.messages)) data.messages.forEach(responseMessage);
    if (data?.mapping) Object.values(data.mapping).forEach(n => responseMessage(n?.message));
    responseMessage(data?.message);
  }

  // Process each SSE event independently, without retaining partial answer text.
  async function stream(response) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let pending = '', assistant = null;
    function delta(d) {
      if (!d || typeof d !== 'object') return;
      if (Array.isArray(d)) { d.forEach(delta); return; }
      const m = d.message || d.v?.message || (d.v?.author && d.v);
      if (m?.author) {
        assistant = m.author.role === 'assistant' ? m.id : null;
        responseMessage(m);
      }
      if (Array.isArray(d.v)) d.v.forEach(delta);
      if (!assistant || typeof d.p !== 'string') return;
      const field = d.p.match(/^\/(?:message\/)?metadata\/(resolved_model_slug|model_slug)$/);
      if (field) record(assistant, 'assistant', d.v, field[1]);
      if (/^\/(?:message\/)?metadata$/.test(d.p)) {
        responseMessage({id: assistant, author:{role:'assistant'}, metadata:d.v});
      }
    }
    try {
      for (;;) {
        const {done, value} = await reader.read();
        pending += decoder.decode(value, {stream: !done});
        const lines = pending.split(/\r?\n/);
        pending = done ? '' : lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') return;
          try { delta(JSON.parse(data)); } catch {}
        }
        if (done) return;
        if (pending.length > 2097152) pending = '';
      }
    } finally { reader.cancel().catch(() => {}); }
  }

  const nativeFetch = window.fetch;
  window.fetch = function(input, init) {
    let outgoing = false, incoming = false, payload;
    try {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.origin === location.origin) {
        const method = (init?.method || input?.method || 'GET').toUpperCase();
        outgoing = method === 'POST' && /^\/backend-api\/(?:f\/)?conversation\/?$/.test(url.pathname);
        incoming = method === 'GET' && /^\/backend-api\/(?:f\/)?conversations?\/[\w-]+(?:\/messages)?\/?$/.test(url.pathname);
        if (outgoing) {
          const data = init?.body;
          if (typeof data === 'string') payload = Promise.resolve(data);
          else if (data instanceof Blob) payload = data.text();
          else if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) payload = Promise.resolve(new TextDecoder().decode(data));
          else if (input instanceof Request && data == null) payload = input.clone().text();
          payload?.then(text => request(JSON.parse(text))).catch(() => {});
        }
      }
    } catch {}
    const result = Reflect.apply(nativeFetch, this, arguments);
    if (outgoing || incoming) {
      result.then(async res => {
        if (!res.ok || !res.body) return;
        const type = res.headers.get('content-type') || '';
        if (outgoing && type.includes('text/event-stream')) await stream(res.clone());
        else if (type.includes('json')) history(await res.clone().json());
      }).catch(() => {});
    }
    return result;
  };
})();
