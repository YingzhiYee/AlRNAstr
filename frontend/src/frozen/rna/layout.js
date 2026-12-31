/* RNA5L — chain-aware 2D layout for RNA secondary structure (Phase 2 v5 design prototype).
 *
 * Why this exists next to RNA2D.buildLayout():
 *   The formal layout treats every residue block as ONE backbone. That is wrong as soon as a
 *   state has more than one chain (HIV-1 DIS dimer, glmS substrate + ribozyme, hammerhead
 *   substrate + core, intron + short oligo): the chains get drawn end-to-end as if covalently
 *   joined, chain identity disappears, and a two-strand duplex comes out as a circle.
 *   It also squeezes long chains into one blob.
 *
 * What it does (topology is never changed — only where residues are put on the plane):
 *   1. order residues by (chain, reference position). The API returns PDB author numbering,
 *      which for the hammerhead records is a structural label, not a backbone order.
 *   2. resolve every pair of the `pairs` table to two residues; pairs that cannot be resolved
 *      are counted and reported, never invented.
 *   3. per chain: pick the non-crossing skeleton (same rule as the formal engine: formal tier
 *      first, shortest span first) and lay it out with the unmodified NAView walk
 *      (RNA2D.naview) — either as a whole radial drawing or, for long chains, as a row of
 *      independent stem-loop blocks along the sequence axis.
 *   4. multi-chain: chains joined only by non-skeleton pairs are placed as separate rigid
 *      bodies next to the residues they pair with; chains joined by skeleton pairs stay docked.
 *   5. base pairs outside the skeleton are kept as overlay links / arcs.
 *
 * Layout contract:
 *   RNA5L.build(diag) → {
 *     ok, mode: 'radial' | 'linear',
 *     nodes:  [{ i, x, y, c, refPos, nt, mapped }]            canonical index order
 *     links:  [{ a, b, tier, pk, x, sk, arc, lvl }]           one per resolvable pair
 *     chains: [{ role, chainId, label, n, start, end, box, anchor, placed }]
 *     cuts:   [[i, j]]  backbone bonds that must NOT be drawn (between chains)
 *     blocks: linear mode only: [{ a, b, box, x0, x1 }]      stem-loop blocks of the main chain
 *     bbox, warnings, stats }
 */
