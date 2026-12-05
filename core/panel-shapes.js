'use strict';
// Panel outlines drawn around a lettering box (x0,y0)-(x1,y1). Same proportions as MonuShop's
// PN_ShapeAround / PN_FitPoly (which took the pentagon, pyramid and star from MonuDraw's panel art).
const G = require('./geom');

const PANEL_SHAPES = ['Rectangle', 'Oval', 'Circle', 'Hexagon', 'Octagon', 'Heart', 'Pentagon', 'Pyramid', 'Star'];
const OPEN_BOTTOM_SHAPES = ['Rectangle', 'Oval', 'Circle', 'Hexagon', 'Octagon'];

const POLY_POINTS = {
  Pentagon: [[0.5, 0.9], [1, 0.55], [0.8, 0], [0.2, 0], [0, 0.55]],
  Pyramid: [[0.5, 1], [1, 0], [0, 0]],
  Star: [[0.5, 0.95], [0.62, 0.6], [1, 0.6], [0.68, 0.37], [0.8, 0], [0.5, 0.23], [0.2, 0], [0.32, 0.37], [0, 0.6], [0.38, 0.6]],
};

function inPoly(px, py, x, y) {
  let inside = false;
  const n = px.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    if ((py[i] > y) !== (py[j] > y)) {
      if (x < ((px[j] - px[i]) * (y - py[i])) / (py[j] - py[i]) + px[i]) inside = !inside;
    }
  }
  return inside;
}

// Smallest copy of the outline (centred on the lettering) that holds the whole box. Port of PN_FitPoly.
function fitPoly(shp, x0, y0, x1, y1) {
  const pts = POLY_POINTS[shp];
  const px = pts.map((p) => p[0]), py = pts.map((p) => p[1]);
  const w = x1 - x0, h = y1 - y0, NS = 12;
  const boxFits = (bw, bh, v0) => {
    for (let s = 0; s <= NS; s++) {
      const t = s / NS;
      const u = 0.5 - bw / 2 + t * bw;
      if (!inPoly(px, py, u, v0)) return false;
      if (!inPoly(px, py, u, v0 + bh)) return false;
      const v = v0 + t * bh;
      if (!inPoly(px, py, 0.5 - bw / 2, v)) return false;
      if (!inPoly(px, py, 0.5 + bw / 2, v)) return false;
    }
    return true;
  };
  let lo = Math.max(w, h), hi = lo * 40, bestV = 0;
  for (let it = 1; it <= 28; it++) {
    const k = (lo + hi) / 2;
    const bw = w / k, bh = h / k;
    let okK = false;
    // steps of 0.01 from 0 to 1 - bh (accumulating float steps, as the original tool did)
    for (let v0 = 0; v0 <= 1 - bh + 1e-12; v0 += 0.01) {
      if (boxFits(bw, bh, v0)) { okK = true; bestV = v0; break; }
    }
    if (okK) hi = k; else lo = k;
  }
  const k = hi, bh = h / k, bw = w / k;
  let vA = -1, vB = -1;
  for (let v0 = 0; v0 <= 1 - bh + 1e-12; v0 += 0.005) {
    if (boxFits(bw, bh, v0)) { if (vA < 0) vA = v0; vB = v0; }
  }
  if (vA >= 0) bestV = (vA + vB) / 2;
  const ox = (x0 + x1) / 2 - 0.5 * k;
  const oy = y0 - bestV * k;
  return G.polygon(pts.map(([u, v]) => [ox + u * k, oy + v * k]));
}

function shapeAround(shp, x0, y0, x1, y1) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = x1 - x0, h = y1 - y0;
  switch (shp) {
    case 'Oval': return G.ellipse(cx, cy, (w / 2) * Math.SQRT2, (h / 2) * Math.SQRT2);
    case 'Circle': { const r = Math.sqrt(w * w + h * h) / 2; return G.ellipse(cx, cy, r, r); }
    case 'Hexagon': {
      // name-plate hexagon: flat top and bottom, pointed ends
      const e = h / 2;
      return G.polygon([[x0, y1], [x1, y1], [x1 + e, cy], [x1, y0], [x0, y0], [x0 - e, cy]]);
    }
    case 'Octagon': {
      const e = Math.min(w, h) * 0.3;
      return G.polygon([
        [x0 - e / 2 + e, y1 + e / 2], [x1 + e / 2 - e, y1 + e / 2], [x1 + e / 2, y1 + e / 2 - e], [x1 + e / 2, y0 - e / 2 + e],
        [x1 + e / 2 - e, y0 - e / 2], [x0 - e / 2 + e, y0 - e / 2], [x0 - e / 2, y0 - e / 2 + e], [x0 - e / 2, y1 + e / 2 - e],
      ]);
    }
    case 'Heart': {
      // our own heart (unit 0..1, point at the bottom); lettering sits in the middle band
      const ux = w / 0.62, uy = h / 0.36, ox = cx - 0.5 * ux, oy = cy - 0.58 * uy;
      const P = (u, v) => [ox + u * ux, oy + v * uy];
      const segs = [G.M(...P(0.5, 0.78))];
      const c = (a, b, d) => segs.push(G.C(...P(...a), ...P(...b), ...P(...d)));
      c([0.5, 0.98], [0.12, 1.06], [0.04, 0.86]);
      c([-0.04, 0.62], [0.22, 0.32], [0.5, 0]);
      c([0.78, 0.32], [1.04, 0.62], [0.96, 0.86]);
      c([0.88, 1.06], [0.5, 0.98], [0.5, 0.78]);
      return [G.sub(segs, true)];
    }
    case 'Pentagon': case 'Pyramid': case 'Star': return fitPoly(shp, x0, y0, x1, y1);
    default: return G.rect(x0, y0, x1, y1);
  }
}

// Rectangle with optional scalloped (inward quarter-circle) corners of radius r. Port of PN_RectCurve.
function rectCurve(x0, y0, x1, y1, r) {
  const K = G.K;
  r = Math.min(r || 0, (x1 - x0) / 2, (y1 - y0) / 2);
  if (r <= 0) return G.polygon([[x0, y0], [x0, y1], [x1, y1], [x1, y0]]);
  return [G.sub([
    G.M(x0, y0 + r), G.L(x0, y1 - r),
    G.C(x0 + K * r, y1 - r, x0 + r, y1 - K * r, x0 + r, y1),
    G.L(x1 - r, y1),
    G.C(x1 - r, y1 - K * r, x1 - K * r, y1 - r, x1, y1 - r),
    G.L(x1, y0 + r),
    G.C(x1 - K * r, y0 + r, x1 - r, y0 + K * r, x1 - r, y0),
    G.L(x0 + r, y0),
    G.C(x0 + r, y0 + K * r, x0 + K * r, y0 + r, x0, y0 + r),
  ], true)];
}

// One ring between offsets dIn and dOut outside the rectangle; scallop radius grows by (sqrt2 - 1) per inch
function rectRing(x0, y0, x1, y1, dIn, dOut, r) {
  const rin = r > 0 ? r + 0.41421356 * dIn : 0;
  const rout = r > 0 ? r + 0.41421356 * dOut : 0;
  const outer = rectCurve(x0 - dOut, y0 - dOut, x1 + dOut, y1 + dOut, rout);
  const inner = rectCurve(x0 - dIn, y0 - dIn, x1 + dIn, y1 + dIn, rin);
  // combined: outer + inner subpaths, filled even-odd as a ring
  return [...outer, ...inner];
}

module.exports = { PANEL_SHAPES, OPEN_BOTTOM_SHAPES, POLY_POINTS, fitPoly, shapeAround, rectCurve, rectRing };
