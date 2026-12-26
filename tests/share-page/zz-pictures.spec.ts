import { expect, test } from "@playwright/test";
import { envelope, open, option, share } from "./helpers";

for (const [name, at] of [
  ["option", true],
  ["button", false],
] as const)
  for (const colorScheme of ["light", "dark"] as const)
    test(`picture ${name} ${colorScheme}`, async ({ browser }) => {
      const shared = await share(envelope(0));
      const one = await (await browser.newContext()).newPage();
      const two = await (await browser.newContext({ colorScheme, deviceScaleFactor: 2 })).newPage();
      const [a, b] = await Promise.all([open(one, shared.url), open(two, shared.url)]);
      await (await option(a, "pace", "monthly")).click();
      await expect(b.locator("[data-inf-vote-under]").first()).toHaveText(/1 vote so far/);
      const target = at ? await option(b, "pace", "weekly") : two.getByRole("button", { name: "Approve and build" });
      await target.scrollIntoViewIfNeeded();
      const box = await target.boundingBox();
      if (!box) throw new Error("no box");
      await two.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await two.mouse.down();
      await one.getByRole("textbox", { name: "Your name" }).fill("Robin");
      await one.getByPlaceholder("Your note. Everyone with the link sees it.").fill("Monthly gives time to read.");
      await one.getByRole("button", { name: "Post" }).click();
      await expect(one.locator(".note")).toHaveCount(1);
      await two.waitForTimeout(300);
      await two.mouse.up();
      await two.waitForTimeout(2000);
      await two.mouse.move(2, 2);
      await b.locator("legend").first().scrollIntoViewIfNeeded();
      if (at) await b.locator("fieldset").first().evaluate((el) => el.scrollIntoView({ block: "center" }));
      await two.waitForTimeout(500);
      await two.screenshot({ path: `out/share-page-results/${name}-${colorScheme}.png` });
    });
