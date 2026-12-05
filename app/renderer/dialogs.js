'use strict';
// Dialog framework: HTML panels inside the window (modal dialogs and floating dockers), plus small
// prompt / confirm / message boxes and form-field helpers. Tool dialogs register in MS.dialogs.
(function () {
  const MS = window.MS;
  const root = document.getElementById('modal-root');
  const dockRoot = document.getElementById('dockers');

  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'style') e.setAttribute('style', v);
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else if (k === 'checked' || k === 'value' || k === 'selected' || k === 'disabled') e[k] = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) { if (c == null || c === false) continue; e.append(c instanceof Node ? c : document.createTextNode(String(c))); }
    return e;
  }

  // A dialog: { title, body (Node | Node[]), buttons:[{label, primary, title, onClick(dlg) -> false keeps it open}], docker, onClose, width }
  function modal(opts) {
    const msg = el('div', { class: 'msgline hidden' });
    const dlg = { closed: false };
    const close = () => {
      if (dlg.closed) return;
      dlg.closed = true;
      (opts.docker ? box : back).remove();
      MS.ui.open.delete(dlg);
      if (opts.onClose) { try { opts.onClose(dlg); } catch (e) { MS.reportError(e); } }
    };
    const btns = (opts.buttons || []).map((b) => el('button', {
      class: b.primary ? 'primary' : '', title: b.title || null,
      onclick: async () => {
        try {
          const r = b.onClick ? await b.onClick(dlg) : undefined;
          if (r !== false && b.close !== false) close();
        } catch (e) { dlg.msg(e.message || String(e), true); }
      },
    }, b.label));
    const titleBar = el('div', { class: 'title' }, el('span', {}, opts.title), el('span', { class: 'x', title: 'Close', onclick: () => close() }, 'x'));
    const box = el('div', { class: 'dialog' + (opts.docker ? ' docker' : ''), style: opts.width ? `width:${opts.width}px` : null },
      titleBar, el('div', { class: 'body' }, opts.body, msg), btns.length ? el('div', { class: 'buttons' }, btns) : null);
    const back = opts.docker ? null : el('div', { class: 'modal-back' }, box);
    dlg.root = box;
    dlg.close = close;
    dlg.msg = (text, isErr) => { msg.textContent = text || ''; msg.classList.toggle('hidden', !text); msg.classList.toggle('err', !!isErr); };
    dlg.name = opts.name || opts.title;
    if (opts.docker) dockRoot.append(box); else root.append(back);
    // drag the title bar to move it
    titleBar.addEventListener('mousedown', (e) => {
      if (e.target.classList.contains('x')) return;
      const r = box.getBoundingClientRect();
      const ox = e.clientX - r.left, oy = e.clientY - r.top;
      box.style.position = 'fixed'; box.style.margin = '0'; box.style.left = r.left + 'px'; box.style.top = r.top + 'px'; box.style.right = 'auto';
      const mv = (ev) => { box.style.left = ev.clientX - ox + 'px'; box.style.top = ev.clientY - oy + 'px'; };
      const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
      e.stopPropagation();
    });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && opts.enter) { e.preventDefault(); opts.enter(dlg); }
    });
    MS.ui.open.add(dlg);
    return dlg;
  }

  function prompt(title, label, def = '') {
    return new Promise((resolve) => {
      let done = false;
      const inp = el('input', { type: 'text', value: def, style: 'width:100%' });
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      const dlg = modal({
        title, name: 'prompt', body: [el('div', { style: 'margin-bottom:6px' }, label), inp],
        buttons: [{ label: 'Cancel', onClick: () => finish(null) }, { label: 'OK', primary: true, onClick: () => finish(inp.value) }],
        enter: (d) => { finish(inp.value); d.close(); },
        onClose: () => finish(null),
      });
      setTimeout(() => { inp.focus(); inp.select(); }, 0);
      void dlg;
    });
  }
  function confirm(title, text, yes = 'Yes', no = 'No') {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      modal({ title, name: 'confirm', body: el('div', { style: 'white-space:pre-wrap' }, text), buttons: [{ label: no, onClick: () => finish(false) }, { label: yes, primary: true, onClick: () => finish(true) }], onClose: () => finish(false) });
    });
  }
  function message(title, text, pre) {
    return modal({ title, name: 'message', body: pre ? el('pre', {}, text) : el('div', { style: 'white-space:pre-wrap;max-width:560px' }, text), buttons: [{ label: 'OK', primary: true }] });
  }

  // ---------- form helpers ----------
  // number field that accepts fractions; get() -> number (NaN when blank/bad)
  function num(value, attrs = {}) {
    const inp = el('input', { type: 'text', class: 'num', value: value == null ? '' : MS.fmt(value, 4), ...attrs });
    inp.get = () => MS.parseIn(inp.value);
    inp.set = (v) => { inp.value = v == null ? '' : MS.fmt(v, 4); };
    return inp;
  }
  function check(checked, attrs = {}) { const c = el('input', { type: 'checkbox', checked: !!checked, ...attrs }); c.get = () => c.checked; return c; }
  function select(options, value, attrs = {}) {
    const s = el('select', attrs, options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return el('option', { value: v, selected: String(v) === String(value) }, t); }));
    s.get = () => s.value;
    return s;
  }
  function labeled(text, input, title) { return el('label', { title: title || null }, text, ' ', input); }
  function grid(rows) {
    // rows: [[label, input, label, input], ...]
    const g = el('div', { class: 'grid2' });
    for (const r of rows) for (let i = 0; i < 4; i++) {
      const c = r[i];
      if (c == null) g.append(el('span'));
      else if (typeof c === 'string') g.append(el('label', {}, c));
      else g.append(c);
    }
    return g;
  }

  MS.ui = { el, modal, prompt, confirm, message, num, check, select, labeled, grid, open: new Set(),
    closeAll() { for (const d of [...MS.ui.open]) d.close(); } };

  // registry of the tool dialogs: name -> open() returning the dialog
  const registry = {};
  MS.dialogs = {
    register(name, fn) { registry[name] = fn; },
    names() { return Object.keys(registry); },
    open(name, ...args) {
      const fn = registry[name];
      if (!fn) throw new Error(`No dialog "${name}"`);
      // one of each at a time
      for (const d of [...MS.ui.open]) if (d.name === name) d.close();
      return fn(...args);
    },
  };
})();
