// From the v7.1 demo, structview.js. Keep the original run and arc geometry.
const STEP=15;
export function fateRuns(L, fate, mark) {
    var nodes = L.nodes, cut = {}, runs = [];
    (L.cuts || []).concat(L.gaps || []).forEach(function (c) { cut[c[0] + '-' + c[1]] = 1; });
    var fOf = function (k) { var f = fate && fate[nodes[k].src]; return f && mark[f] ? f : null; };
    L.chains.forEach(function (ch) {
      var cur = null;
      for (var k = ch.start; k <= ch.end; k++) {
        var f = fOf(k), linked = k > ch.start && !cut[(k - 1) + '-' + k];
        if (f && cur && cur.f === f && linked) { cur.idx.push(k); continue; }
        if (cur) runs.push(cur);
        cur = f ? { f: f, idx: [k], pre: linked && fOf(k - 1) ? k - 1 : -1 } : null;
      }
      if (cur) runs.push(cur);
    });
    runs.forEach(function (r) {
      var last = r.idx[r.idx.length - 1], nx = last + 1, ch = null;
      L.chains.forEach(function (c) { if (last >= c.start && last <= c.end) ch = c; });
      r.post = nx <= ch.end && !cut[last + '-' + nx] && fOf(nx) ? nx : -1;
      var pts = [];
      if (r.pre >= 0) pts.push([(nodes[r.pre].x + nodes[r.idx[0]].x) / 2, (nodes[r.pre].y + nodes[r.idx[0]].y) / 2]);
      r.idx.forEach(function (k) { pts.push([nodes[k].x, nodes[k].y]); });
      if (r.post >= 0) pts.push([(nodes[last].x + nodes[nx].x) / 2, (nodes[last].y + nodes[nx].y) / 2]);
      if (pts.length === 1) pts.push([pts[0][0] + 0.01, pts[0][1]]);       // a lone residue: zero-length segment, round caps make a dot
      r.d = 'M' + pts.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('L');
    });
    return runs;
  }

export function arcD(L, l, a, b) {
    var rows = L.rows || [];
    if (!rows.length) return '';
    var ra = l.rows ? l.rows[0] : 0, rb = l.rows ? l.rows[1] : 0, row = rows[ra];
    var apex = row.top + row.band - (l.arcH || STEP);
    var f = function (v) { return v.toFixed(1); };
    if (l.cross) {
      var ea = (a.i === l.a) ? a : b, eb = ea === a ? b : a, down = rb > ra;
      var tick = function (nd, dir) {
        var ex = nd.x + dir * 0.9 * STEP, ey = nd.y - 2.3 * STEP;
        return 'M' + f(nd.x) + ' ' + f(nd.y) + ' C' + f(nd.x) + ' ' + f(nd.y - 0.9 * STEP) + ' ' + f(ex) + ' ' + f(ey + 0.8 * STEP) + ' ' + f(ex) + ' ' + f(ey);
      };
      return tick(ea, down ? 1 : -1) + ' ' + tick(eb, down ? -1 : 1);
    }
    var dx = b.x - a.x, k = 0.18;
    return 'M' + f(a.x) + ' ' + f(a.y) +
      ' C' + f(a.x + k * dx) + ' ' + f(apex) + ' ' + f(b.x - k * dx) + ' ' + f(apex) + ' ' + f(b.x) + ' ' + f(b.y);
  }