(function (global) {
  'use strict';

  var STEP = 15;            // backbone bond length — identical to the formal renderer
  var LINEAR_MIN = 170;     // a chain longer than this is drawn as a row of blocks
  var W_FORMAL = 1, W_EXT = 0.25;

  var naview = function (n, pt) { return global.RNA2D.naview(n, pt); };

  // ---------------------------------------------------------------- geometry
  function hull(pts) {
    if (pts.length < 3) return pts.slice();
    var p = pts.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var lo = [], up = [];
    for (var i = 0; i < p.length; i++) {
      while (lo.length >= 2 && cross3(lo[lo.length - 2], lo[lo.length - 1], p[i]) <= 1e-9) lo.pop();
      lo.push(p[i]);
    }
    for (var j = p.length - 1; j >= 0; j--) {
      while (up.length >= 2 && cross3(up[up.length - 2], up[up.length - 1], p[j]) <= 1e-9) up.pop();
      up.push(p[j]);
    }
    lo.pop(); up.pop();
    return lo.concat(up);
  }
  function cross3(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
  function hullAxes(h) {
    var ax = [];
    for (var i = 0; i < h.length; i++) {
      var a = h[i], b = h[(i + 1) % h.length];
      var dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
      ax.push([-dy / L, dx / L]);
    }
    if (!ax.length) ax.push([1, 0], [0, 1]);
    return ax;
  }
  function project(h, ax) {
    var mn = Infinity, mx = -Infinity;
    for (var i = 0; i < h.length; i++) { var v = h[i][0] * ax[0] + h[i][1] * ax[1]; if (v < mn) mn = v; if (v > mx) mx = v; }
    return [mn, mx];
  }
  /** Minimum t >= 0 so that (B + t*d) no longer intersects A (convex, separated by margin). Infinity if never. */
  function pushDistance(A, B, d, margin) {
    var axes = hullAxes(A).concat(hullAxes(B));
    var best = Infinity;
    for (var i = 0; i < axes.length; i++) {
      var k = axes[i][0] * d[0] + axes[i][1] * d[1];
      if (k < 1e-6) continue;
      var pa = project(A, axes[i]), pb = project(B, axes[i]);
      // B leaves A on the far side in the push direction: above A's max if the push raises its projection, else below A's min
      var t = k > 0 ? (pa[1] - pb[0] + margin) / k : (pa[0] - pb[1] - margin) / k;
      if (t < 0) t = 0;
      if (t < best) best = t;
    }
    return best;
  }
  function pointInHull(h, p) {
    for (var i = 0; i < h.length; i++) {
      var a = h[i], b = h[(i + 1) % h.length];
      if (cross3(a, b, p) < 0) return false;
    }
    return true;
  }
  function segCross(p1, p2, p3, p4) {
    var d1 = cross3(p3, p4, p1), d2 = cross3(p3, p4, p2), d3 = cross3(p1, p2, p3), d4 = cross3(p1, p2, p4);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  }
  /** Does segment p→q pass through the interior of convex hull h (margin away from its own endpoints)? */
  function segHitsHull(p, q, h, self) {
    // shrink the segment away from the endpoints so a link attached to a residue on the hull edge is not a hit
    var L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    var s = [p[0] + (q[0] - p[0]) / L * 2.4 * STEP, p[1] + (q[1] - p[1]) / L * 2.4 * STEP];
    var e = [q[0] - (q[0] - p[0]) / L * 2.4 * STEP, q[1] - (q[1] - p[1]) / L * 2.4 * STEP];
    if (h === self) return false;
    if (pointInHull(h, s) || pointInHull(h, e)) return true;
    for (var i = 0; i < h.length; i++) if (segCross(s, e, h[i], h[(i + 1) % h.length])) return true;
    return false;
  }

  // ---------------------------------------------------------------- normalise
  function preferredRank(role) {
    var m = /^copy(\d+)$/.exec(role || '');
    return m ? +m[1] : 1000;
  }

  function normalise(diag) {
    var R = (diag && diag.residues) || [];
    var n = R.length, chains = [], byRole = {}, reordered = 0;
    for (var i = 0; i < n; i++) {
      var r = R[i];
      var role = r.chain_role != null ? String(r.chain_role) : ('chain ' + r.chain_id);
      if (byRole[role] && byRole[role].chainId !== r.chain_id) role += '#' + r.chain_id;   // roles key the residues: never share one
      var c = byRole[role];
      if (!c) { c = byRole[role] = { role: role, chainId: r.chain_id, src: [] }; chains.push(c); }
      c.src.push(i);
    }
    var nodes = [], pos = new Int32Array(n);
    chains.forEach(function (c, ci) {
      var carry = -1e9;
      var keyed = c.src.map(function (oi, k) {
        var rp = R[oi].ref_pos, key;
        if (rp == null) { key = carry + 0.5 + k * 1e-6; } else { carry = rp; key = rp; }
        return { oi: oi, key: key, k: k };
      });
      keyed.sort(function (a, b) { return a.key - b.key || a.k - b.k; });
      keyed.forEach(function (x, k) { if (x.k !== k) reordered++; });
      c.index = ci; c.n = keyed.length; c.start = nodes.length;
      keyed.forEach(function (x) {
        var r = R[x.oi];
        pos[x.oi] = nodes.length;
        nodes.push({ i: nodes.length, x: 0, y: 0, c: ci, refPos: r.ref_pos == null ? null : r.ref_pos,
                     nt: r.parent_base || r.label_comp_id || 'N', mapped: r.ref_pos != null, src: x.oi });
      });
      c.end = nodes.length - 1;
      delete c.src;
    });
    // stable display order for ties: copy1, copy2, … then the others in appearance order
    var ordered = chains.slice().sort(function (a, b) {
      return preferredRank(a.role) - preferredRank(b.role) || a.index - b.index;
    });
    return { nodes: nodes, chains: chains, chainOrder: ordered, reordered: reordered, roleIndex: byRole };
  }

  function resolveLinks(diag, st) {
    var idx = {}, lost = 0, seen = {}, links = [];
    st.nodes.forEach(function (nd) {
      if (nd.refPos == null) return;
      var k = nd.c + '\u0001' + nd.refPos;
      if (idx[k] === undefined) idx[k] = nd.i;
    });
    ((diag && diag.pairs) || []).forEach(function (p) {
      var ca = st.roleIndex[p.chain_a], cb = st.roleIndex[p.chain_b];
      var a = ca ? idx[ca.index + '\u0001' + p.ref_pos_a] : undefined;
      var b = cb ? idx[cb.index + '\u0001' + p.ref_pos_b] : undefined;
      if (a === undefined || b === undefined || a === b) { lost++; return; }
      if (a > b) { var t = a; a = b; b = t; }
      var k = a + '-' + b;
      if (seen[k]) return;
      seen[k] = 1;
      links.push({ a: a, b: b, tier: p.tier === 'extended' ? 'extended' : 'formal',
                   x: st.nodes[a].c !== st.nodes[b].c, flag: p.is_pseudoknot == null ? null : !!p.is_pseudoknot, sk: false, arc: false, lvl: 0,
                   p: p });                                     // the database row, read by the pair details readout
    });
    return { links: links, lost: lost };
  }

  // ---------------------------------------------------------------- skeleton
  function crosses(a, b) { return a.i < b.i && b.i < a.j && a.j < b.j || b.i < a.i && a.i < b.j && b.j < a.j; }

  /** Greedy non-crossing subset on a linear order: formal first, shortest span first, one partner per residue. */
  function skeleton(cand) {
    cand.sort(function (a, b) {
      return (a.l.tier === 'extended') - (b.l.tier === 'extended') || (a.j - a.i) - (b.j - b.i);
    });
    var kept = [], used = {};
    for (var n = 0; n < cand.length; n++) {
      var c = cand[n];
      if (used[c.l.a] || used[c.l.b]) continue;
      var ok = true;
      for (var m = 0; m < kept.length; m++) if (crosses(c, kept[m])) { ok = false; break; }
      if (ok) { kept.push(c); used[c.l.a] = used[c.l.b] = 1; }
    }
    return kept;
  }
  function weight(kept) {
    var w = 0;
    for (var i = 0; i < kept.length; i++) w += kept[i].l.tier === 'extended' ? W_EXT : W_FORMAL;
    return w;
  }
  function toCand(links, rank) {
    var out = [];
    for (var i = 0; i < links.length; i++) {
      var l = links[i], x = rank[l.a], y = rank[l.b];
      if (x < 0 || y < 0) continue;
      out.push(x < y ? { l: l, i: x, j: y } : { l: l, i: y, j: x });
    }
    return out;
  }
  function perms(arr) {
    if (arr.length <= 1) return [arr];
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var rest = arr.slice(0, i).concat(arr.slice(i + 1));
      perms(rest).forEach(function (p) { out.push([arr[i]].concat(p)); });
    }
    return out;
  }

  // ---------------------------------------------------------------- NAView helpers
  var RUNG = 1.9;        // paired residues sit RUNG × STEP apart (the bare NAView walk uses one bond length)

  /**
   * Geometry refinement after the NAView walk — positions only, never the pairing:
   *   - backbone bonds stay one bond length,
   *   - paired residues are eased apart to RUNG × STEP so a stem reads as a ladder once nucleotides
   *     are drawn as discs with letters (at one bond length the two strands merge into one row),
   *   - residues that are neither bonded nor paired keep a minimum distance.
   * Position-based constraints, a few dozen passes; O(n) per pass with a spatial hash.
   */
  function inflate(seq, kept, xy, soft) {
    var n = xy.length;
    if (n < 3) return xy;
    var px = new Float64Array(n), py = new Float64Array(n), i;
    for (i = 0; i < n; i++) { px[i] = xy[i].x; py[i] = xy[i].y; }
    var adj = {};
    for (i = 0; i < n - 1; i++) adj[i + '-' + (i + 1)] = 1;
    var pairs = [];
    kept.forEach(function (k) { pairs.push([k.i, k.j]); adj[k.i + '-' + k.j] = 1; });
    // soft: pairs of a stem that crosses the skeleton (a pseudoknot stem). They are only eased towards
    // ladder distance, weakly, so such a stem stops being a fan of long parallel lines — if the
    // backbone allows it. Whether they are drawn dashed is decided by the data, not by this.
    var softP = [];
    (soft || []).forEach(function (k) { if (!adj[k.i + '-' + k.j]) { softP.push([k.i, k.j]); adj[k.i + '-' + k.j] = 1; } });
    var iters = n <= 60 ? 100 : n <= 120 ? 55 : 42, MIN = 0.82 * STEP, cell = MIN, grid = {}, gx, gy, key;
    function relax(a, b, rest, k) {
      var dx = px[b] - px[a], dy = py[b] - py[a], d = Math.sqrt(dx * dx + dy * dy) || 1e-6, f = (d - rest) / d * k * 0.5;
      px[a] += dx * f; py[a] += dy * f; px[b] -= dx * f; py[b] -= dy * f;
    }
    for (var it = 0; it < iters; it++) {
      var rung = STEP + (RUNG * STEP - STEP) * Math.min(1, (it + 1) / (iters * 0.6));
      var rep = it > iters * 0.25 ? 0.55 : 0.15;
      for (i = 0; i < n - 1; i++) relax(i, i + 1, STEP, 1);
      for (i = 0; i < pairs.length; i++) relax(pairs[i][0], pairs[i][1], rung, 0.9);
      for (i = 0; i < softP.length; i++) relax(softP[i][0], softP[i][1], rung, it > iters * 0.5 ? 0.2 : 0.06);
      grid = {};
      for (i = 0; i < n; i++) {
        gx = Math.floor(px[i] / cell); gy = Math.floor(py[i] / cell);
        for (var ox = -1; ox <= 1; ox++) for (var oy = -1; oy <= 1; oy++) {
          var arr = grid[(gx + ox) + ':' + (gy + oy)];
          if (!arr) continue;
          for (var q = 0; q < arr.length; q++) {
            var j = arr[q];
            if (adj[j + '-' + i]) continue;
            var dx = px[i] - px[j], dy = py[i] - py[j], d2 = dx * dx + dy * dy;
            if (d2 >= MIN * MIN || d2 < 1e-9) continue;
            var d = Math.sqrt(d2), f = (MIN - d) / d * rep * 0.5;
            px[i] += dx * f; py[i] += dy * f; px[j] -= dx * f; py[j] -= dy * f;
          }
        }
        key = gx + ':' + gy;
        (grid[key] = grid[key] || []).push(i);
      }
    }
    var out = new Array(n);
    for (i = 0; i < n; i++) out[i] = { x: px[i], y: py[i] };
    return out;
  }

  function walk(seq, kept, soft) {
    var n = seq.length, pt = new Int32Array(n + 2);
    pt[0] = n;
    kept.forEach(function (k) { pt[k.i + 1] = k.j + 1; pt[k.j + 1] = k.i + 1; });
    return inflate(seq, kept, naview(n, pt), soft);
  }
  /** formal pairs of `cand` that the skeleton left out and that belong to a stem of ≥ 3 such pairs */
  function softStems(cand, kept) {
    var out = [], inK = {}, has = {};
    kept.forEach(function (k) { inK[k.i + '-' + k.j] = 1; });
    cand.forEach(function (c) { if (c.l.tier === 'formal') has[c.i + '-' + c.j] = 1; });
    cand.forEach(function (c) {
      if (c.l.tier !== 'formal' || inK[c.i + '-' + c.j]) return;
      var k = 0;
      for (var d = -4; d <= 4; d++) if (d && has[(c.i + d) + '-' + (c.j - d)] && !inK[(c.i + d) + '-' + (c.j - d)]) k++;
      if (k >= 2) out.push({ l: c.l, i: c.i, j: c.j });
    });
    return out;
  }
  /** rigid transform: optional mirror in x, rotation, translation */
  function xform(xy, rot, mirror, tx, ty) {
    var c = Math.cos(rot), s = Math.sin(rot), out = new Array(xy.length);
    for (var i = 0; i < xy.length; i++) {
      var x = mirror ? -xy[i].x : xy[i].x, y = xy[i].y;
      out[i] = { x: x * c - y * s + tx, y: x * s + y * c + ty };
    }
    return out;
  }
  function bboxOf(pts) {
    var b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (var i = 0; i < pts.length; i++) {
      if (pts[i].x < b.x0) b.x0 = pts[i].x; if (pts[i].x > b.x1) b.x1 = pts[i].x;
      if (pts[i].y < b.y0) b.y0 = pts[i].y; if (pts[i].y > b.y1) b.y1 = pts[i].y;
    }
    return pts.length ? b : { x0: 0, y0: 0, x1: 0, y1: 0 };
  }
  function centroid(pts) {
    var x = 0, y = 0;
    for (var i = 0; i < pts.length; i++) { x += pts[i].x; y += pts[i].y; }
    return pts.length ? [x / pts.length, y / pts.length] : [0, 0];
  }
  /** conventional reading orientation: sequence running clockwise, longest axis horizontal, 5′ end on the left */
  function orient(pts, firstIdx) {
    var b = bboxOf(pts), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    var p = pts.map(function (q) { return { x: q.x - cx, y: q.y - cy }; });
    var A = 0;
    for (var i = 0; i < p.length; i++) { var u = p[i], v = p[(i + 1) % p.length]; A += u.x * v.y - v.x * u.y; }
    if (A < 0) p = p.map(function (q) { return { x: -q.x, y: q.y }; });     // counter-clockwise → clockwise on screen
    var sxx = 0, syy = 0, sxy = 0;
    p.forEach(function (q) { sxx += q.x * q.x; syy += q.y * q.y; sxy += q.x * q.y; });
    p = xform(p, -0.5 * Math.atan2(2 * sxy, sxx - syy), false, 0, 0);      // longest axis horizontal
    if (p[firstIdx || 0].x > 0) p = xform(p, Math.PI, false, 0, 0);         // 5′ end on the left
    return p;
  }

  // ---------------------------------------------------------------- arrangement
  var DIRS = [[0, 1], [-1, 0], [1, 0], [0, -1], [-0.7071, 0.7071], [0.7071, 0.7071], [-0.7071, -0.7071], [0.7071, -0.7071]];

  /**
   * Place a rigid body next to the residues it pairs with.
   *   body   { pts:[{x,y}], links:[{ bi, fx, fy, w }] }  links point from body point bi to a fixed point
   *   obstacles [[ [x,y], … ]]  convex hulls of already placed bodies (margin is added here)
   * Returns { pts, score, dir, rot, mirror }.
   */
  function arrange(body, obstacles, margin) {
    margin = margin == null ? 1.6 * STEP : margin;
    var m = body.links.length, fx = 0, fy = 0, bx = 0, by = 0, wsum = 0;
    body.links.forEach(function (l) { fx += l.fx * l.w; fy += l.fy * l.w; bx += body.pts[l.bi].x * l.w; by += body.pts[l.bi].y * l.w; wsum += l.w; });
    fx /= wsum; fy /= wsum; bx /= wsum; by /= wsum;
    // principal directions of the linked points, for continuous rotations
    function principal(sel, get) {
      var sxx = 0, syy = 0, sxy = 0, n = sel.length, mx = 0, my = 0;
      sel.forEach(function (s) { mx += get(s)[0]; my += get(s)[1]; });
      mx /= n; my /= n;
      sel.forEach(function (s) { var dx = get(s)[0] - mx, dy = get(s)[1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; });
      return 0.5 * Math.atan2(2 * sxy, sxx - syy);
    }
    var angF = principal(body.links, function (l) { return [l.fx, l.fy]; });
    var angB = principal(body.links, function (l) { return [body.pts[l.bi].x, body.pts[l.bi].y]; });
    var rots = [0, Math.PI / 2, Math.PI, -Math.PI / 2, angF - angB, angF - angB + Math.PI];
    var best = null;
    for (var mi = 0; mi < 2; mi++) {
      for (var ri = 0; ri < rots.length; ri++) {
        var P = xform(body.pts, rots[ri], mi === 1, 0, 0);
        // ideal translation: linked centroids coincide
        var qx = 0, qy = 0;
        body.links.forEach(function (l) { qx += P[l.bi].x * l.w; qy += P[l.bi].y * l.w; });
        var tx = fx - qx / wsum, ty = fy - qy / wsum;
        var base = P.map(function (q) { return [q.x + tx, q.y + ty]; });
        var H = hull(base);
        for (var di = 0; di < DIRS.length; di++) {
          var d = DIRS[di], need = 0;
          for (var oi = 0; oi < obstacles.length; oi++) {
            var t = pushDistance(obstacles[oi], H, d, margin);
            if (!isFinite(t)) { need = Infinity; break; }
            if (t > need) need = t;
          }
          if (!isFinite(need)) continue;
          var pts = base.map(function (q) { return [q[0] + d[0] * need, q[1] + d[1] * need]; });
          var Hp = need ? pts.map(function (q) { return [q[0], q[1]]; }) : H;
          // score: link length, links through bodies, link crossings
          var mean = 0, mx = 0, hits = 0, cross = 0;
          body.links.forEach(function (l, k) {
            var p = pts[l.bi], L = Math.hypot(p[0] - l.fx, p[1] - l.fy) * (l.w < 1 ? 0.6 : 1);
            mean += L; if (L > mx) mx = L;
            for (var oi2 = 0; oi2 < obstacles.length; oi2++) if (segHitsHull(p, [l.fx, l.fy], obstacles[oi2], null)) { hits++; break; }
            for (var k2 = 0; k2 < k; k2++) {
              var l2 = body.links[k2];
              if (segCross(p, [l.fx, l.fy], pts[l2.bi], [l2.fx, l2.fy])) cross++;
            }
          });
          var score = mean / m + 0.3 * mx + 45 * hits + 25 * cross + 0.02 * need;
          if (!best || score < best.score) best = { pts: pts, score: score, dir: di, rot: rots[ri], mirror: mi === 1, hits: hits, cross: cross };
        }
      }
    }
    if (best) return best;
    // no direction separates the body from every obstacle (degenerate geometry): the candidate that
    // is furthest from the obstacles it does clear, so the caller never has to handle "no placement"
    var fb = null;
    for (var mi2 = 0; mi2 < 2; mi2++) for (var ri2 = 0; ri2 < rots.length; ri2++) {
      var P2 = xform(body.pts, rots[ri2], mi2 === 1, 0, 0), qx2 = 0, qy2 = 0;
      body.links.forEach(function (l) { qx2 += P2[l.bi].x * l.w; qy2 += P2[l.bi].y * l.w; });
      var base2 = P2.map(function (q) { return [q.x + fx - qx2 / wsum, q.y + fy - qy2 / wsum]; }), H2 = hull(base2);
      for (var di2 = 0; di2 < DIRS.length; di2++) {
        var d2 = DIRS[di2], cleared = 0, total = 0;
        for (var oi3 = 0; oi3 < obstacles.length; oi3++) { var t2 = pushDistance(obstacles[oi3], H2, d2, margin); if (isFinite(t2)) { cleared += 1 / (1 + t2); } total++; }
        var sc2 = -cleared + 0.02 * Math.abs(d2[1]);
        if (!fb || sc2 < fb.score) fb = { pts: base2.map(function (q) { return [q[0] + d2[0] * margin, q[1] + d2[1] * margin]; }), score: sc2, dir: di2, rot: rots[ri2], mirror: mi2 === 1, hits: 0, cross: 0, fallback: true };
      }
    }
    return fb;
  }

  // ---------------------------------------------------------------- chain layouts
  /** one chain drawn on its own (natural order), conventionally oriented. pts indexed by local position. */
  function layoutChainAlone(ch, st, links) {
    var rank = new Int32Array(st.nodes.length).fill(-1);
    for (var k = 0; k < ch.n; k++) rank[ch.start + k] = k;
    var cand = toCand(links, rank), kept = skeleton(cand);
    var xy = walk(st.nodes.slice(ch.start, ch.end + 1).map(function (nd) { return nd.i; }), kept, SOFT_PK ? softStems(cand, kept) : null);
    var pts = orient(xy, 0);
    return { pts: pts, kept: kept };
  }

  /**
   * Long chain: a row of stem-loop blocks along the sequence axis.
   *
   *   - stems of the non-crossing skeleton are cut out as blocks as long as the block is at most
   *     `Smax` residues; a bigger stem is not drawn as a ladder — its own pairs become arcs and the
   *     stems inside it become blocks. So a 700-nt intron becomes ~10 readable domains plus arcs
   *     for the pairs that tie the domains together, instead of one blob.
   *   - residues that belong to no block (linkers, flanks of cut stems) run along the baseline.
   *   - if the row is much wider than it is tall it is wrapped into several rows; the break
   *     points are chosen to balance the rows and to cut as few pairs as possible. Pairs that
   *     still span two rows are flagged (the renderer draws an edge stub with the row number).
   */
  var SMAX = 110, ROW_ASPECT = 2.0, MAX_ROWS = 3;
  var SOFT_PK = false;    // easing pseudoknot stems into ladders: measured, it overlapped residues — off

  function layoutChainLinear(ch, st, links, warnings, opt) {
    var Smax = (opt && opt.smax) || SMAX, maxRows = (opt && opt.maxRows) || MAX_ROWS;
    var m = ch.n, rank = new Int32Array(st.nodes.length).fill(-1);
    for (var k = 0; k < m; k++) rank[ch.start + k] = k;
    var all = toCand(links, rank), kept = skeleton(all);
    var partner = new Int32Array(m).fill(-1);
    kept.forEach(function (c) { partner[c.i] = c.j; partner[c.j] = c.i; });

    // 1. stems of the skeleton (maximal runs of stacked pairs), with the stem that encloses each of them
    var stems = [], stack = [], openAt = new Int32Array(m).fill(-1);
    for (var t = 0; t < m; t++) {
      var q = partner[t];
      if (q > t) {
        var cont = t > 0 && partner[t - 1] === q + 1;               // next rung of the stem opened at t − 1
        if (!cont) {
          stems.push({ o: t, c: q, parent: stack.length ? stack[stack.length - 1] : -1, idx: stems.length });
          openAt[t] = stems.length - 1; stack.push(stems.length - 1);
        }
      } else if (q >= 0 && !(q + 1 < t - 1 && partner[q + 1] === t - 1)) stack.pop();   // no rung inside this one: the stem's innermost pair
    }
    stems.forEach(function (s) { s.size = s.c - s.o + 1; });

    // 2. blocks = stems that fit and whose enclosing stem does not (or has none)
    var blocksSt = stems.filter(function (s) { return s.size <= Smax && (s.parent < 0 || stems[s.parent].size > Smax); });
    // two blocks whose stems are directly adjacent in sequence (no residue between them) would need a
    // stretched bond to be told apart; while the pair stays small it is one block
    for (var mb = blocksSt.length - 1; mb > 0; mb--) {
      var cur = blocksSt[mb], prev = blocksSt[mb - 1];
      if (prev.c + 1 === cur.o && cur.c - prev.o + 1 <= Smax * 1.45) { prev.c = cur.c; prev.size = cur.c - prev.o + 1; blocksSt.splice(mb, 1); }
    }
    var inBlock = new Int32Array(m).fill(-1);
    blocksSt.forEach(function (s, bi) { for (var k = s.o; k <= s.c; k++) inBlock[k] = bi; });

    // 3. sequence items: blocks and the runs between them
    var items = [];
    for (var t2 = 0; t2 < m; t2++) {
      var bi = inBlock[t2], last = items[items.length - 1];
      if (bi >= 0) { if (!last || last.kind !== 'block') items.push({ kind: 'block', a: t2, b: t2, stem: bi }); last = items[items.length - 1]; last.b = t2; }
      else { if (last && last.kind === 'run' && last.b === t2 - 1) last.b = t2; else items.push({ kind: 'run', a: t2, b: t2 }); }
    }

    // 4. local geometry of a block: residue a at (0,0), root stem pointing up, 5′ strand on the left
    var cache = {};
    function layBlock(bl) {
      if (cache[bl.a]) return cache[bl.a];
      var sub = [];
      kept.forEach(function (c) { if (c.i >= bl.a && c.j <= bl.b) sub.push({ l: c.l, i: c.i - bl.a, j: c.j - bl.a }); });
      var soft = SOFT_PK ? softStems(all.filter(function (c) { return c.i >= bl.a && c.j <= bl.b; }), sub).map(function (k) { return { i: k.i - bl.a, j: k.j - bl.a }; }) : null;
      var xy = walk(st.nodes.slice(ch.start + bl.a, ch.start + bl.b + 1).map(function (nd) { return nd.i; }), sub, soft);
      var ja = partner[bl.a], inner = bl.a;                 // chain-local indices of the root pair
      while (inner + 1 < ja && partner[inner + 1] === partner[inner] - 1) inner++;   // walk to the stem's innermost pair
      var j0 = ja - bl.a, i1 = inner - bl.a, j1 = partner[inner] - bl.a;              // block-local indices
      var rot = -Math.PI / 2 - Math.atan2((xy[j1].y + xy[i1].y) / 2 - (xy[j0].y + xy[0].y) / 2, (xy[j1].x + xy[i1].x) / 2 - (xy[j0].x + xy[0].x) / 2);
      var loc = xform(xy, rot, false, -xy[0].x, -xy[0].y);
      if (loc[j0].x < 0) loc = loc.map(function (p) { return { x: -p.x, y: p.y }; });
      // Tilt about the root until the block stands on the baseline. Going below the baseline is
      // what breaks the reading of the row (the sequence line), so it is all but forbidden; among
      // the tilts that stay above, the shortest, then the narrowest wins — and the root stem stays
      // close to vertical (a stem lying on the line puts its two strands on top of each other).
      var pick = null;
      for (var th = -75; th <= 75; th += 5) {
        var cand = th ? xform(loc, th * Math.PI / 180, false, 0, 0) : loc, cb = bboxOf(cand);
        var below = Math.max(0, cb.y1 - 0.35 * STEP);
        var sc = 40 * below + (cb.y1 - cb.y0) + 0.25 * (cb.x1 - cb.x0) + 0.6 * Math.abs(th);
        if (!pick || sc < pick.sc) pick = { loc: cand, bb: cb, sc: sc };
      }
      loc = pick.loc;
      var bb = pick.bb;
      return (cache[bl.a] = { loc: loc, w0: loc[j0].x, lx: bb.x0, rx: bb.x1, top: bb.y0 });
    }
    var H = 0.8 * STEP, GAP = 2.2 * STEP;

    // 5. wrap into rows: dynamic programming over break points (never inside a block)
    // the room an item takes along the line = from the residue before it to the residue after it
    var itemW = items.map(function (it) {
      if (it.kind !== 'block') return (it.b - it.a + 2) * STEP;
      var g = layBlock(it);
      return STEP + Math.max(0, -g.lx) + Math.max(0, g.rx - g.w0);
    });
    var total = itemW.reduce(function (a, b) { return a + b; }, 0);
    var tallest = items.reduce(function (h, it) { return it.kind === 'block' ? Math.max(h, -layBlock(it).top) : h; }, 0);
    var nRows = Math.max(1, Math.min(maxRows, Math.round(Math.sqrt(total / (ROW_ASPECT * (tallest + 6 * STEP))))));
    var breaks = [];
    if (nRows > 1) {
      var crossing = new Float64Array(m + 1);
      kept.forEach(function (c) { crossing[c.i + 1] += 1; crossing[c.j + 1] -= 1; });
      links.forEach(function (l) {
        var x = rank[l.a], y = rank[l.b];
        if (x < 0 || y < 0) return;
        var w = l.tier === 'extended' ? 0.15 : 1;
        crossing[Math.min(x, y) + 1] += w; crossing[Math.max(x, y) + 1] -= w;
      });
      var run = 0; for (var c2 = 1; c2 <= m; c2++) { run += crossing[c2]; crossing[c2] = run; }
      // prefix widths: cumulative x-position if everything were in one row (approximate)
      var posAt = new Float64Array(m + 1), acc = 0;
      items.forEach(function (it, k) { for (var p = it.a; p <= it.b; p++) posAt[p] = acc + (p - it.a) * STEP; acc += itemW[k]; });
      posAt[m] = acc;
      // positions are 0..m; "row r ends at j" — breaks sit between residues, so index them by the residue that starts the next row
      var target = acc / nRows, LAM = 2.0, maxCross = 1;
      for (var c3 = 1; c3 <= m; c3++) if (crossing[c3] > maxCross) maxCross = crossing[c3];
      var best = [], from = [];
      for (var r = 0; r <= nRows; r++) { best.push(new Float64Array(m + 1).fill(Infinity)); from.push(new Int32Array(m + 1).fill(-1)); }
      best[0][0] = 0;
      for (var rr = 1; rr <= nRows; rr++) {
        for (var j = rr; j <= m; j++) {                      // j = number of residues placed so far; row rr covers [i, j)
          if (j < m) { var bj = inBlock[j]; if (bj >= 0 && j > blocksSt[bj].o && j <= blocksSt[bj].c) continue; }   // inside a block
          for (var i = rr - 1; i < j; i++) {
            if (!isFinite(best[rr - 1][i])) continue;
            // balanced rows first; pairs cut by the break second (scaled to the busiest position, so it cannot
            // outweigh the balance); the last row may run short, never a sliver
            var wdt = posAt[j] - posAt[i], short = rr === nRows && wdt < 0.25 * target && i > 0 ? 4 : 0;
            var cst = 6 * Math.pow((wdt - target) / target, 2) + (i > 0 ? LAM * crossing[i] / maxCross : 0) + short;
            if (best[rr - 1][i] + cst < best[rr][j]) { best[rr][j] = best[rr - 1][i] + cst; from[rr][j] = i; }
          }
        }
      }
      var at = m;
      for (var rr2 = nRows; rr2 >= 1; rr2--) { if (from[rr2][at] > 0) breaks.unshift(from[rr2][at]); at = from[rr2][at]; }
    }
    // split the items at the break points: a new row starts at every break, runs that straddle one are cut
    var rowsItems = [[]];
    items.forEach(function (it) {
      var a0 = it.a;
      breaks.forEach(function (bp) {
        if (bp > a0 && bp <= it.b) {
          rowsItems[rowsItems.length - 1].push({ kind: it.kind, a: a0, b: bp - 1, stem: it.stem });
          rowsItems.push([]); a0 = bp;
        }
      });
      rowsItems[rowsItems.length - 1].push({ kind: it.kind, a: a0, b: it.b, stem: it.stem });
    });

    // 6. place each row left → right. Root-level residues (block roots, ends of a run) sit at y = -H.
    var pts = new Array(m), blocks = [], stretched = 0, maxStretch = 1, rowOf = new Int32Array(m).fill(0), gapCuts = [];
    var rowBoxes = [];
    rowsItems.forEach(function (list, ri) {
      var cursorX = null;                                 // where the sequence continues
      list.forEach(function (it, idx) {
        if (it.kind === 'block') {
          var g = layBlock(it), X = cursorX == null ? -g.lx + 2 * STEP : cursorX + STEP + Math.max(0, -g.lx);   // nothing of the block left of the sequence line so far
          if (cursorX != null && X - cursorX > 1.05 * STEP) gapCuts.push([ch.start + it.a - 1, ch.start + it.a]);
          for (var p = 0; p < g.loc.length; p++) pts[it.a + p] = [g.loc[p].x + X, g.loc[p].y - H];
          var blk = { a: ch.start + it.a, b: ch.start + it.b, w0: g.w0, x: X, row: ri, stem: blocksSt[it.stem],
                      box: { x0: g.lx + X, x1: g.rx + X, y0: g.top - H, y1: -H },
                      hull: hull(g.loc.map(function (q) { return [q.x + X, q.y - H]; })) };
          blocks.push(blk);
          for (var k = it.a; k <= it.b; k++) rowOf[k] = ri;
          // the sequence leaves the block at its root's partner; whatever the block draws to the right of it must be cleared
          cursorX = Math.max(X + g.w0, g.rx + X);
          if (idx + 1 < list.length && cursorX - (X + g.w0) > 0.05 * STEP) gapCuts.push([ch.start + it.b, ch.start + it.b + 1]);
        } else {
          // a run of unpaired residues: a straight piece of the sequence line. It is never bent to
          // save space; where it has to be longer than its own bond length the backbone is drawn
          // with a dashed spacer in the middle (recorded like the gaps between blocks)
          var count = it.b - it.a + 1, x0 = cursorX == null ? 0 : cursorX, Lr = (count + 1) * STEP, G = Lr;
          if (G > Lr * 1.05 && count >= 2) { var mid = it.a + (count >> 1); gapCuts.push([ch.start + mid - 1, ch.start + mid]); }
          for (var r = 0; r < count; r++) { pts[it.a + r] = [x0 + G * (r + 1) / (count + 1), -H]; rowOf[it.a + r] = ri; }
          cursorX = x0 + G;
        }
      });
      var xs = [], ys = [];
      list.forEach(function (it) { for (var k = it.a; k <= it.b; k++) { xs.push(pts[k][0]); ys.push(pts[k][1]); } });
      rowBoxes.push({ row: ri, x0: Math.min.apply(null, xs), x1: Math.max.apply(null, xs), y0: Math.min.apply(null, ys), y1: Math.max.apply(null, ys), items: list });
    });
    if (!items.length) for (var t3 = 0; t3 < m; t3++) pts[t3] = [t3 * STEP, -H];
    if (gapCuts.length) warnings.push('图中有 ' + gapCuts.length + ' 处用虚线表示的间距：这些位置在序列上直接相邻，拉开只是为了避免重叠');

    // 7. pairs of this chain that are not inside one block are arcs above their row
    function blockOf(k) { return inBlock[k]; }
    var arcs = [];
    links.forEach(function (l) {
      var x = rank[l.a], y = rank[l.b];
      if (x < 0 || y < 0) return;
      l.sk = false;
      if (blockOf(x) >= 0 && blockOf(x) === blockOf(y)) return;
      l.arc = true; l.rows = [rowOf[x], rowOf[y]]; l.cross = l.rows[0] !== l.rows[1]; arcs.push(l);
    });
    var maxH = 0;
    arcs.sort(function (x, y) { return (rank[y.b] - rank[y.a]) - (rank[x.b] - rank[x.a]); });   // largest first
    arcs.forEach(function (l) {
      var x = rank[l.a], y = rank[l.b], parent = null;
      if (l.cross) { l.lvl = 0; l.stack = 0; l.top = l; l.arcH = 0.8 * STEP; return; }   // edge stubs sit at the top of the band
      arcs.forEach(function (o) {                                   // smallest arc that encloses this one, same row
        var p2 = rank[o.a], q2 = rank[o.b];
        if (o === l || o.cross || o.rows[0] !== l.rows[0]) return;
        if (p2 < x && q2 > y && (!parent || (q2 - p2) < (rank[parent.b] - rank[parent.a]))) parent = o;
      });
      var rung = parent && parent.tier === l.tier && x - rank[parent.a] <= 2 && rank[parent.b] - y <= 2;   // next rung of the same stem
      l.lvl = parent ? parent.lvl + (rung ? 0 : 1) : 0;
      l.stack = parent && rung ? parent.stack + 1 : 0;
      l.top = parent && rung ? parent.top : l;                  // outermost arc of the run of stacked pairs
      l.arcH = 1.1 * STEP + Math.min(l.lvl, 8) * 1.25 * STEP + l.stack * 0.26 * STEP;
      if (l.arcH > maxH) maxH = l.arcH;
    });
    arcs.forEach(function (l) { l.bundle = 0; });
    arcs.forEach(function (l) { if (!l.cross) l.top.bundle++; });

    // 8. stack the rows like lines of text (every row starts at the same x, the sequence reads
    //    top-left → bottom-right): each row = its own arc band over its blocks over the baseline,
    //    and the next row's band starts a fixed gap below the previous baseline, whatever the
    //    heights of the two rows (a tall row must not leave a hole above a short one)
    var bandOf = rowBoxes.map(function () { return 2.2 * STEP; });
    arcs.forEach(function (l) { if (!l.cross && l.arcH + 2.2 * STEP > bandOf[l.rows[0]]) bandOf[l.rows[0]] = l.arcH + 2.2 * STEP; });
    var prevBottom = 0;
    rowBoxes.forEach(function (rb, ri) {
      var band = bandOf[ri], top = rb.y0 - band, shiftY = ri === 0 ? 0 : prevBottom + 3.2 * STEP - top;
      var shiftX = -rb.x0;
      rb.shift = shiftY; rb.top = top + shiftY; rb.bottom = rb.y1 + shiftY; rb.band = band; rb.x1 -= rb.x0; rb.x0 = 0;
      prevBottom = rb.bottom;
      for (var k = 0; k < m; k++) if (rowOf[k] === ri) { pts[k][1] += shiftY; pts[k][0] += shiftX; }
      blocks.forEach(function (b) { if (b.row === ri) { b.box = { x0: b.box.x0 + shiftX, x1: b.box.x1 + shiftX, y0: b.box.y0 + shiftY, y1: b.box.y1 + shiftY }; b.hull = b.hull.map(function (h) { return [h[0] + shiftX, h[1] + shiftY]; }); } });
    });
    var rowCuts = breaks.map(function (bp) { return [ch.start + bp - 1, ch.start + bp]; });
    return { pts: pts, kept: kept, blocks: blocks, rows: rowBoxes, inBlock: inBlock, rowOf: rowOf, rowCuts: rowCuts, gapCuts: gapCuts };
  }

  // ---------------------------------------------------------------- main
  function build(diag, opts) {
    opts = opts || {};
    var linearMin = opts.linearMin || LINEAR_MIN, warnings = [];
    var st = normalise(diag), nodes = st.nodes, chains = st.chains, n = nodes.length;
    if (!n) return { ok: false, mode: 'radial', nodes: [], links: [], chains: [], cuts: [], blocks: [], warnings: ['该状态没有残基数据，无法绘制结构图'], stats: {} };
    var rl = resolveLinks(diag, st), links = rl.links;
    if (rl.lost) warnings.push(rl.lost + ' 对配对因残基未映射而无法定位到图中（数据仍保留）');
    if (st.reordered) warnings.push('有 ' + st.reordered + ' 个残基的作者编号与参考位置顺序不一致，图中按参考位置排列');

    chains.forEach(function (c) { c.links = []; c.placed = 'docked'; });
    var xlinks = [];
    links.forEach(function (l) { if (l.x) xlinks.push(l); else chains[nodes[l.a].c].links.push(l); });

    // connected components over chains
    var uf = chains.map(function (c, i) { return i; });
    function find(a) { while (uf[a] !== a) { uf[a] = uf[uf[a]]; a = uf[a]; } return a; }
    xlinks.forEach(function (l) { var a = find(nodes[l.a].c), b = find(nodes[l.b].c); if (a !== b) uf[a] = b; });
    var comps = [];
    chains.forEach(function (c, i) {
      var r = find(i), box = null;
      for (var k = 0; k < comps.length; k++) if (comps[k].root === r) box = comps[k];
      if (!box) { box = { root: r, members: [] }; comps.push(box); }
      box.members.push(i);
    });

    var cuts = [], blocks = [], rows = [], mode = 'radial', extArcs = 0, gaps = [];

    /** body = one chain laid out on its own, plus its links to already placed chains */
    function looseBody(ci, pts, allowed) {
      var c = chains[ci], own = layoutChainAlone(c, st, c.links), bl = [];
      links.forEach(function (l) {
        var mine = nodes[l.a].c === ci ? l.a : nodes[l.b].c === ci ? l.b : -1;
        var other = mine === l.a ? l.b : l.a;
        if (mine >= 0 && allowed.indexOf(nodes[other].c) >= 0 && pts[other]) {
          bl.push({ bi: mine - c.start, fx: pts[other][0], fy: pts[other][1], w: l.tier === 'extended' ? 0.35 : 1 });
        }
      });
      return { own: own, bl: bl };
    }
    function hullOfRange(ci, pts) {
      var c = chains[ci], h = [];
      for (var k = 0; k < c.n; k++) if (pts[c.start + k]) h.push(pts[c.start + k]);
      return hull(h);
    }

    comps.forEach(function (cp) {
      var members = st.chainOrder.map(function (c) { return c.index; }).filter(function (i) { return cp.members.indexOf(i) >= 0; });
      var main = members.slice().sort(function (a, b) { return chains[b].n - chains[a].n; })[0];
      var clinks = links.filter(function (l) { return cp.members.indexOf(nodes[l.a].c) >= 0; });

      // which concatenation keeps the most pairs non-crossing? (order × reversal of each chain)
      var best = null;
      perms(members).forEach(function (order) {
        for (var mask = 0; mask < (1 << order.length); mask++) {
          var flat = [];
          order.forEach(function (ci, p) {
            var c = chains[ci];
            for (var k = 0; k < c.n; k++) flat.push(c.start + ((mask >> p) & 1 ? c.n - 1 - k : k));
          });
          var rank = new Int32Array(n).fill(-1);
          flat.forEach(function (ni, k) { rank[ni] = k; });
          var kept = skeleton(toCand(clinks, rank));
          var score = weight(kept) - 1e-3 * mask - 1e-4 * (order.join() !== members.join() ? 1 : 0);
          if (!best || score > best.score) best = { score: score, flat: flat, kept: kept, order: order, mask: mask, cand: toCand(clinks, rank) };
        }
      });

      var pts = new Array(n), placed = [], placedHulls = [];
      if (chains[main].n > linearMin) {
        // ---- long chain: row of blocks along the sequence; other chains are placed next to their partners
        mode = 'linear';
        var lin = layoutChainLinear(chains[main], st, chains[main].links, warnings, opts);
        lin.pts.forEach(function (p, k) { pts[chains[main].start + k] = p; });
        links.forEach(function (l) { l.sk = false; });
        lin.kept.forEach(function (c) { c.l.sk = true; });
        lin.blocks.forEach(function (b) { blocks.push(b); });
        rows = lin.rows;
        cuts = cuts.concat(lin.rowCuts);
        gaps = gaps.concat(lin.gapCuts);
        placed.push(main); placedHulls = lin.blocks.map(function (b) { return b.hull; });
        chains[main].placed = 'row';
        members.filter(function (ci) { return ci !== main; }).sort(function (a, b) { return chains[b].n - chains[a].n; }).forEach(function (ci) {
          var c = chains[ci], body = looseBody(ci, pts, [main]), obstacles = placedHulls.slice();
          if (body.bl.length) {
            obstacles.push(hull(body.bl.map(function (l) { return [l.fx, l.fy]; })));     // keep rung distance from the residues it pairs with
            var res = arrange({ pts: body.own.pts, links: body.bl }, obstacles, 2.2 * STEP);
            res.pts.forEach(function (q, k) { pts[c.start + k] = [q[0], q[1]]; });
            c.placed = 'arranged';
          } else {
            // nothing pairs it to the main chain (cannot happen inside a component) — park it under the left end
            var bb = bboxOf(lin.pts.map(function (p) { return { x: p[0], y: p[1] }; }));
            body.own.pts.forEach(function (q, k) { pts[c.start + k] = [q.x - body.own.pts[0].x + 2 * STEP, q.y - body.own.pts[0].y + 5 * STEP]; });
          }
          placed.push(ci); placedHulls.push(hullOfRange(ci, pts));
        });
        extArcs = links.filter(function (l) { return l.arc && l.tier === 'extended'; }).length;
      } else {
        // ---- compact drawing: NAView on the chosen concatenation, then cut the virtual bonds between chains
        var kept = best.kept;
        kept.forEach(function (c) { c.l.sk = true; });
        var or = orient(walk(best.flat, kept, SOFT_PK ? softStems(best.cand, kept) : null), 0);
        best.flat.forEach(function (ni, k) { pts[ni] = [or[k].x, or[k].y]; });
        for (var p = 1; p < best.flat.length; p++) {
          if (nodes[best.flat[p]].c !== nodes[best.flat[p - 1]].c) cuts.push([best.flat[p - 1], best.flat[p]]);
        }
        // chains held only by overlay pairs are cut loose and placed next to their partners
        var loose = best.order.filter(function (ci) {
          return ci !== main && !kept.some(function (c) {
            return (nodes[c.l.a].c === ci) !== (nodes[c.l.b].c === ci);
          });
        });
        placed = best.order.filter(function (ci) { return loose.indexOf(ci) < 0; });
        placedHulls = placed.map(function (ci) { return hullOfRange(ci, pts); });
        loose.sort(function (a, b) { return chains[a].n - chains[b].n; }).forEach(function (ci) {
          var c = chains[ci], body = looseBody(ci, pts, placed);
          if (!body.bl.length) { body = looseBody(ci, pts, best.order); }
          var res = arrange({ pts: body.own.pts, links: body.bl }, placedHulls, 1.4 * STEP);
          res.pts.forEach(function (q, k) { pts[c.start + k] = [q[0], q[1]]; });
          cuts = cuts.filter(function (cut) { return nodes[cut[0]].c !== ci && nodes[cut[1]].c !== ci; });
          placed.push(ci); placedHulls.push(hullOfRange(ci, pts));
          c.placed = 'arranged';
        });
      }
      cp.pts = pts;
      cp.box = bboxOf(pts.filter(Boolean).map(function (p) { return { x: p[0], y: p[1] }; }));
    });

    // pack components left → right, largest first, vertically centred
    comps.sort(function (a, b) { return (b.box.x1 - b.box.x0) * (b.box.y1 - b.box.y0) - (a.box.x1 - a.box.x0) * (a.box.y1 - a.box.y0); });
    var cursor = 0, shift = {};
    comps.forEach(function (cp) {
      shift[cp.root] = [cursor - cp.box.x0, -(cp.box.y0 + cp.box.y1) / 2];
      cursor += (cp.box.x1 - cp.box.x0) + 5 * STEP;
    });
    nodes.forEach(function (nd) { nd.x = NaN; nd.y = NaN; });
    comps.forEach(function (cp) {
      var t = shift[cp.root];
      cp.pts.forEach(function (p, k) { if (p) { nodes[k].x = p[0] + t[0]; nodes[k].y = p[1] + t[1]; } });
      blocks.forEach(function (b) {
        b.box = { x0: b.box.x0 + t[0], x1: b.box.x1 + t[0], y0: b.box.y0 + t[1], y1: b.box.y1 + t[1] };
        b.hull = b.hull.map(function (h) { return [h[0] + t[0], h[1] + t[1]]; });
      });
      rows.forEach(function (r) { r.top += t[1]; r.bottom += t[1]; r.x0 += t[0]; r.x1 += t[0]; });
    });
    blocks.forEach(function (b) { delete b.c; });
    // which pairs are pseudoknots is the data's statement (pair.is_pseudoknot), never inferred here: the
    // skeleton membership below is a layout device and may differ from it. Only when the field is absent
    // (older diagram payloads) does the style fall back to "formal and outside the skeleton"
    links.forEach(function (l) { l.pk = l.flag == null ? (!l.sk && l.tier === 'formal') : l.flag; });

    var outChains = chains.map(function (c) {
      return { role: c.role, chainId: c.chainId, label: c.role, n: c.n, start: c.start, end: c.end, placed: c.placed,
               box: bboxOf(nodes.slice(c.start, c.end + 1).map(function (nd) { return { x: nd.x, y: nd.y }; })),
               anchor: [nodes[c.start].x, nodes[c.start].y], hull: hullOfRange(c.index, nodes.map(function (nd) { return [nd.x, nd.y]; })) };
    });
    var bb = bboxOf(nodes.map(function (nd) { return { x: nd.x, y: nd.y }; }));

    // quality stats (used by the acceptance tests, not by the page)
    var close = 0, minD = Infinity, maxBond = 0, lcross = 0;
    for (var a = 0; a < n; a++) for (var b = a + 1; b < n; b++) {
      if (nodes[a].c !== nodes[b].c || b - a === 1) continue;
      var d = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);
      if (d < minD) minD = d;
      if (d < 0.7 * STEP) close++;
    }
    var cutKey = {}; cuts.forEach(function (c) { cutKey[c[0] + '-' + c[1]] = 1; }); gaps.forEach(function (c) { cutKey[c[0] + '-' + c[1]] = 1; });
    chains.forEach(function (c) { for (var k = c.start; k < c.end; k++) { if (cutKey[k + '-' + (k + 1)]) continue; var L = Math.hypot(nodes[k + 1].x - nodes[k].x, nodes[k + 1].y - nodes[k].y); if (L > maxBond) maxBond = L; } });
    for (var i = 0; i < links.length; i++) for (var j = i + 1; j < links.length; j++) {
      var A = links[i], B = links[j];
      if (A.arc || B.arc || A.a === B.a || A.a === B.b || A.b === B.a || A.b === B.b) continue;
      if (segCross([nodes[A.a].x, nodes[A.a].y], [nodes[A.b].x, nodes[A.b].y], [nodes[B.a].x, nodes[B.a].y], [nodes[B.b].x, nodes[B.b].y])) lcross++;
    }

    return {
      ok: true, mode: mode, nodes: nodes, links: links, chains: outChains, cuts: cuts, gaps: gaps, blocks: blocks, rows: rows,
      bbox: bb, warnings: warnings, extArcs: extArcs,
      stats: { n: n, nChains: chains.length, nLinks: links.length, nLost: rl.lost,
               sk: links.filter(function (l) { return l.sk; }).length, pk: links.filter(function (l) { return l.pk; }).length,
               arcs: links.filter(function (l) { return l.arc; }).length, nBlocks: blocks.length,
               closePairs: close, minDist: minD === Infinity ? null : +minD.toFixed(1), maxBond: +maxBond.toFixed(1), linkCrossings: lcross,
               w: Math.round(bb.x1 - bb.x0), h: Math.round(bb.y1 - bb.y0), linearMin: linearMin }
    };
  }

  global.RNA5L = { build: build, STEP: STEP, LINEAR_MIN: LINEAR_MIN, hull: hull, skeleton: skeleton, arrange: arrange };
})(globalThis);
