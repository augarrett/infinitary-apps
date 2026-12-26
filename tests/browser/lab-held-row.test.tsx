import type { DeviceView } from "@shared/devices";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { ADDRESSES, LISTED_AT, openDevices, shown } from "./devicesTab";
import { freshHome } from "./freshHome";
import { openWindow } from "./window";

const PC: DeviceView = {
  id: "winpc",
  kind: "mac",
  name: "WINPC",
  system: "windows",
  pairedAt: LISTED_AT - 600_000,
  user: "ada",
  onThisMac: false,
  inReach: false,
  controlling: true,
  tasks: 0,
  runs: ["website"],
};
test("the home's row", async () => {
  const bridge = fakeBridge(await freshHome());
  let device: DeviceView = PC;
  bridge.answer("inf:devices:list", () => [device]);
  bridge.answer("inf:devices:addresses", () => ADDRESSES);
  device = { ...PC, workSetup: { state: "blocked", reason: "not-reached" } };
  await page.viewport(1200, 800);
  await openWindow(bridge);
  await openDevices();
  (await shown('[data-device-select="winpc"]')).click();
  for (const [reason, name] of [
    ["not-reached", "before"],
    ["not-started", "after"],
  ] as const) {
    device = { ...PC, workSetup: { state: "blocked", reason } };
    bridge.push("inf:devices", [device]);
    const strip = () => document.querySelector<HTMLElement>(`[data-device-work-setup="${reason}"]`);
    await expect.poll(() => strip() !== null).toBe(true);
    strip()?.scrollIntoView({ block: "center" });
    await page.screenshot({ path: `./lab-shots/row-window-${name}.png` });
  }
});
