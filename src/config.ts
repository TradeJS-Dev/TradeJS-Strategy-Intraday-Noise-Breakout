import { createStrategyConfigParser } from "@tradejs/strategy-kit/config";
import type { StrategyConfig } from "@tradejs/types";

export const STRATEGY_NAME = "IntradayNoiseBreakout";
export type BandMode = "time-of-day" | "daily-atr" | "rolling-range";
export interface NoiseConfig extends StrategyConfig {
  INTERVAL: "15";
  BAND_MODE: BandMode;
  MAX_LOSS_VALUE: number;
  RISK_FEE_RATE: number;
  RISK_SLIPPAGE_BPS: number;
  LONG: { enable: boolean; direction: "LONG"; minRiskRatio: number };
  SHORT: { enable: boolean; direction: "SHORT"; minRiskRatio: number };
}
export const defaultConfig: NoiseConfig = {
  INTERVAL: "15",
  BAND_MODE: "time-of-day",
  ENV: "BACKTEST",
  MAKE_ORDERS: true,
  AI_ENABLED: false,
  ML_ENABLED: false,
  MAX_LOSS_VALUE: 10,
  RISK_FEE_RATE: 0.00055,
  RISK_SLIPPAGE_BPS: 2,
  BACKTEST_ENTRY_DELAY_BARS: 1,
  BACKTEST_EXECUTION_DELAY_MS: 0,
  BACKTEST_PRICE_MODE: "open",
  CLOSE_OPPOSITE_POSITIONS: false,
  LONG: { enable: true, direction: "LONG", minRiskRatio: 0 },
  SHORT: { enable: true, direction: "SHORT", minRiskRatio: 0 },
};
const parse = createStrategyConfigParser({
  strategyName: STRATEGY_NAME,
  defaults: defaultConfig,
});
export function parseConfig(input: unknown): NoiseConfig {
  const c = parse(input);
  const check = (key: string, ok: boolean) => {
    if (!ok) throw Error(STRATEGY_NAME + "." + key + " is invalid");
  };
  check(
    "BAND_MODE",
    ["time-of-day", "daily-atr", "rolling-range"].includes(c.BAND_MODE),
  );
  check("INTERVAL", c.INTERVAL === "15");
  check("BACKTEST_ENTRY_DELAY_BARS", c.BACKTEST_ENTRY_DELAY_BARS === 1);
  check("BACKTEST_EXECUTION_DELAY_MS", c.BACKTEST_EXECUTION_DELAY_MS === 0);
  check("BACKTEST_PRICE_MODE", c.BACKTEST_PRICE_MODE === "open");
  check(
    "MAX_LOSS_VALUE",
    Number.isFinite(c.MAX_LOSS_VALUE) && c.MAX_LOSS_VALUE > 0,
  );
  for (const key of ["RISK_FEE_RATE", "RISK_SLIPPAGE_BPS"] as const)
    check(key, Number.isFinite(c[key]) && c[key] >= 0);
  for (const side of ["LONG", "SHORT"] as const)
    check(side, c[side].direction === side && c[side].minRiskRatio === 0);
  return c;
}
