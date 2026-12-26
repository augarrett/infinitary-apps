import type { ThisMac } from "@shared/devices";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { answerStack } from "./stack";
import { openSize, openWindow } from "./window";

const VIEW: ThisMac = {
  role: "view",
  name: "MacBook Pro",
  address: "192.168.1.20",
  joinedAt: 1,
  contact: "in-reach",
  readOnly: null,
  heardAt: 1,
  caughtUp: 0,
  runsWork: true,
};
test("the PC's notice", async () => {
  const home = subscribed(freshHome());
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:devices:this-mac", {
    ...VIEW,
    workSetup: { state: "blocked", reason: "not-reached" },
  });
  await openSize();
  await openWindow(bridge);
  const notice = () => document.querySelector<HTMLElement>("[data-work-setup-notice]");
  for (const [reason, name] of [
    ["not-reached", "before"],
    ["not-started", "after"],
  ] as const) {
    bridge.push("inf:devices:this-mac", { ...VIEW, workSetup: { state: "blocked", reason } });
    await expect.poll(() => notice()?.getAttribute("data-work-setup-notice")).toBe(reason);
    await expect.poll(() => (notice()?.getBoundingClientRect().height ?? 0) > 20).toBe(true);
    await page.screenshot({
      element: notice() as HTMLElement,
      path: `./lab-shots/notice-${name}.png`,
    });
    await page.screenshot({ path: `./lab-shots/notice-window-${name}.png` });
  }
});
