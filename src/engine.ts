import type { Candle, Direction } from "@tradejs/types";
import type { NoiseConfig } from "./config.js";

export const BAR = 900_000;
export const DAY = 96 * BAR;
const LOOKBACK = 14;
const RANGE_BARS = 20;
export type Bar = Pick<Candle, "timestamp" | "open" | "high" | "low" | "close">;
type Levels = { upper: number; lower: number };
interface Session {
  day: number;
  open: number;
  high: number;
  low: number;
  closes: number[];
}
export interface NoiseSignal extends Levels {
  direction: Direction;
  time: number;
  day: number;
  open: number;
  close: number;
  previousClose: number;
  previousLevels: Levels;
}
export interface NoiseState {
  latest: number | null;
  session: Session | null;
  completed: Session[];
  recent: Bar[];
  previousLevels: Levels | null;
  attempted: boolean;
}
export const initialState = (): NoiseState => ({
  latest: null,
  session: null,
  completed: [],
  recent: [],
  previousLevels: null,
  attempted: false,
});

function levels(
  s: NoiseState,
  mode: NoiseConfig["BAND_MODE"],
  slot: number,
): Levels {
  const open = s.session!.open;
  if (mode === "rolling-range") {
    // recent ends immediately before the confirming half hour.
    const bars = s.recent.slice(-RANGE_BARS - 1, -1);
    return {
      upper: Math.max(...bars.map((b) => b.high)),
      lower: Math.min(...bars.map((b) => b.low)),
    };
  }
  const days = s.completed;
  let sum = 0;
  for (let i = 1; i < days.length; i++) {
    const d = days[i];
    if (mode === "time-of-day")
      sum += Math.abs(d.closes[slot - 1] / d.open - 1);
    else {
      const prev = days[i - 1].closes[47];
      sum += Math.max(
        d.high - d.low,
        Math.abs(d.high - prev),
        Math.abs(d.low - prev),
      );
    }
  }
  const width = (sum / LOOKBACK) * (mode === "time-of-day" ? open : 0.25);
  return { upper: open + width, lower: open - width };
}

export function onClosedBar(
  s: NoiseState,
  c: NoiseConfig,
  b: Bar,
): NoiseSignal | null {
  const t = b.timestamp;
  if (!Number.isSafeInteger(t) || t % BAR !== 0)
    throw Error("Expected an aligned M15 timestamp");
  if (s.latest !== null && t <= s.latest) return null;
  const valid =
    [b.open, b.high, b.low, b.close].every(Number.isFinite) &&
    b.low > 0 &&
    b.low <= Math.min(b.open, b.close) &&
    b.high >= Math.max(b.open, b.close);
  if (!valid || (s.latest !== null && t !== s.latest + BAR))
    Object.assign(s, initialState());
  s.latest = t;
  if (!valid) return null;
  const day = Math.floor(t / DAY) * DAY;
  if (t === day) {
    s.session = { day, open: b.open, high: b.high, low: b.low, closes: [] };
    s.previousLevels = null;
    s.attempted = false;
  }
  const d = s.session;
  if (!d) return null;
  d.high = Math.max(d.high, b.high);
  d.low = Math.min(d.low, b.low);
  const time = t + BAR;
  const slot = (time - day) / (2 * BAR);
  let signal: NoiseSignal | null = null;
  if (Number.isInteger(slot)) {
    const previousClose = d.closes.at(-1) ?? d.open;
    d.closes.push(b.close);
    if (slot < 48 && s.completed.length === LOOKBACK + 1 && !s.attempted) {
      const band = levels(s, c.BAND_MODE, slot);
      const prev = s.previousLevels ?? band;
      const direction =
        c.LONG.enable &&
        previousClose <= Math.min(prev.upper, band.upper) &&
        b.close > band.upper
          ? "LONG"
          : c.SHORT.enable &&
              previousClose >= Math.max(prev.lower, band.lower) &&
              b.close < band.lower
            ? "SHORT"
            : null;
      s.previousLevels = band;
      if (direction) {
        s.attempted = true;
        signal = {
          direction,
          time,
          day,
          open: d.open,
          close: b.close,
          previousClose,
          previousLevels: prev,
          ...band,
        };
      }
    }
    if (slot === 48) {
      s.completed.push(d);
      if (s.completed.length > LOOKBACK + 1) s.completed.shift();
      s.session = null;
    }
  }
  s.recent.push({
    timestamp: t,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
  });
  if (s.recent.length > RANGE_BARS + 1) s.recent.shift();
  return signal;
}
