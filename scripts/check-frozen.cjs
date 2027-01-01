// Run against a local server with the approved release mounted externally.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const root = process.env.REVIEW_URL || "http://127.0.0.1:8016/";
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  let views = 0,
    intervals = 0;
  try {
    const p = await browser.newPage({ viewport: { width: 1360, height: 930 } });
    p.setDefaultTimeout(16000);
    p.on("pageerror", (e) => errors.push(e.message));
    const api = async (path) => {
      const response = await p.request.get(root + "api/v1/" + path);
      assert.equal(response.status(), 200, path);
      return response.json();
    };
    const { items, total } = await api("records?limit=100");
    assert.equal(items.length, total);
    const stats = await api("stats");
    const workers = Number(process.env.QA_SHARDS || 1),
      slot = Number(process.env.QA_SLOT || 0);
    const selected = items.filter((_, i) => i % workers === slot);
    for (const record of selected) {
      for (let i = 0; i <= record.segment_total; i++) {
        const id = record.record_id;
        const url = "?record=" + id + "&segment=" + i;
        const detail = await api("records/" + id + "?segment=" + i);
        await p.goto(root + url);
        await p.waitForFunction(
          () =>
            document.querySelectorAll(".rna-canvas svg,.diagram-warning")
              .length === 2,
        );
        assert.equal(await p.locator(".rna-canvas svg").count(), 2, url);
        assert.equal(
          await p
            .locator(
              ".detail-head:has(> .review-alert + .view-picker) + .structures-section + .alignment + .detail-metadata",
            )
            .count(),
          1,
        );
        assert.equal(
          await p.locator(".evidence-item").count(),
          record.evidence_count,
        );
        // One segment that shows exactly what the whole molecule shows needs no view buttons.
        const content = (d) => JSON.stringify({ ...d, segment_index: 0 });
        const merged =
          record.segment_total === 1 &&
          content(detail) === content(await api("records/" + id + "?segment=" + (1 - i)));
        assert.equal(
          await p.locator(".view-picker button").count(),
          merged ? 0 : record.segment_total + 1,
          url,
        );
        assert.deepEqual(
          await p
            .locator(".rna-canvas svg")
            .evaluateAll((svgs) =>
              svgs.map((el) => [
                el.querySelectorAll(".bond").length,
                el.innerHTML.includes("NaN"),
              ]),
            ),
          detail.states.map((s) => [s.pairs.length, false]),
          url,
        );
        if (
          await p.evaluate(
            () => document.documentElement.scrollWidth > innerWidth + 1,
          )
        )
          errors.push("overflow " + url);
        for (const mode of ["normal", "all"]) {
          const c = detail.comparisons[mode];
          const button = p
            .locator(".tier-tabs button")
            .nth(mode === "normal" ? 0 : 1);
          if ((await button.getAttribute("aria-pressed")) !== "true")
            await button.click();
          await p.waitForFunction(
            () => document.querySelectorAll(".rna-canvas svg").length === 2,
          );
          assert.deepEqual(
            await p.locator(".compare-stats strong").allTextContents(),
            [
              c.gained_pairs.length,
              c.lost_pairs.length,
              c.shared,
              c.display_change_count,
            ].map(String),
            url,
          );
          const result = await p.evaluate(async (regions) => {
            const expected = new Map();
            for (const r of regions) {
              const sig =
                [r.start, r.end, ...r.fates].join("/") +
                (/^copy\d+$/.test(r.role) ? "" : r.role);
              if (!expected.has(sig)) expected.set(sig, []);
              r.fates.forEach((_, i) =>
                expected.get(sig).push(r.role + ":" + (r.start + i)),
              );
            }
            const buttons = document.querySelectorAll(".regions button");
            const groups = [...expected.values()];
            if (buttons.length !== groups.length)
              return ["count", buttons.length, groups.length];
            for (let j = 0; j < buttons.length; j++) {
              buttons[j].click();
              await new Promise((r) => setTimeout(r, 0));
              for (const svg of document.querySelectorAll(".rna-canvas svg")) {
                const targets = [...svg.querySelectorAll("g.focus-base")];
                if (
                  targets
                    .map((n) => n.dataset.key)
                    .sort()
                    .join() !== groups[j].sort().join()
                )
                  return ["keys", j];
                const box = svg.getBoundingClientRect();
                if (
                  targets.some((n) => {
                    const b = n.querySelector(".node").getBoundingClientRect();
                    return (
                      b.x < box.x - 1 ||
                      b.y < box.y - 1 ||
                      b.right > box.right + 1 ||
                      b.bottom > box.bottom + 1
                    );
                  })
                )
                  return ["clipped", j];
              }
            }
            return [];
          }, detail.comparisons.normal.regions); // the diagrams always show normal pairs
          if (result.length) errors.push([id, i, mode, result]);
          intervals += detail.comparisons.normal.regions.length;
        }
        views++;
        if (views % 10 === 0)
          console.log({ views, intervals, errors: errors.slice(0, 4) });
      }
    }
    assert.equal(
      views,
      selected.reduce((n, r) => n + r.segment_total + 1, 0),
    );
    if (workers === 1) assert.equal(views, total + stats.segments);
    await p.goto(root);
    await p.waitForSelector(".feature-card");
    const multi = items.find((r) => r.segment_total > 1);
    await p.fill("#home-search", multi.record_id);
    await p.click(".hero-search button");
    await p.locator(".record-link").click();
    await p.locator(".view-picker button").nth(2).click();
    await p.waitForSelector(
      '.view-picker button:nth-child(3)[aria-pressed="true"]',
    );
    await p.goBack();
    await p.waitForSelector(
      '.view-picker button:nth-child(2)[aria-pressed="true"]',
    );
    await p.getByText("← Back to records").click();
    await p.waitForSelector(".record-link");
    assert.equal(await p.locator(".record-link").count(), 1);
    await p.setViewportSize({ width: 390, height: 844 });
    for (const [url, sel] of [
      ["", ".hero"],
      ["?view=statistics", ".chart-grid"],
      ["?view=publications", ".publication-list"],
      ["?view=download", ".download-grid"],
      ["?view=help", ".help-page"],
      ["?view=browse", ".record-link"],
      ["?record=" + multi.record_id, ".rna-canvas svg"],
    ]) {
      await p.goto(root + url);
      await p.waitForSelector(sel);
      if (
        await p.evaluate(
          () => document.documentElement.scrollWidth > innerWidth + 1,
        )
      )
        errors.push("mobile overflow " + url);
    }
    console.log({ views, intervals, errors: errors.slice(0, 8) });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
