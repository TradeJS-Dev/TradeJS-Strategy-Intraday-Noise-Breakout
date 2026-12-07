import test from "node:test";
import assert from "node:assert/strict";
import {
  BAR,
  DAY,
  initialState,
  onClosedBar,
  defaultConfig,
  parseConfig,
  strategyEntries,
} from "../dist/index.js";
const origin = Date.UTC(2026, 0, 1);
const today = origin + 15 * DAY;
const bar = (t, o = 100, c = o, h = Math.max(o, c), l = Math.min(o, c)) => ({
  timestamp: t,
  open: o,
  high: h,
  low: l,
  close: c,
  volume: 0,
  turnover: 0,
});
function history() {
  return Array.from({ length: 15 * 96 }, (_, i) => {
    const slot = Math.floor((i % 96) / 2),
      d = Math.floor(i / 96);
    // Vary opens and relative moves independently so price-unit averaging is detectable.
    const open = d % 2 ? 200 : 100,
      pct =
        slot === 0
          ? d === 0
            ? 0.8
            : d % 2
              ? 0.03
              : -0.01
          : slot === 1
            ? 0.01
            : 0;
    const close = open * (1 + pct);
    return bar(origin + i * BAR, open, close);
  });
}
const past = history();
function warm(c = defaultConfig, h = past) {
  const s = initialState();
  for (const b of h) onClosedBar(s, c, b);
  return s;
}
function feed(s, c, closes, start = today) {
  return closes.map((x, i) => onClosedBar(s, c, bar(start + i * BAR, 100, x)));
}
test("strict parser enforces interval, execution, mode, direction and guarded risk", () => {
  for (const bad of [
    { INTERVAL: "30" },
    { BAND_MODE: "other" },
    { MAX_LOSS_VALUE: 0 },
    { RISK_FEE_RATE: -1 },
    { BACKTEST_PRICE_MODE: "close" },
    { LONG: { direction: "SHORT" } },
    { BACKTEST_ENTRY_DELAY_BARS: 0 },
  ])
    assert.throws(() => parseConfig(bad));
});
test("14 prior same-slot returns, excluding seed day; fresh half-hour close and symmetry", () => {
  for (const [side, close] of [
    ["LONG", 103],
    ["SHORT", 97],
  ]) {
    const [first, signal] = feed(warm(), defaultConfig, [150, close]);
    assert.equal(first, null);
    assert.equal(signal.direction, side);
    assert.equal(signal.time, today + 2 * BAR);
    assert.ok(Math.abs(signal.upper - 102) < 1e-10);
    assert.ok(Math.abs(signal.lower - 98) < 1e-10);
  }
});
test("flat price cannot trigger a shrinking band; equality and same-side persistence do not trigger", () => {
  const s = warm();
  assert.deepEqual(feed(s, defaultConfig, [100, 101.5, 101.5, 101.5]), [
    null,
    null,
    null,
    null,
  ]);
  assert.equal(
    feed(s, defaultConfig, [101, 102], today + 4 * BAR).at(-1),
    null,
  );
  assert.deepEqual(feed(warm(), defaultConfig, [100, 102]), [null, null]);
});
test("a fresh re-cross may enter once; later reversal cannot re-enter that UTC day", () => {
  const s = warm();
  const signals = feed(
    s,
    defaultConfig,
    [100, 101.5, 101.5, 101.5, 100, 100, 100, 103, 100, 92],
  ).filter(Boolean);
  assert.deepEqual(
    signals.map((x) => x.direction),
    ["LONG"],
  );
});
test("both controls use past-only levels: daily simple ATR includes overnight gaps and range excludes both confirming candles", () => {
  const bars = Array.from({ length: 15 * 96 }, (_, i) =>
    bar(origin + i * BAR, 100, 100, 102, 98),
  );
  for (const [mode, upper, lower] of [
    ["daily-atr", 101, 99],
    ["rolling-range", 102, 98],
  ]) {
    const c = parseConfig({ BAND_MODE: mode });
    const s = warm(c, bars);
    const r = feed(s, c, [160, 103]).at(-1);
    assert.equal(r.upper, upper);
    assert.equal(r.lower, lower);
  }
  const c = parseConfig({ BAND_MODE: "daily-atr" }),
    s = warm(c, past);
  const r = feed(s, c, [100, 160]).at(-1);
  const daily = Array.from({ length: 15 }, (_, i) =>
    past.slice(i * 96, (i + 1) * 96),
  );
  const tr = daily
    .slice(1)
    .map(
      (bars, i) =>
        Math.max(...bars.map((b) => b.high), daily[i][95].close) -
        Math.min(...bars.map((b) => b.low), daily[i][95].close),
    );
  assert.ok(
    Math.abs(r.upper - (100 + tr.reduce((a, b) => a + b) / 56)) < 1e-10,
  );
});
test("missing and invalid bars, missing midnight, full warm-up, duplicate, UTC rollover", () => {
  for (const defect of [
    past.slice(96),
    past.filter((_, i) => i !== 113),
    past.map((b, i) => (i === 150 ? { ...b, open: NaN } : b)),
  ]) {
    for (const mode of ["time-of-day", "rolling-range", "daily-atr"]) {
      const c = parseConfig({ BAND_MODE: mode });
      assert.deepEqual(feed(warm(c, defect), c, [100, 150]), [null, null]);
    }
  }
  const s = warm();
  assert.deepEqual(feed(s, defaultConfig, [110, 150], today + BAR), [
    null,
    null,
  ]);
  const a = warm();
  const first = feed(a, defaultConfig, [100, 105])[1];
  assert.equal(first.direction, "LONG");
  assert.equal(onClosedBar(a, defaultConfig, bar(today + BAR, 100, 80)), null);
  for (let i = 2; i < 96; i++)
    assert.equal(onClosedBar(a, defaultConfig, bar(today + i * BAR)), null);
  assert.equal(
    feed(a, defaultConfig, [100, 90], today + DAY)[1].direction,
    "SHORT",
  );
});
function host() {
  let position = null;
  return {
    api: {
      createStateController: (_k, f) => {
        const s = f();
        return { get: () => s };
      },
      getCurrentPosition: async () => position,
      entry: async (p) => ({ kind: "entry", ...p }),
      skip: (code) => ({ kind: "skip", code }),
      exit: async (p) => ({ kind: "exit", closePlan: {}, ...p }),
    },
    position: (p) => {
      position = p;
    },
  };
}
test("registry core produces identical decisions with a live prefix, a restart preload and future bars in replay", async () => {
  const config = parseConfig({});
  const core = strategyEntries[0].createCore;
  const bars = [
    bar(today),
    bar(today + BAR, 100, 103),
    bar(today + 2 * BAR, 100, 70),
  ];
  const a = host(),
    b = host(),
    c = host(),
    liveData = [...past];
  const live = await core({ config, data: liveData, strategyApi: a.api });
  liveData.push(bars[0]);
  await live(bars[0]);
  liveData.push(bars[1]);
  const signal = await live(bars[1]);
  const replay = await core({
    config,
    data: [...past, ...bars],
    strategyApi: b.api,
  });
  const restart = await core({
    config,
    data: [...past, bars[0]],
    strategyApi: c.api,
  });
  assert.deepEqual(await replay(bars[1]), signal);
  assert.deepEqual(await restart(bars[1]), signal);
  assert.equal(signal.kind, "entry");
  assert.equal(signal.orderPlan.takeProfits.length, 0);
  assert.equal(signal.orderPlan.stopLossDistance, 1.03);
  assert.ok(signal.orderPlan.qty * 1.03 < 10);
  assert.ok(
    signal.figures.lines.every((l) =>
      l.points.every((p) => p.timestamp <= today + 2 * BAR),
    ),
  );
  a.position({ qty: 1, direction: "LONG" });
  assert.equal((await live(bars[2])).kind, "skip");
  const last = bar(today + DAY - BAR, 100, 104);
  const exit = await live(last);
  assert.equal(exit.kind, "exit");
  assert.deepEqual(exit.closePlan, { price: 104, timestamp: today + DAY });
  const d = host();
  d.position({ qty: 1, direction: "SHORT" });
  const recovered = await core({ config, data: [], strategyApi: d.api });
  assert.equal((await recovered(bars[0])).kind, "exit");
});

test("23:30 is the last entry; the 23:45 bar closing at midnight cannot enter", () => {
  for (const [index, count] of [
    [93, 1],
    [95, 0],
  ]) {
    const s = warm();
    const sequence = Array.from({ length: 96 }, (_, i) =>
      i === index ? 110 : 100,
    );
    const signals = feed(s, defaultConfig, sequence).filter(Boolean);
    assert.equal(signals.length, count);
    if (count) assert.equal(signals[0].time, today + DAY - 2 * BAR);
  }
});
test("a missed callback consumes the first attempt from closed history on replay", async () => {
  const h = host();
  const bars = [
    bar(today),
    bar(today + BAR, 100, 103),
    bar(today + 2 * BAR),
    bar(today + 3 * BAR, 100, 95),
  ];
  const data = [...past, bars[0]];
  const core = await strategyEntries[0].createCore({
    config: defaultConfig,
    data,
    strategyApi: h.api,
  });
  await core(bars[0]);
  data.push(...bars.slice(1));
  assert.equal((await core(bars[3])).kind, "skip");
});
