import type { StrategyEntryModelFigures } from "@tradejs/types";
import { BAR, type NoiseSignal } from "./engine.js";
export function buildFigures(
  s: NoiseSignal,
  stop: number,
): StrategyEntryModelFigures {
  const from = s.time - 2 * BAR;
  return {
    lines: [
      { id: "utc-open", from: s.day, a: s.open, b: s.open },
      { id: "upper", from, a: s.previousLevels.upper, b: s.upper },
      { id: "lower", from, a: s.previousLevels.lower, b: s.lower },
      { id: "initial-stop-estimate", from, a: stop, b: stop },
    ].map((l) => ({
      id: l.id,
      kind: l.id,
      points: [
        { timestamp: l.from, value: l.a },
        { timestamp: s.time, value: l.b },
      ],
    })),
    points: [
      {
        id: "confirmation",
        kind: s.direction,
        points: [{ timestamp: s.time, value: s.close }],
      },
    ],
  };
}
