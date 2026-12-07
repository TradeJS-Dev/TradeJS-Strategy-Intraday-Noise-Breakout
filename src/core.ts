import { buildTradeEconomics } from "@tradejs/strategy-kit/risk";
import type { CreateStrategyCore } from "@tradejs/types";
import { STRATEGY_NAME, type NoiseConfig } from "./config.js";
import { BAR, DAY, initialState, onClosedBar } from "./engine.js";
import { buildFigures } from "./figures.js";

export const createCore: CreateStrategyCore<NoiseConfig> = ({
  data,
  config,
  strategyApi: api,
}) => {
  const state = api.createStateController(
    STRATEGY_NAME,
    () => ({ engine: initialState(), exitAt: null as number | null }),
    { sharedReplay: false },
  );
  return async (candle) => {
    const runtime = state.get(),
      s = runtime.engine;
    // A restart, rolling history or delayed fill can skip callbacks. Only consume
    // history strictly before the callback, even when the host supplies a full array.
    if (s.latest === null || candle.timestamp > s.latest + BAR) {
      let lo = 0,
        hi = data.length;
      const after =
        s.latest ?? Math.floor(candle.timestamp / DAY) * DAY - 15 * DAY - 1;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (data[mid].timestamp <= after) lo = mid + 1;
        else hi = mid;
      }
      for (
        let i = lo;
        i < data.length && data[i].timestamp < candle.timestamp;
        i++
      )
        onClosedBar(s, config, data[i]);
    }
    if (s.latest !== null && candle.timestamp <= s.latest)
      return api.skip("NOISE_REPEAT_BAR");
    const signal = onClosedBar(s, config, candle);
    const time = candle.timestamp + BAR;
    const position = await api.getCurrentPosition();
    if (position?.qty) {
      if (runtime.exitAt === null || time >= runtime.exitAt) {
        const decision = await api.exit({
          direction: position.direction,
          code: "NOISE_DAY_EXIT",
        });
        decision.closePlan.timestamp = time;
        decision.closePlan.price = candle.close;
        return decision;
      }
      return api.skip("NOISE_POSITION_OPEN");
    }
    runtime.exitAt = null;
    if (!signal) return api.skip("NOISE_NO_BREAKOUT");
    const distance = signal.close * 0.01;
    const stop =
      signal.close + (signal.direction === "LONG" ? -distance : distance);
    const { lossPerUnit } = buildTradeEconomics({
      entryPrice: signal.close,
      stopLossPrice: stop,
      takeProfitPrice: signal.close,
      feeRate: config.RISK_FEE_RATE,
      slippageBps: config.RISK_SLIPPAGE_BPS,
    });
    runtime.exitAt = signal.day + DAY;
    return api.entry({
      code: "NOISE_BREAKOUT",
      direction: signal.direction,
      signalId: [
        STRATEGY_NAME,
        config.BAND_MODE,
        signal.time,
        signal.direction,
      ].join(":"),
      figures: buildFigures(signal, stop),
      additionalIndicators: { intradayNoise: signal },
      orderPlan: {
        qty: config.MAX_LOSS_VALUE / lossPerUnit,
        stopLossPrice: stop,
        stopLossDistance: distance,
        takeProfits: [],
      },
    });
  };
};
