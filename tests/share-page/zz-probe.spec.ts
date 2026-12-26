import { expect, type FrameLocator, type Locator, type Page, test } from "@playwright/test";
import { envelope, open, option, share } from "./helpers";

type Two = { a: FrameLocator; b: FrameLocator; one: Page; two: Page };
const note = async ({ one }: Two) => {
  await one.getByPlaceholder("Your note. Everyone with the link sees it.").fill("Monthly gives time to read.");
  await one.getByRole("button", { name: "Post" }).click();
};
const vote = async ({ a }: Two) => { await (await option(a, "meet", "room")).click(); };
const cases: [string, "full" | "regular", (t: Two) => Promise<Locator>, (t: Two) => Promise<void>, number][] = [
  ["mark note full", "full", ({ b }) => option(b, "pace", "weekly"), note, 0.5],
  ["mark note regular", "regular", ({ b }) => option(b, "pace", "weekly"), note, 0.5],
  ["label note full", "full", ({ b }) => option(b, "kinds", "work"), note, 0.5],
  ["label note full far edge", "full", ({ b }) => option(b, "kinds", "work"), note, 0.99],
  ["label note regular", "regular", ({ b }) => option(b, "kinds", "work"), note, 0.5],
  ["mark vote full", "full", ({ b }) => option(b, "pace", "weekly"), vote, 0.5],
  ["count vote full", "full", async ({ b }) => { await (await option(b, "kinds", "fiction")).click(); return b.locator("[data-inf-vote-count]").nth(1); }, vote, 0.5],
  ["take back vote full", "full", async ({ b }) => { await (await option(b, "kinds", "fiction")).click(); return b.locator('[data-inf-vote-act="unvote"]').first(); }, vote, 0.5],
  ["ballot note full", "full", async ({ two }) => two.getByRole("button", { name: "Approve and build" }), note, 0.5],
  ["ballot vote full", "full", async ({ two }) => two.getByRole("button", { name: "Approve and build" }), vote, 0.5],
];
for (const [name, width, at, arrives, along] of cases)
  test(`probe ${name}`, async ({ browser }) => {
    const shared = await share({ ...envelope(0), width });
    const one = await (await browser.newContext()).newPage();
    const two = await (await browser.newContext()).newPage();
    const [a, b] = await Promise.all([open(one, shared.url), open(two, shared.url)]);
    const t = { a, b, one, two };
    await (await option(a, "pace", "monthly")).click();
    await expect(b.locator("[data-inf-vote-under]").first()).toHaveText(/1 vote so far/);
    const mark = await at(t);
    await two.waitForTimeout(400);
    await mark.scrollIntoViewIfNeeded();
    const box = await mark.boundingBox();
    if (!box) throw new Error("no box");
    const watch = () => {
      const log: string[] = [];
      (window as unknown as { log: string[] }).log = log;
      for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "pointercancel"])
        window.addEventListener(type, (event) => {
          const e = event as PointerEvent; const el = e.target as Element;
          log.push(`${type}${e.isTrusted ? "" : "(script)"} ${el.tagName}${[...(el.attributes ?? [])].map((x) => `[${x.name}]`).join("").slice(0, 50)} client ${e.clientX.toFixed()},${e.clientY.toFixed()} screen ${e.screenX.toFixed()},${e.screenY.toFixed()} w ${innerWidth}`);
        }, true);
    };
    await b.locator("body").evaluate(watch);
    await two.evaluate(watch);
    await two.mouse.move(box.x + box.width * along, box.y + box.height / 2);
    await two.mouse.down();
    await arrives(t);
    await two.waitForTimeout(700);
    await two.mouse.up();
    await two.waitForTimeout(1500);
    const read = () => (window as unknown as { log: string[] }).log;
    console.log(`== ${test.info().project.name} ${name}\nframe ${JSON.stringify(await b.locator("body").evaluate(read), null, 1)}\npage ${JSON.stringify(await two.evaluate(read), null, 1)}\nlines ${JSON.stringify(await b.locator("[data-inf-vote-under]").allTextContents())} ballot ${await two.locator(".under").textContent()}`);
  });

for (const [name, at] of [
  ["mark", ({ b }: Two) => option(b, "pace", "weekly")],
  ["row", ({ b }: Two) => option(b, "meet", "call")],
  ["ballot", async ({ two }: Two) => two.getByRole("button", { name: "Approve and build" })],
] as const)
  for (const hold of [60, 400])
    for (const arrives of [note, vote, async () => {}])
      test(`probe touch ${name} hold ${hold} ${arrives === note ? "note" : arrives === vote ? "vote" : "nothing"}`, async ({ browser, browserName }) => {
        test.skip(browserName !== "chromium", "CDP");
        const shared = await share({ ...envelope(0), width: "regular" });
        const one = await (await browser.newContext()).newPage();
        const two = await (await browser.newContext({ hasTouch: true })).newPage();
        const [a, b] = await Promise.all([open(one, shared.url), open(two, shared.url)]);
        const t = { a, b, one, two };
        const mark = await at(t);
        await mark.scrollIntoViewIfNeeded();
        const box = await mark.boundingBox();
        if (!box) throw new Error("no box");
        const cdp = await two.context().newCDPSession(two);
        const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
        const started = Date.now();
        await arrives(t);
        await two.waitForTimeout(Math.max(0, hold - (Date.now() - started)));
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await two.waitForTimeout(1500);
        console.log(`== touch ${test.info().project.name} ${name} ${hold} ${arrives.name || "nothing"} lines ${JSON.stringify(await b.locator("[data-inf-vote-under]").allTextContents())} ballot ${await two.locator(".under").textContent()}`);
      });
