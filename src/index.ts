import { defineStrategyPlugin } from "@tradejs/core/config";
import { STRATEGY_NAME, defaultConfig, parseConfig } from "./config.js";
import { createCore } from "./core.js";
export { STRATEGY_NAME, defaultConfig, parseConfig };
export { initialState, onClosedBar, BAR, DAY } from "./engine.js";
const plugin = defineStrategyPlugin({
  strategyEntries: [
    {
      defaults: defaultConfig,
      parseConfig,
      createCore,
      manifest: {
        name: STRATEGY_NAME,
        entryRuntimeDefaults: {
          ai: { enabled: false },
          ml: { enabled: false },
        },
      },
    },
  ],
});
export const { strategyEntries } = plugin;
export default plugin;
