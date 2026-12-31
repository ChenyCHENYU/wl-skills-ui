import { defineConfig, devices } from "@playwright/test";
import { consumer, robot } from "./consumer.ts";

if (process.platform === "darwin" && process.env.CODEX_SANDBOX === "seatbelt") {
  throw new Error("当前 macOS 沙箱无法启动浏览器。请通过审批运行 npm run test:visual:contracts，或使用已授权的浏览器工具。");
}

const visualBrowserChannel =
  process.env.WL_UI_BROWSER_CHANNEL ||
  (process.platform === "win32" ? "msedge" : undefined);
const edgeChannel = process.platform === "win32" ? "msedge" : undefined;
const chromeChannel = process.platform === "win32" ? "chrome" : undefined;

export default defineConfig({
  testDir: "./specs",
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  reporter: "line",
  use: {
    baseURL: "http://127.0.0.1:4178",
    colorScheme: "light",
    locale: "zh-CN",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    viewport: { width: 1280, height: 1000 },
  },
  projects: robot ? [{
    name: "robot-chromium",
    testMatch: "**/robot.spec.ts",
    use: { ...devices["Desktop Chrome"], ...(visualBrowserChannel ? { channel: visualBrowserChannel } : {}) },
  }] : [
    {
      name: "enterprise-chromium",
      testIgnore: ["**/robot.spec.ts", "**/browser-compat.spec.ts"],
      use: {
        ...devices["Desktop Chrome"],
        ...(visualBrowserChannel ? { channel: visualBrowserChannel } : {}),
      },
    },
    ...(edgeChannel ? [{
      name: "enterprise-edge-contract",
      testMatch: "**/browser-compat.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        channel: edgeChannel,
      },
    }] : []),
    {
      name: chromeChannel ? "enterprise-chrome-contract" : "chromium-contract",
      testMatch: "**/browser-compat.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        channel: chromeChannel || visualBrowserChannel,
      },
    },
  ],
  webServer: {
    command: "pnpm exec vite --config vite.config.ts",
    url: "http://127.0.0.1:4178",
    reuseExistingServer: !process.env.CI && !consumer,
    env: consumer ? { WL_UI_VISUAL_CONSUMER: consumer } : {},
    timeout: 120_000,
  },
});
