'use strict';
// The drawing area: renders the active page as SVG (inches, y up; the screen flips y), and handles
// pan / zoom, select / marquee / move / corner-scale, node editing, draw tools and click tools.
(function () {
  const MS = window.MS;
  const { core } = MS;
  const G = core.geom;
  const C = core.commands;
  const NS = 'http://www.w3.org/2000/svg';

  const svg = document.getElementById('canvas');
  const world = document.getElementById('world');
  const overlay = document.getElementById('overlay');
  const gridG = document.getElementById('grid');
  const marquee = document.getElementById('marquee');

  // screen = (x * z + tx, -y * z + ty)
  const V = { z: 12, tx: 400, ty: 500 };
  const STYLE_FINISH = { vcut: 'Black', frost: 'Frost', 'frost-outline': 'Frost', polish: 'Polish', 'polish-outline': 'Polish', engaged: 'Black' };

  const CV = {
    V,
    tool: 'select',
    preview: null, // dashed overlay paths (Stone Builder live preview): [path]
    marks: [], // red dots (Open Ends): [[x,y]]
    distribute: null, // first click of Space Evenly
    spaceDown: false,
    renderedPaths: 0,

    toWorld(sx, sy) { return [(sx - V.tx) / V.z, -(sy - V.ty) / V.z]; },
    toScreen(x, y) { return [x * V.z + V.tx, -y * V.z + V.ty]; },
    eventPoint(e) { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; },
    size() { const r = svg.getBoundingClientRect(); return { w: r.width || 1000, h: r.height || 700 }; },

    setTool(t) {
      CV.tool = t;
      CV.distribute = null;
      svg.classList.toggle('draw', ['rect', 'ellipse', 'line', 'text', 'knockout', 'distribute', 'mirrorFrom'].includes(t));
      const names = { select: 'Pick', node: 'Node edit', rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', text: 'Text', knockout: 'Show Polish (click frost pieces, Esc to stop)', mirrorFrom: 'Mirror Copy (click the object to mirror from)', distribute: 'Space Evenly (click two points)' };
      document.getElementById('status-tool').textContent = 'Tool: ' + (names[t] || t);
      MS.emit('tool', t);
      CV.drawOverlay();
    },

    // ---------- zoom / pan ----------
    zoomAt(factor, sx, sy) {
      const { w, h } = CV.size();
      if (sx == null) { sx = w / 2; sy = h / 2; }
      const [wx, wy] = CV.toWorld(sx, sy);
      V.z = Math.max(0.5, Math.min(2000, V.z * factor));
      V.tx = sx - wx * V.z; V.ty = sy + wy * V.z;
      CV.render();
    },
    fit(box) {
      const d = MS.doc;
      const b = box || (d && d.objects.length ? d.bbox(d.objects.map((o) => o.id)) : null) || { x0: -24, y0: -6, x1: 24, y1: 24, w: 48, h: 30 };
      const { w, h } = CV.size();
      const bw = Math.max(b.x1 - b.x0, 1), bh = Math.max(b.y1 - b.y0, 1);
      V.z = Math.max(0.5, Math.min(2000, 0.88 * Math.min(w / bw, h / bh)));
      const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
      V.tx = w / 2 - cx * V.z; V.ty = h / 2 + cy * V.z;
      CV.render();
    },
    viewCenter() { const { w, h } = CV.size(); return CV.toWorld(w / 2, h / 2); },

    // ---------- render ----------
    render() {
      const d = MS.doc; if (!d) return;
      world.setAttribute('transform', `matrix(${V.z} 0 0 ${V.z} ${V.tx} ${V.ty})`);
      drawGrid();
      const parts = [];
      for (const o of d.objects) {
        const lay = d.layer(o.layer);
        if (lay && lay.visible === false) continue;
        try { parts.push(objectSvg(d, o)); } catch (e) { console.error('draw', o.id, e); }
      }
      world.innerHTML = parts.join('');
      CV.renderedPaths = world.querySelectorAll('path').length;
      document.getElementById('status-zoom').textContent = `Zoom ${Math.round((V.z / 96) * 1000) / 10}% (${MS.fmt(V.z, 1)} px/in)`;
      CV.drawOverlay();
    },

    drawOverlay() {
      const d = MS.doc; if (!d) return;
      const out = [];
      // live preview (dashed), in world units
      if (CV.preview && CV.preview.length) {
        const dd = CV.preview.map((p) => G.toSvgD(p, true)).join(' ');
        out.push(`<g transform="matrix(${V.z} 0 0 ${V.z} ${V.tx} ${V.ty})"><path d="${dd}" fill="rgba(47,111,214,0.06)" fill-rule="evenodd" stroke="#1a4fb0" stroke-width="1.5" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/></g>`);
      }
      const b = MS.selBox();
      if (b && CV.tool !== 'node') {
        const [x0, y0] = CV.toScreen(b.x0, b.y1), [x1, y1] = CV.toScreen(b.x1, b.y0);
        out.push(`<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="none" stroke="#2f6fd6" stroke-dasharray="5 3"/>`);
        const corners = [['nw', x0, y0], ['ne', x1, y0], ['sw', x0, y1], ['se', x1, y1]];
        for (const [k, x, y] of corners) out.push(`<rect data-handle="${k}" x="${x - 5}" y="${y - 5}" width="10" height="10" fill="#fff" stroke="#000" style="cursor:${k === 'nw' || k === 'se' ? 'nwse' : 'nesw'}-resize"/>`);
      }
      if (CV.tool === 'node') {
        for (const id of MS.sel) {
          const o = d.get(id); if (!o || o.type !== 'shape') continue;
          const [ox0, oy0] = CV.toScreen(0, 0); void ox0; void oy0;
          for (const n of G.nodes(o.path)) {
            const [x, y] = CV.toScreen(n.x, n.y);
            out.push(`<rect data-node="${id}:${n.sub}:${n.seg}" x="${x - 4}" y="${y - 4}" width="8" height="8" fill="${n.t === 'M' ? '#ffcf3a' : '#fff'}" stroke="#1a4fb0" style="cursor:move"/>`);
          }
        }
      }
      for (const [mx, my] of CV.marks) { const [x, y] = CV.toScreen(mx, my); out.push(`<circle cx="${x}" cy="${y}" r="5" fill="#e00000" stroke="#fff"/>`); }
      if (CV.distribute) { const [x, y] = CV.toScreen(...CV.distribute); out.push(`<circle cx="${x}" cy="${y}" r="5" fill="none" stroke="#e07000" stroke-width="2"/>`); }
      overlay.innerHTML = out.join('');
    },
  };
  MS.canvas = CV;

  function strokeAttrs(st) {
    if (!st || !(st.width > 0)) return '';
    const col = MS.esc(st.color || '#000000');
    if (st.width * V.z < 1) return ` stroke="${col}" stroke-width="1" vector-effect="non-scaling-stroke"`;
    return ` stroke="${col}" stroke-width="${st.width}" stroke-linejoin="${st.join === 'round' ? 'round' : 'miter'}"`;
  }

  function objectSvg(d, o) {
    const op = o.opacity != null && o.opacity < 1 ? ` opacity="${o.opacity}"` : '';
    const id = ` data-id="${o.id}"`;
    if (o.type === 'image') {
      let href = o.href || '';
      if (href && !/^(data:|https?:|file:)/i.test(href)) { try { href = require('url').pathToFileURL(href).href; } catch (e) { /* keep */ } }
      return `<g${id}${op}><image href="${MS.esc(href)}" x="${o.x}" y="${-(o.y + o.h)}" width="${o.w}" height="${o.h}" preserveAspectRatio="none"/><rect x="${o.x}" y="${-(o.y + o.h)}" width="${o.w}" height="${o.h}" fill="none" stroke="#888" stroke-width="1" vector-effect="non-scaling-stroke"/></g>`;
    }
    if (o.type === 'text') {
      let s = `<g${id}${op}>`;
      if (o.outline > 0) {
        const band = core.text.outlineBand(o, o.outline);
        s += `<path d="${G.toSvgD(band, true)}" fill="#000000" fill-rule="evenodd"/>`;
      }
      const fill = d.fillOf({ ...o, finish: o.finish || STYLE_FINISH[o.style] || 'Black' }) || '#000000';
      s += `<path d="${G.toSvgD(d.geometry(o), true)}" fill="${fill}" fill-rule="${core.text.fillRule(o)}"/>`;
      return s + '</g>';
    }
    const p = o.path || [];
    if (!p.length) return '';
    const fill = d.fillOf(o);
    const st = o.stroke;
    // a lettering outline drawn as a stroke sits behind the fill
    const paint = st && st.behindFill ? ' paint-order="stroke"' : '';
    const strokeDefault = !fill && !(st && st.width > 0) ? ' stroke="#555" stroke-width="1" vector-effect="non-scaling-stroke" stroke-dasharray="2 2"'
      : fill && !(st && st.width > 0) && MS.settings && MS.settings.showEdges !== false ? ' stroke="rgba(20,30,45,0.55)" stroke-width="0.75" vector-effect="non-scaling-stroke"' : '';
    return `<path${id} d="${G.toSvgD(p, true)}" fill="${fill || 'none'}" fill-rule="evenodd"${strokeAttrs(st)}${strokeDefault}${paint}${op}/>`;
  }

  function drawGrid() {
    const { w, h } = CV.size();
    const step = V.z >= 6 ? 1 : V.z >= 1.5 ? 6 : 12;
    const [wx0, wy1] = CV.toWorld(0, 0), [wx1, wy0] = CV.toWorld(w, h);
    const lines = [];
    if ((wx1 - wx0) / step < 400 && (wy1 - wy0) / step < 400) {
      for (let x = Math.ceil(wx0 / step) * step; x <= wx1; x += step) {
        const sx = Math.round(x * V.z + V.tx) + 0.5;
        lines.push(`<line x1="${sx}" y1="0" x2="${sx}" y2="${h}" class="${x === 0 ? 'axis' : x % 12 === 0 ? 'major' : ''}"/>`);
      }
      for (let y = Math.ceil(wy0 / step) * step; y <= wy1; y += step) {
        const sy = Math.round(-y * V.z + V.ty) + 0.5;
        lines.push(`<line x1="0" y1="${sy}" x2="${w}" y2="${sy}" class="${y === 0 ? 'axis' : y % 12 === 0 ? 'major' : ''}"/>`);
      }
    }
    // Inch scales share the exact world-to-screen transform used by the drawing.
    lines.push('<g class="scales"><rect width="100%" height="21"/><rect width="32" height="100%"/>');
    const interval = [0.025,0.05,0.1,0.25,0.5,1,2,4,6,12,24,48,96,120].find(n => n * V.z >= 46) || 120;
    for (const horizontal of [true, false]) {
      const start = horizontal ? wx0 : wy0, end = horizontal ? wx1 : wy1;
      const tick = interval / 4;
      for (let i = Math.ceil(start / tick); i <= Math.floor(end / tick); ++i) {
        const p = horizontal ? V.tx + i * tick * V.z : V.ty - i * tick * V.z;
        if (p < (horizontal ? 33 : 23)) continue;
        const len = i % 4 ? 3 : 7;
        lines.push(horizontal ? `<path d="M${p} 21v-${len}"/>` : `<path d="M32 ${p}h-${len}"/>`);
        if (!(i % 4)) lines.push(`<text x="${horizontal ? p : 13}" y="${horizontal ? 12 : p + 3}">${Number((i*tick).toFixed(3))}</text>`);
      }
    }
    lines.push('</g>');
    gridG.innerHTML = lines.join('');
  }

  // ---------- mouse ----------
  let drag = null;

  function selectedEls() {
    const set = new Set(MS.sel.map(String));
    return [...world.querySelectorAll('[data-id]')].filter((el) => set.has(el.getAttribute('data-id')));
  }
  function setPreviewTransform(t) { for (const el of selectedEls()) { if (t) el.setAttribute('transform', t); else el.removeAttribute('transform'); } }

  svg.addEventListener('mousedown', (e) => {
    if (!MS.doc) return;
    const [sx, sy] = CV.eventPoint(e);
    const [x, y] = CV.toWorld(sx, sy);
    if (e.button === 1 || (e.button === 0 && CV.spaceDown)) {
      drag = { kind: 'pan', sx, sy, tx: V.tx, ty: V.ty };
      svg.classList.add('pan');
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;
    const tool = CV.tool;
    const tol = 5 / V.z;

    if (tool === 'mirrorFrom') {
      const skip = new Set(MS.mirrorSel || MS.sel);
      const hit = core.commands.hitTest(MS.doc, x, y, tol).find((id) => !skip.has(id)); // frontmost piece that isn't being mirrored
      MS.run('Mirror', () => {
        if (hit == null) throw new Error('Nothing there - click the object to mirror from (the die, a panel...).');
        const ids = core.tools.layout.mirror(MS.doc, MS.mirrorSel || MS.sel, { fromId: hit });
        MS.select(ids);
        MS.status(`Mirrored copy made across ${MS.doc.get(hit).name || 'the picked object'} (${ids.length} piece(s)).`);
      });
      MS.mirrorSel = null;
      CV.setTool('select');
      return;
    }
    if (tool === 'knockout') {
      MS.run('Show Polish', () => { core.tools.finishTools.knockOut(MS.doc, x, y); MS.status('Knocked out: the polish shows through there. Click another, or press Esc to stop.'); });
      return;
    }
    if (tool === 'distribute') {
      if (!CV.distribute) { CV.distribute = [x, y]; MS.status('Space Evenly: now click the second point.'); CV.drawOverlay(); return; }
      const p1 = CV.distribute; CV.distribute = null;
      MS.run('Space Evenly', () => {
        if (!MS.sel.length) throw new Error('Select what to distribute first.');
        const gap = core.tools.layout.quickDistribute(MS.doc, MS.sel, p1, [x, y]);
        MS.status(`Space Evenly: spaced with ${MS.fmt(gap)} in gaps.`);
      });
      CV.setTool('select');
      return;
    }
    if (tool === 'text') {
      const draftFont = core.fonts.isNativeName(MS.font);
      const nativeFont = draftFont ? core.fonts.getFont(MS.font) : null;
      MS.ui.prompt('Add lettering', draftFont ? 'MonuFont Studio draft: ' + nativeFont.coverage + ' (not for cutting).' : 'Type the lettering (it can be retyped later in Lettering):', draftFont ? (nativeFont.project.version===1 ? 'A' : (nativeFont.reference||Object.keys(nativeFont.project.glyphs)[0]||'')) : 'SMITH').then((txt) => {
        if (!txt) return;
        MS.run('Text', () => {
          const t = core.tools.lettering.addTrueText(MS.doc, { text: txt, font: MS.font, capHeight: MS.capHeight, x, y, layer: MS.doc.activeLayer });
          MS.select([t.id]);
          MS.status(`Lettering "${txt}" placed, ${MS.fmt(MS.capHeight)} in capitals.`);
        });
        CV.setTool('select');
      });
      return;
    }
    if (tool === 'rect' || tool === 'ellipse' || tool === 'line') {
      drag = { kind: 'draw', x0: x, y0: y, x1: x, y1: y, sx, sy };
      return;
    }
    if (tool === 'node') {
      const nd = e.target.getAttribute && e.target.getAttribute('data-node');
      if (nd) {
        const [id, sub, seg] = nd.split(':').map(Number);
        drag = { kind: 'node', id, sub, seg, x0: x, y0: y, el: e.target, sx, sy };
        return;
      }
      const hits = C.hitTest(MS.doc, x, y, tol).filter((id) => { const o = MS.doc.get(id); return o && o.type === 'shape'; });
      MS.sel = hits.length ? [hits[0]] : [];
      MS.emit('selection');
      if (hits.length) MS.status('Node edit: drag a square to move that node.');
      return;
    }
    // select tool
    const h = e.target.getAttribute && e.target.getAttribute('data-handle');
    if (h && MS.sel.length) {
      const b = MS.selBox();
      const ax = h.includes('w') ? b.x1 : b.x0, ay = h.includes('n') ? b.y0 : b.y1;
      const hx = h.includes('w') ? b.x0 : b.x1, hy = h.includes('n') ? b.y1 : b.y0;
      drag = { kind: 'scale', ax, ay, hx, hy, sx: 1, sy: 1 };
      return;
    }
    const hits = C.hitTest(MS.doc, x, y, tol);
    if (hits.length) {
      const id = hits[0];
      if (e.shiftKey) {
        if (MS.sel.includes(id)) { MS.deselect([id]); return; }
        MS.select([id], true);
      } else if (!MS.sel.includes(id)) MS.select([id]);
      drag = { kind: 'move', x0: x, y0: y, dx: 0, dy: 0, moved: false };
      return;
    }
    if (!e.shiftKey) MS.clearSelection();
    drag = { kind: 'marquee', x0: x, y0: y, sx, sy, add: e.shiftKey };
  });

  window.addEventListener('mousemove', (e) => {
    if (!MS.doc) return;
    const [sx, sy] = CV.eventPoint(e);
    const [x, y] = CV.toWorld(sx, sy);
    const pos = document.getElementById('status-pos');
    if (pos) pos.textContent = `X ${MS.fmt(x, 2)} in, Y ${MS.fmt(y, 2)} in`;
    if (!drag) return;
    if (drag.kind === 'pan') { V.tx = drag.tx + (sx - drag.sx); V.ty = drag.ty + (sy - drag.sy); CV.render(); return; }
    if (drag.kind === 'move') {
      drag.dx = x - drag.x0; drag.dy = y - drag.y0;
      if (Math.hypot(drag.dx, drag.dy) * V.z > 2) drag.moved = true;
      if (drag.moved) setPreviewTransform(`translate(${drag.dx} ${-drag.dy})`);
      return;
    }
    if (drag.kind === 'scale') {
      const lock = e.shiftKey || document.getElementById('pb-lock').checked;
      let fx = (x - drag.ax) / (drag.hx - drag.ax || 1e-9), fy = (y - drag.ay) / (drag.hy - drag.ay || 1e-9);
      if (lock) { const s = Math.max(Math.abs(fx), Math.abs(fy)); fx = s * Math.sign(fx || 1); fy = s * Math.sign(fy || 1); }
      if (!Number.isFinite(fx) || Math.abs(fx) < 0.001) fx = 0.001;
      if (!Number.isFinite(fy) || Math.abs(fy) < 0.001) fy = 0.001;
      drag.sx = fx; drag.sy = fy;
      setPreviewTransform(`translate(${drag.ax} ${-drag.ay}) scale(${fx} ${fy}) translate(${-drag.ax} ${drag.ay})`);
      return;
    }
    if (drag.kind === 'node') {
      drag.dx = x - drag.x0; drag.dy = y - drag.y0;
      drag.el.setAttribute('transform', `translate(${sx - drag.sx} ${sy - drag.sy})`);
      return;
    }
    if (drag.kind === 'marquee' || drag.kind === 'draw') {
      drag.x1 = x; drag.y1 = y;
      const x0 = Math.min(drag.sx, sx), y0 = Math.min(drag.sy, sy);
      marquee.setAttribute('x', x0); marquee.setAttribute('y', y0);
      marquee.setAttribute('width', Math.abs(sx - drag.sx)); marquee.setAttribute('height', Math.abs(sy - drag.sy));
      marquee.classList.remove('hidden');
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (!drag || !MS.doc) { drag = null; return; }
    const d = drag; drag = null;
    svg.classList.remove('pan');
    marquee.classList.add('hidden');
    if (d.kind === 'move') {
      if (d.moved && (d.dx || d.dy)) MS.run('Move', () => { C.move(MS.doc, MS.sel, d.dx, d.dy); MS.status(`Moved ${MS.fmt(d.dx)} in across, ${MS.fmt(d.dy)} in up.`); });
      else CV.render();
      return;
    }
    if (d.kind === 'scale') {
      if (Math.abs(d.sx - 1) > 1e-6 || Math.abs(d.sy - 1) > 1e-6) MS.run('Scale', () => { C.scale(MS.doc, MS.sel, d.sx, d.sy, d.ax, d.ay); const b = MS.selBox(); MS.status(`Scaled to ${MS.fmt(b.w)} x ${MS.fmt(b.h)} in.`); });
      else CV.render();
      return;
    }
    if (d.kind === 'node') {
      if (d.dx || d.dy) MS.run('Edit Node', () => C.moveNode(MS.doc, d.id, d.sub, d.seg, d.dx || 0, d.dy || 0));
      else CV.drawOverlay();
      return;
    }
    if (d.kind === 'marquee') {
      if (Math.abs(d.x1 - d.x0) * V.z < 3 && Math.abs((d.y1 || d.y0) - d.y0) * V.z < 3) return;
      const ids = C.inMarquee(MS.doc, d.x0, d.y0, d.x1, d.y1);
      MS.select(ids, d.add);
      MS.status(`${MS.sel.length} object(s) selected.`);
      return;
    }
    if (d.kind === 'draw') {
      const tool = CV.tool;
      if (Math.abs(d.x1 - d.x0) < 0.01 && Math.abs(d.y1 - d.y0) < 0.01) return;
      MS.run('Draw', () => {
        const o = C.addShape(MS.doc, tool, [d.x0, d.y0, d.x1, d.y1]);
        MS.select([o.id]);
        const b = MS.doc.bbox(o);
        MS.status(`${tool === 'line' ? 'Line' : tool === 'ellipse' ? 'Ellipse' : 'Rectangle'} drawn: ${MS.fmt(b.w)} x ${MS.fmt(b.h)} in.`);
      });
    }
  });

  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [sx, sy] = CV.eventPoint(e);
    if (e.ctrlKey || e.metaKey) CV.zoomAt(Math.exp(-e.deltaY * 0.01), sx, sy);
    else { V.tx -= e.deltaX; V.ty -= e.deltaY; CV.render(); }
  }, { passive: false });

  svg.addEventListener('dblclick', (e) => {
    // double-click lettering opens Lettering on it
    const [sx, sy] = CV.eventPoint(e);
    const [x, y] = CV.toWorld(sx, sy);
    const hits = C.hitTest(MS.doc, x, y, 5 / V.z);
    const o = hits.length ? MS.doc.get(hits[0]) : null;
    if (o && o.type === 'text' && MS.dialogs) MS.dialogs.open('monumentText');
  });

  window.addEventListener('resize', () => CV.render());
  MS.on('change', () => CV.render());
  MS.on('selection', () => CV.drawOverlay());
})();
