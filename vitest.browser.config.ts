import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";

import base from "./vitest.config.ts";

/** アプリの画面を描く WebKit で動かすテスト。文書の描き方は Node のテストでは確かめられない。 */
export default defineConfig({
  ...base,
  test: {
    include: ["tests/browser/**/*.browser.tsx"],
    browser: { enabled: true, headless: true, screenshotFailures: false, provider: playwright(), instances: [{ browser: "webkit", viewport: { width: 640, height: 480 } }] },
  },
});
