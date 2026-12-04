/* Couleurs de fond des cellules d'un fichier Numbers (.numbers), lues dans le navigateur.
   Zip (via XLSX.CFB) -> blocs IWA compressés Snappy -> protobuf -> styles de cellules. */
(function (root) {
  'use strict';

  function snappy(src) {
    let p = 0, len = 0, shift = 0, b;
    do { b = src[p++]; len |= (b & 0x7f) << shift; shift += 7; } while (b & 0x80);
    const out = new Uint8Array(len); let o = 0;
    while (p < src.length) {
      const tag = src[p++], t = tag & 3;
      if (t === 0) {
        let l = tag >>> 2;
        if (l >= 60) { const n = l - 59; l = 0; for (let i = 0; i < n; i++) l |= src[p++] << (8 * i); }
        l += 1; out.set(src.subarray(p, p + l), o); p += l; o += l;
      } else {
        let l, off;
        if (t === 1) { l = ((tag >>> 2) & 7) + 4; off = ((tag >>> 5) << 8) | src[p++]; }
        else if (t === 2) { l = (tag >>> 2) + 1; off = src[p] | (src[p + 1] << 8); p += 2; }
        else { l = (tag >>> 2) + 1; off = (src[p] | (src[p + 1] << 8) | (src[p + 2] << 16) | (src[p + 3] << 24)) >>> 0; p += 4; }
        for (let i = 0; i < l; i++, o++) out[o] = out[o - off];
      }
    }
    return out;
  }
  function iwaUnwrap(buf) {
    const parts = []; let p = 0, total = 0;
    while (p < buf.length) {
      const type = buf[p], len = buf[p + 1] | (buf[p + 2] << 8) | (buf[p + 3] << 16); p += 4;
      const chunk = buf.subarray(p, p + len); p += len;
      const d = type === 0 ? snappy(chunk) : chunk; parts.push(d); total += d.length;
    }
    const out = new Uint8Array(total); let o = 0; for (const d of parts) { out.set(d, o); o += d.length; }
    return out;
  }
  // protobuf générique : { champ: [valeurs] }, varint en Number, longueurs en sous-tableaux, fixed32 en Float32
  function varint(b, pos) {
    let v = 0, mul = 1, x;
    do { x = b[pos.p++]; v += (x & 0x7f) * mul; mul *= 128; } while (x & 0x80);
    return v;
  }
  function pb(b) {
    const m = {}, pos = { p: 0 };
    while (pos.p < b.length) {
      const key = varint(b, pos), f = Math.floor(key / 8), wt = key & 7;
      let v;
      if (wt === 0) v = varint(b, pos);
      else if (wt === 2) { const l = varint(b, pos); v = b.subarray(pos.p, pos.p + l); pos.p += l; }
      else if (wt === 5) { v = new DataView(b.buffer, b.byteOffset + pos.p, 4).getFloat32(0, true); pos.p += 4; }
      else if (wt === 1) { v = new DataView(b.buffer, b.byteOffset + pos.p, 8).getFloat64(0, true); pos.p += 8; }
      else throw new Error('protobuf: type ' + wt);
      (m[f] || (m[f] = [])).push(v);
    }
    return m;
  }
  const one = (m, f) => m && m[f] ? m[f][0] : undefined;
  const sub = (m, f) => { const v = one(m, f); return v instanceof Uint8Array ? pb(v) : undefined; };
  const subs = (m, f) => (m && m[f] ? m[f] : []).map(v => pb(v));
  const ref = (m, f) => { const r = sub(m, f); return r ? one(r, 1) : undefined; };

  function readObjects(XLSX, data) {
    const cfb = XLSX.CFB.read(data, { type: 'array' });
    const objs = new Map();
    cfb.FullPaths.forEach((path, i) => {
      if (!/\.iwa$/i.test(path)) return;
      const content = cfb.FileIndex[i].content;
      if (!content || !content.length) return;
      let buf;
      try { buf = iwaUnwrap(content instanceof Uint8Array ? content : new Uint8Array(content)); } catch (e) { return; }
      let p = 0;
      while (p < buf.length) {
        const pos = { p }; const hl = varint(buf, pos); p = pos.p;
        const info = pb(buf.subarray(p, p + hl)); p += hl;
        const id = one(info, 1);
        const mis = subs(info, 2);
        mis.forEach((mi, k) => {
          const l = one(mi, 3) || 0;
          if (k === 0) objs.set(id, { type: one(mi, 1), data: buf.subarray(p, p + l) });
          p += l;
        });
      }
    });
    return objs;
  }

  function hex(c) {
    const h = x => Math.max(0, Math.min(255, Math.round((x || 0) * 255))).toString(16).padStart(2, '0');
    return '#' + h(one(c, 3)) + h(one(c, 4)) + h(one(c, 5));
  }

  function tableColors(XLSX, data, want) {
    const objs = readObjects(XLSX, data);
    const get = id => { const o = objs.get(id); return o ? Object.assign(o, { m: o.m || pb(o.data) }) : null; };
    // tables candidates
    const tables = [];
    for (const [id, o] of objs) if (o.type === 6001) {
      const m = get(id).m;
      tables.push({ id, m, name: (() => { const n = one(m, 8); return n ? new TextDecoder().decode(n) : ''; })(), rows: one(m, 6), cols: one(m, 7) });
    }
    if (!tables.length) return null;
    let t = tables.find(x => x.rows === want.rows && x.cols === want.cols)
      || tables.find(x => x.cols === want.cols)
      || tables.sort((a, b) => b.rows * b.cols - a.rows * a.cols)[0];
    const ds = sub(t.m, 4);
    // table des styles : clé -> id d'objet CellStyleArchive
    const styleKey = new Map();
    const stId = ref(ds, 5);
    const addEntries = lm => subs(lm, 3).forEach(e => { const r = ref(e, 4); if (r != null) styleKey.set(one(e, 1), r); });
    if (stId != null && get(stId)) {
      const lm = get(stId).m; addEntries(lm);
      (lm[4] || []).forEach(rb => { const sid = one(pb(rb), 1); const so = get(sid); if (so) addEntries(so.m); });
    }
    const fillCache = new Map();
    function fillOf(styleObjId, depth = 0) {
      if (fillCache.has(styleObjId)) return fillCache.get(styleObjId);
      const so = get(styleObjId); let res = null;
      if (so && depth < 8) {
        const cp = sub(so.m, 11);
        const fill = cp ? sub(cp, 1) : undefined;
        if (fill) { const col = sub(fill, 1); if (col) res = hex(col); else { const g = sub(fill, 2); if (g) { const st = subs(g, 2)[0]; const c2 = st ? sub(st, 2) || sub(st, 1) : null; if (c2) res = hex(c2); } } }
        else { const sup = sub(so.m, 1); const parent = sup ? ref(sup, 3) : undefined; if (parent != null) res = fillOf(parent, depth + 1); }
      }
      fillCache.set(styleObjId, res); return res;
    }
    const tilesM = sub(ds, 3);
    const tileSize = one(tilesM, 2) || 256;
    const grid = Array.from({ length: t.rows }, () => new Array(t.cols).fill(null));
    for (const tr of subs(tilesM, 1)) {
      const tileid = one(tr, 1) || 0; const tile = get(ref(tr, 2)); if (!tile) continue;
      for (const ri of subs(tile.m, 5)) {
        const row = tileid * tileSize + (one(ri, 1) || 0);
        if (row >= t.rows) continue;
        const buf = one(ri, 6), offB = one(ri, 7); if (!buf || !offB) continue;
        const wide = !!one(ri, 8);
        const offs = new Int16Array(offB.slice().buffer);
        for (let c = 0; c < Math.min(t.cols, offs.length); c++) {
          let s = offs[c]; if (s < 0) continue; if (wide) s *= 4;
          if (buf[s] !== 5) continue;
          const dv = new DataView(buf.buffer, buf.byteOffset + s);
          const flags = dv.getInt32(8, true); let o = 12;
          if (flags & 1) o += 16; if (flags & 2) o += 8; if (flags & 4) o += 8; if (flags & 8) o += 4; if (flags & 16) o += 4;
          if (flags & 32) { const key = dv.getInt32(o, true); const sid = styleKey.get(key); if (sid != null) grid[row][c] = fillOf(sid); }
        }
      }
    }
    return { name: t.name, rows: t.rows, cols: t.cols, colors: grid };
  }

  const api = { tableColors };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NumbersColors = api;
})(typeof self !== 'undefined' ? self : this);
