/* RNA 二级结构 2D 布局 · NAView 移植 + 分层配对
 *
 * 算法来源：NAView（Bruccoleri & Heinrich, 1988），逐行移植自 fornac 的
 *   `simpleXyCoordinates`（Apache-2.0，Copyright 2015 Peter Kerpedjiev）。
 *   VARNA / RNAplot / forna 共用同一族实现，不是自研近似算法。
 *
 * 设计约束（与项目数据模型对齐）：
 *   1. 配对身份是 4 元组 (chain_role, ref_pos, chain_role, ref_pos)
 *      —— ref_pos 只在链内唯一，多拷贝结构里 copy1/copy2 会重叠。
 *   2. 主布局只吃「嵌套子集」；假结配对不参与布局，但**必须原样保留**在
 *      pkLinks 里，由调用方画辅助层。绝不静默丢弃。
 *   3. 跨链配对同理：主布局按链分段，跨链对回到 xchainLinks。
 *   4. 未映射残基（ref_pos == null）无法参与 4 元组配对 —— 单态可以按下标画，
 *      但跨态对齐必须禁用，故显式标记。
 *
 * 对外 API：
 *   RNA2D.buildLayout({ residues, pairs, opts }) -> {
 *     ok, layout, arcs, pkLinks, xchainLinks, chains, warnings, stats
 *   }
 *   layout[i] = { i, x, y, chain, refPos, nt, mapped }
 */
