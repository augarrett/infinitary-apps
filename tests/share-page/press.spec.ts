import {
  type Browser,
  expect,
  type FrameLocator,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { envelope, open, option, share } from "./helpers";

/**
 * INF-18443: a press on a shared card's option picked nothing when another person's note arrived between the press and
 * its release. The rule comes from that task's ask that a person's vote is never lost this way: a press let go where
 * it went down acts exactly once, whatever other people send meanwhile. Each kind of thing on the page that votes is
 * pressed while each kind of thing that draws it again or moves it arrives. Acting twice would show as a second
 * message, which takes a counted vote back.
 */

/** A question asked as a select, whose options the page draws as buttons. */
const SELECT = `<label>Where does the list live? <select name="place"><option value="wiki">The wiki</option><option value="board">The team's board</option></select></label>`;

type Second = {
  page: Page;
  frame: FrameLocator;
  /** Each vote sent and each one taken back, in order. */
  sent: string[];
};
type Pressed = {
  sends: "vote" | "unvote";
  at: (second: Second) => Promise<Locator>;
  /** What stands picked once the service answered the press, and how many of them. */
  picked: (second: Second) => [Locator, number];
};

/** The second person's picks in the question holding an option. */
const picks = (frame: FrameLocator, name: string) =>
  frame.locator(`fieldset:has(input[name="${name}"]) [data-inf-vote-mine]`);

/** Votes for Fiction in the question that takes several answers, so its counts and its line's buttons show. */
async function votedOnce({ frame, sent }: Second): Promise<void> {
  await (await option(frame, "kinds", "fiction")).click();
  await expect(
    frame.locator('[data-inf-vote-act="unvote"][data-inf-vote-name="kinds"]'),
  ).toBeVisible();
  expect(sent.splice(0)).toEqual(["vote"]);
}

const PRESSED: Record<string, Pressed> = {
  "a chart's mark": {
    sends: "vote",
    at: ({ frame }) => option(frame, "pace", "weekly"),
    picked: ({ frame }) => [picks(frame, "pace"), 1],
  },
  "an option's row": {
    sends: "vote",
    at: ({ frame }) => option(frame, "meet", "call"),
    picked: ({ frame }) => [picks(frame, "meet"), 1],
  },
  "a select's option": {
    sends: "vote",
    at: async ({ frame }) => frame.locator('[data-inf-vote-option="board"]'),
    picked: ({ frame }) => [frame.locator('[data-inf-vote-option="board"][data-inf-vote-mine]'), 1],
  },
  "a count beside an option": {
    sends: "vote",
    at: async (second) => {
      await votedOnce(second);
      return (await option(second.frame, "kinds", "work")).locator("[data-inf-vote-count]");
    },
    picked: ({ frame }) => [picks(frame, "kinds"), 2],
  },
  "Take it back": {
    sends: "unvote",
    at: async (second) => {
      await votedOnce(second);
      return second.frame.locator('[data-inf-vote-act="unvote"][data-inf-vote-name="kinds"]');
    },
    picked: ({ frame }) => [picks(frame, "kinds"), 0],
  },
  "a card's button": {
    sends: "vote",
    at: async ({ page }) => page.getByRole("button", { name: "Approve and build" }),
    picked: ({ page }) => [page.locator('.choice[aria-pressed="true"]'), 1],
  },
};

type Arrival = {
  send: (page: Page, frame: FrameLocator) => Promise<void>;
  drawn: (second: Second) => Promise<void>;
};
const ARRIVALS: Record<string, Arrival> = {
  "the first note": {
    send: async (page) => {
      await page.getByRole("textbox", { name: "Your note" }).fill("Monthly gives time to read.");
      await page.getByRole("button", { name: "Post" }).click();
      await expect(page.locator(".note")).toHaveCount(1);
    },
    drawn: ({ page }) =>
      expect(page.locator("article.card")).toHaveAttribute("data-thread", "open"),
  },
  "a vote": {
    send: async (_page, frame) => {
      await (await option(frame, "pace", "monthly")).click();
      await expect(frame.locator("[data-inf-vote-under]").first()).toContainText("counts.");
    },
    // The second person's own vote on this question, once sent, says so in place of the count alone.
    drawn: ({ frame }) =>
      expect(frame.locator("[data-inf-vote-under]").first()).toHaveText(
        /^(1 vote so far|Your vote counts)\./,
      ),
  },
};

async function two(browser: Browser, width: "regular" | "full") {
  const card = envelope(0);
  const shared = await share({ ...card, width, html: `${card.html}${SELECT}` });
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const [first, page] = await Promise.all([contexts[0].newPage(), contexts[1].newPage()]);
  const sent: string[] = [];
  page.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => {
      const kind = /^\{"t":"(vote|unvote)"/.exec(String(payload))?.[1];
      if (kind) sent.push(kind);
    }),
  );
  const [other, frame] = await Promise.all([open(first, shared.url), open(page, shared.url)]);
  await expect(frame.locator("[data-inf-vote-under]").first()).toBeVisible();
  return {
    first: { page: first, frame: other },
    second: { page, frame, sent },
    close: () => Promise.all(contexts.map((context) => context.close())),
  };
}

/** Puts the mouse on the middle of what is pressed and presses, holding the button down. */
async function pressDown(page: Page, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error("nothing to press");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
}

for (const width of ["regular", "full"] as const)
  for (const [name, { sends, at, picked }] of Object.entries(PRESSED))
    test(`a press on ${name} acts once while others write and vote, on a ${width} card`, async ({
      browser,
    }) => {
      for (const { send, drawn } of Object.values(ARRIVALS)) {
        const { first, second, close } = await two(browser, width);
        const target = await at(second);
        await pressDown(second.page, target);
        await send(first.page, first.frame);
        // The page holds what arrives for a press of its own and draws it for one in the card, so only a drawing the
        // card shows is waited for; two frames give a page that does not hold it the time to draw it.
        if (name !== "a card's button") await drawn(second);
        await second.page.evaluate(
          () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
        );
        await second.page.mouse.up();
        const [standing, count] = picked(second);
        await expect(standing).toHaveCount(count);
        expect(second.sent).toEqual([sends]);
        await drawn(second);
        await close();
      }
    });

/** Sliding off an option before letting go is how a person changes their mind; the page moving meanwhile keeps that. */
test("a press slid off its option votes for nothing", async ({ browser }) => {
  const { first, second, close } = await two(browser, "full");
  await pressDown(second.page, await option(second.frame, "pace", "weekly"));
  await ARRIVALS["the first note"]?.send(first.page, first.frame);
  await ARRIVALS["the first note"]?.drawn(second);
  const question = await second.frame.locator("legend").first().boundingBox();
  if (!question) throw new Error("no question");
  await second.page.mouse.move(question.x + 4, question.y + question.height / 2);
  await second.page.mouse.up();
  await (await option(second.frame, "kinds", "essays")).click();
  await expect(picks(second.frame, "kinds")).toHaveCount(1);
  expect(second.sent).toEqual(["vote"]);
  await close();
});
