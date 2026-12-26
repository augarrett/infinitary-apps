import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { MAC_ONLY_TAG } from "./tags";

/**
 * A diagnostic for one disposable GitHub Mac, never for main: it restarts
 * that Mac's own file change service (fseventsd), holds the new copy unready
 * for a fixed time, and times how long each way of watching a folder holds
 * the main thread.
 */
const HOLD_S = 8;
const lab = resolve("tests/e2e/fseventsd-lab");
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const pids = () => {
  try {
    return execFileSync("/usr/bin/pgrep", ["-x", "fseventsd"], { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
};
const clock = () => new Date().toISOString().slice(11, 23);

async function restartHeld(say: (line: string) => void): Promise<void> {
  const old = pids();
  say(`${clock()} ending fseventsd ${old}`);
  execFileSync("/usr/bin/sudo", ["-n", "/bin/kill", "-TERM", old]);
  let fresh = "";
  for (let n = 0; n < 4000 && (!fresh || fresh === old); n++) fresh = pids();
  execFileSync("/usr/bin/sudo", ["-n", "/bin/kill", "-STOP", fresh]);
  say(`${clock()} new fseventsd ${fresh} held`);
  await sleep(HOLD_S * 1000);
  execFileSync("/usr/bin/sudo", ["-n", "/bin/kill", "-CONT", fresh]);
  say(`${clock()} new fseventsd ${fresh} let go`);
}

test.beforeEach(() => {
  test.skip(
    process.platform !== "darwin" || process.env.RUNNER_ENVIRONMENT !== "github-hosted",
    "restarts this Mac's file change service, so it runs only on a disposable GitHub Mac",
  );
  test.setTimeout(240_000);
});
test.describe.configure({ mode: "serial" });

/** Each thread a native sample found registering with the service, or waiting for one that is. */
const registering = (stack: string): string => {
  if (!existsSync(stack)) return "no native sample";
  const threads = readFileSync(stack, "utf8")
    .split(/\n(?= {4}\d+ Thread_)/)
    .slice(1);
  const kept = threads.filter((one) =>
    /register_with_server|server_gone|f2d_|CFMachPortChecker|FSEventStream/.test(one),
  );
  const short = (one: string) =>
    [
      one.split("\n")[0],
      ...one
        .split("\n")
        .filter((line) =>
          /register_with|server_gone|f2d_|CFMachPort|FSEventStream|main_queue|CFRunLoopRun|uv_|dispatch_/.test(
            line,
          ),
        ),
    ]
      .slice(0, 24)
      .join("\n");
  return `registering threads ${kept.length} of ${threads.length}\n${kept.map(short).join("\n")}\nthe main thread ends in\n${(
    threads.find((one) => one.includes("com.apple.main-thread")) ?? ""
  )
    .split("\n")
    .filter((line) => /\(in (libsystem_kernel|FSEvents|CoreFoundation|libdispatch)/.test(line))
    .slice(0, 16)
    .join("\n")}`;
};

const shot = (name: string, text: string) => {
  console.log(`\n===== ${name}\n${text}`);
  mkdirSync(resolve("playwright-report/fseventsd"), { recursive: true });
  appendFileSync(resolve("playwright-report/fseventsd", `${name}.txt`), `${text}\n`);
};

for (const mode of ["none", "main", "worker", "child", "helper"])
  test(`lab: ${mode}`, { tag: MAC_ONLY_TAG }, async () => {
    const dir = scratchDir("fseventsd-lab-");
    const watched = join(dir, "watched");
    mkdirSync(join(watched, "deep/er"), { recursive: true });
    const out = join(dir, "out.jsonl");
    writeFileSync(out, "");
    const helper = join(dir, "helper");
    execFileSync("/usr/bin/xcrun", [
      "clang",
      "-O2",
      "-framework",
      "CoreServices",
      "-o",
      helper,
      join(lab, "helper.c"),
    ]);
    const electron = createRequire(import.meta.url)("electron") as unknown as string;
    const lines: string[] = [
      execFileSync("/usr/bin/sw_vers", { encoding: "utf8" }).replaceAll("\n", " "),
    ];
    const app = spawn(electron, [join(lab, "main.cjs"), mode, watched, out, String(HOLD_S + 10)], {
      env: { ...process.env, HELPER: helper },
      stdio: "ignore",
    });
    const ended = new Promise((done) => app.on("exit", done));
    await expect.poll(() => readFileSync(out, "utf8"), { timeout: 30_000 }).toContain("ready");
    await sleep(3000);
    writeFileSync(join(watched, "before"), "a");
    await sleep(1000);
    const restarted = restartHeld((line) => lines.push(line));
    await sleep(3000);
    writeFileSync(join(watched, "deep/er/during"), "b");
    const stack = join(dir, "stack.txt");
    await new Promise((done) =>
      spawn("/usr/bin/sample", [String(app.pid), "1", "-file", stack], { stdio: "ignore" }).on(
        "exit",
        done,
      ),
    );
    await restarted;
    await sleep(3000);
    writeFileSync(join(watched, "deep/after"), "c");
    await ended;
    lines.push(readFileSync(out, "utf8"));
    if (existsSync(stack))
      lines.push(readFileSync(stack, "utf8").split("\n").slice(0, 60).join("\n"));
    shot(`lab-${mode}`, lines.join("\n"));
    expect(readFileSync(out, "utf8")).toContain('"done"');
  });

test("the app through a restart", { tag: MAC_ONLY_TAG }, async () => {
  const { app, page, close } = await launchApp();
  try {
    await sleep(8000);
    const pid = app.process().pid;
    await app.evaluate(() => {
      const kept = { last: performance.now(), gaps: [] as { at: string; ms: number }[] };
      (globalThis as unknown as { labGaps: typeof kept }).labGaps = kept;
      setInterval(() => {
        const now = performance.now();
        if (now - kept.last > 250)
          kept.gaps.push({
            at: new Date().toISOString().slice(11, 23),
            ms: Math.round(now - kept.last),
          });
        kept.last = now;
      }, 10);
    });
    const lines: string[] = [];
    // The window's own ask of the main process, as a click that needs it makes one.
    const asks = page.evaluate(
      async (ms) => {
        const slow: { at: string; ms: number }[] = [];
        let answered = 0;
        const until = performance.now() + ms;
        while (performance.now() < until) {
          const from = performance.now();
          const at = new Date().toISOString().slice(11, 23);
          await window.infinitary.app.healthcheck();
          answered++;
          const took = Math.round(performance.now() - from);
          if (took > 250) slow.push({ at, ms: took });
          await new Promise((done) => setTimeout(done, 100));
        }
        return { answered, slow };
      },
      (HOLD_S + 8) * 1000,
    );
    await sleep(1000);
    const restarted = restartHeld((line) => lines.push(line));
    await sleep(3000);
    const stack = join(scratchDir("fseventsd-lab-"), "stack.txt");
    await new Promise((done) =>
      spawn("/usr/bin/sample", [String(pid), "1", "-file", stack], { stdio: "ignore" }).on(
        "exit",
        done,
      ),
    );
    await restarted;
    lines.push(`asks ${JSON.stringify(await asks)}`);
    lines.push(
      `gaps ${JSON.stringify(await app.evaluate(() => (globalThis as unknown as { labGaps: { gaps: unknown } }).labGaps.gaps))}`,
    );
    lines.push(registering(stack));
    lines.push(
      `watched here ${JSON.stringify(
        await app.evaluate(() => {
          const report = process.report as unknown as { excludeNetwork: boolean };
          report.excludeNetwork = true;
          type Loop = { type: string; filename?: string; is_active: boolean }[];
          const read = process.report?.getReport() as unknown as {
            libuv: Loop;
            workers?: { libuv: Loop }[];
          };
          const folders = (loop: Loop) =>
            loop.filter((one) => one.type === "fs_event").map((one) => one.filename);
          return {
            main: folders(read.libuv),
            workers: (read.workers ?? []).map((w) => folders(w.libuv)),
          };
        }),
      )}`,
    );
    shot("app", lines.join("\n"));
  } finally {
    await close();
  }
});