(function (global) {
  'use strict';

  var STEP = 15;          // 相邻残基间距，与原实现一致
  var ROW_H = 1;          // 无实际作用，仅保持可读

  // ---------- dot-bracket ----------
  var OPEN = '([{<';
  var CLOSE = { ')': '(', ']': '[', '}': '{', '>': '<' };

  /** 解析 dot-bracket，返回 [{i,j,kind}]（0-based）。允许交叉。 */
  function parseDbn(dbn) {
    var stacks = { '(': [], '[': [], '{': [], '<': [] };
    var out = [];
    for (var k = 0; k < dbn.length; k++) {
      var ch = dbn.charAt(k);
      if (OPEN.indexOf(ch) >= 0) {
        stacks[ch].push(k);
      } else if (CLOSE[ch]) {
        var st = stacks[CLOSE[ch]];
        if (st.length) out.push({ i: st.pop(), j: k, kind: CLOSE[ch] });
      }
    }
    return out;
  }

  /** 区间交叉：i<k<j<l 或 k<i<l<j */
  function crosses(a, b) {
    return (a.i < b.i && b.i < a.j && a.j < b.j) ||
           (b.i < a.i && a.i < b.j && b.j < a.j);
  }

  /**
   * 保留最大嵌套子集：按区间长度升序贪心取不交叉者。
   * 返回 { kept: [{i,j}], dropped: [{i,j}] }
   * dropped 就是假结（以及与其冲突的配对），必须原样返回给调用方。
   */
  function maximalNested(pairs) {
    var sorted = pairs.slice().sort(function (a, b) {
      return (a.j - a.i) - (b.j - b.i);
    });
    var kept = [];
    for (var n = 0; n < sorted.length; n++) {
      var p = sorted[n];
      var ok = true;
      for (var m = 0; m < kept.length; m++) {
        if (crosses(p, kept[m])) { ok = false; break; }
      }
      if (ok) kept.push(p);
    }
    var keptSet = {};
    for (var q = 0; q < kept.length; q++) keptSet[kept[q].i + ':' + kept[q].j] = 1;
    var dropped = [];
    for (var r = 0; r < pairs.length; r++) {
      if (!keptSet[pairs[r].i + ':' + pairs[r].j]) dropped.push(pairs[r]);
    }
    return { kept: kept, dropped: dropped };
  }

  // ---------- NAView ----------
  /**
   * NAView 布局。pt 为 1-based：pt[0]=n，pt[i]=伙伴（0=未配对）。
   * 返回 [{x,y}]（长度 n），相邻残基距离恒为 STEP。
   */
  function naview(n, pt) {
    var c = new Float64Array(n + 8);   // 1-based 角度
    var d90 = Math.PI / 2;

    function loopHandler(start, end) {
      var b = 2, w = 0, unpaired = 0;
      var cap = 3 + 2 * (Math.floor((end - start) / 5) + 8);
      var N = new Int32Array(cap);
      var i = start, t = end + 1;
      while (i !== t) {
        if (i < pt.length && pt[i] && i !== 0) {
          b += 2;
          var a = i, o = pt[i];
          w += 1; if (w < cap) N[w] = a;
          w += 1; if (w < cap) N[w] = o;
          i = o + 1;
          var u = a, s = o, v = 0;
          while (true) {
            a += 1; o -= 1; v += 1;
            if (!(a < pt.length && pt[a] === o && pt[a] > a)) break;
          }
          var l = v - 2;
          if (v >= 2) {
            c[u + 1 + l] += d90;
            c[s - 1 - l] += d90;
            c[u] += d90;
            c[s] += d90;
            if (v > 2) {
              while (l >= 1) {
                c[u + l] = Math.PI;
                c[s - l] = Math.PI;
                l -= 1;
              }
            }
          }
          if (o >= a) loopHandler(a, o);
        } else {
          i += 1; b += 1; unpaired += 1;
        }
      }
      var M = Math.PI * (b - 2) / b;
      w += 1;
      if (w < cap) N[w] = t;
      var mm = start - 1, x = 1;
      while (x <= w) {
        var k = N[x] - mm;
        for (var q = 0; q <= k; q++) {
          var idx = mm + q;
          if (idx >= 0 && idx < c.length) c[idx] += M;
        }
        if (x > w) break;
        mm = (x + 1 <= w) ? N[x + 1] : 0;
        x += 2;
      }
    }

    if (n > 0) loopHandler(0, n + 1);

    var xs = new Float64Array(n), ys = new Float64Array(n);
    var r = 0;
    for (var t2 = 1; t2 < n; t2++) {
      xs[t2] = xs[t2 - 1] + STEP * Math.cos(r);
      ys[t2] = ys[t2 - 1] + STEP * Math.sin(r);
      r += Math.PI - c[t2 + 1];
    }
    var out = [];
    for (var z = 0; z < n; z++) out.push({ x: xs[z], y: ys[z] });
    return out;
  }

  // ---------- 主入口 ----------
  /**
   * @param {Object} o
   *   o.residues  [{chain_id, chain_role, ref_pos, parent_base, label_comp_id, is_mapped}]
   *               **必须已按「链块顺序、链内升序」排好** —— 调用方负责，
   *               因为库里没有显式序列号列，排序规则属于数据层知识。
   *   o.pairs     [{chain_a, ref_pos_a, chain_b, ref_pos_b, tier, lw_class,
   *                 bp_family, is_pseudoknot, is_cross_chain, n_hbonds, nt_a, nt_b}]
   *   o.dist     可选，相邻残基间距（默认 15）
   */
  function buildLayout(o) {
    var residues = (o && o.residues) || [];
    var pairs = (o && o.pairs) || [];
    var n = residues.length;
    var warnings = [];

    if (!n) {
      return { ok: false, layout: [], arcs: [], pkLinks: [], xchainLinks: [],
               chains: [], warnings: ['该状态没有残基数据，无法绘制结构图'],
               stats: { n: 0 } };
    }

    // 索引：(chain_role, ref_pos) -> 数组下标
    // 未映射残基不建索引（ref_pos 为 null），其配对无法定位
    var idxOf = {};
    var keyOf = function (role, pos) { return role + '\u0001' + pos; };
    var unmappedCount = 0;
    for (var i = 0; i < n; i++) {
      var r = residues[i];
      if (r.ref_pos === null || r.ref_pos === undefined) { unmappedCount++; continue; }
      var k = keyOf(r.chain_role, r.ref_pos);
      if (idxOf[k] !== undefined) {
        warnings.push('残基索引冲突：' + r.chain_role + ':' + r.ref_pos +
                      ' 出现多次，仅保留首个（该状态可能有重复映射）');
        continue;
      }
      idxOf[k] = i;
    }

    // 配对分类：同链 formal/extended、跨链、无法定位
    var sameChain = [];      // {i, j, p}
    var xchainLinks = [];    // 跨链，不进主布局
    var lostPairs = [];      // 残基未映射导致无法定位
    var pkFlagged = 0;
    for (var q = 0; q < pairs.length; q++) {
      var p = pairs[q];
      var ia = idxOf[keyOf(p.chain_a, p.ref_pos_a)];
      var ib = idxOf[keyOf(p.chain_b, p.ref_pos_b)];
      if (ia === undefined || ib === undefined) { lostPairs.push(p); continue; }
      if (p.is_pseudoknot) pkFlagged++;
      var isX = p.is_cross_chain || (p.chain_a !== p.chain_b);
      if (isX) {
        xchainLinks.push({ a: ia, b: ib, p: p });
      } else {
        sameChain.push({ i: Math.min(ia, ib), j: Math.max(ia, ib), p: p });
      }
    }

    // 假结判定：显式标志 **或** 几何交叉。
    // 为什么要两条：导入链路曾丢失 is_pseudoknot（staging 338 个 → 库 18 个），
    // 只信标志会漏掉真正的假结；只靠几何又会漏掉跨链假结。
    var nested = maximalNested(sameChain);
    var pkLinks = [];
    var nestedSet = {};
    for (var a1 = 0; a1 < nested.kept.length; a1++) {
      nestedSet[nested.kept[a1].i + ':' + nested.kept[a1].j] = 1;
    }
    for (var a2 = 0; a2 < sameChain.length; a2++) {
      var sp = sameChain[a2];
      var inNest = nestedSet[sp.i + ':' + sp.j] === 1;
      var geoCross = !inNest;
      var flagPk = !!sp.p.is_pseudoknot;
      if (flagPk || geoCross) {
        pkLinks.push({
          a: sp.i, b: sp.j, p: sp.p,
          // 区分「标志说它是假结」与「几何上必然交叉」，两者都要展示
          reason: (flagPk && geoCross) ? 'flag+cross'
                : (flagPk ? 'flag' : 'cross'),
        });
      }
    }

    // 主布局用的配对表（仅嵌套子集，假结已剔除）
    var pt = new Int32Array(n + 2);
    pt[0] = n;
    for (var b1 = 0; b1 < nested.kept.length; b1++) {
      var kp = nested.kept[b1];
      pt[kp.i + 1] = kp.j + 1;
      pt[kp.j + 1] = kp.i + 1;
    }

    var xy = naview(n, pt);

    // 链分段信息（用于着色与分隔线）
    var chains = [];
    var seen = {};
    for (var c1 = 0; c1 < n; c1++) {
      var role = residues[c1].chain_role;
      if (!seen[role]) {
        seen[role] = { role: role, start: c1, count: 0, chain_id: residues[c1].chain_id };
        chains.push(seen[role]);
      }
      seen[role].count++;
    }

    // 组装 layout
    var layout = [];
    for (var d1 = 0; d1 < n; d1++) {
      var rd = residues[d1];
      layout.push({
        i: d1,
        x: xy[d1].x,
        y: xy[d1].y,
        chain: rd.chain_role,
        chainId: rd.chain_id,
        refPos: rd.ref_pos == null ? null : rd.ref_pos,
        nt: rd.parent_base || rd.label_comp_id || 'N',
        ntRaw: rd.label_comp_id || null,
        mapped: rd.ref_pos != null,
      });
    }

    // 弧线（供辅助视图复用）：区分 formal / extended
    var arcs = [];
    for (var e1 = 0; e1 < nested.kept.length; e1++) {
      var k2 = nested.kept[e1];
      arcs.push({ a: k2.i, b: k2.j, p: k2.p, family: k2.p.tier || 'formal', pk: false });
    }
    for (var e2 = 0; e2 < pkLinks.length; e2++) {
      arcs.push({ a: pkLinks[e2].a, b: pkLinks[e2].b, p: pkLinks[e2].p,
                  family: pkLinks[e2].p.tier || 'formal', pk: true });
    }

    if (unmappedCount) {
      warnings.push('该状态有 ' + unmappedCount + ' 个残基没有参考序列坐标（ref_pos 为空），' +
                    '它们可以显示但无法参与跨态对齐');
    }
    if (lostPairs.length) {
      warnings.push(lostPairs.length + ' 对配对因残基未映射而无法定位到图中' +
                    '（数据仍保留，见 lostPairs）');
    }
    if (pkLinks.length && !pkFlagged) {
      warnings.push('该状态存在 ' + pkLinks.length + ' 对几何交叉配对，' +
                    '但数据库未标记 is_pseudoknot —— 已按几何判定为假结并保留');
    }

    return {
      ok: true,
      layout: layout,
      arcs: arcs,
      pkLinks: pkLinks,
      xchainLinks: xchainLinks,
      lostPairs: lostPairs,
      chains: chains,
      warnings: warnings,
      stats: {
        n: n,
        nChains: chains.length,
        nFormalNested: nested.kept.filter(function (x) {
          return (x.p.tier || 'formal') === 'formal';
        }).length,
        nExtendedNested: nested.kept.filter(function (x) {
          return x.p.tier === 'extended';
        }).length,
        nPk: pkLinks.length,
        nXchain: xchainLinks.length,
        nLost: lostPairs.length,
        nUnmapped: unmappedCount,
        pkFlaggedInDb: pkFlagged,
      },
    };
  }

  global.RNA2D = {
    buildLayout: buildLayout,
    parseDbn: parseDbn,
    maximalNested: maximalNested,
    naview: naview,
    STEP: STEP,
  };
})(globalThis);
