// Lab: which way of watching folders holds an Electron main thread while fseventsd is away.
// usage: Electron main.js <mode> <dir> <out.jsonl> <seconds>
const fs = require("node:fs"), path = require("node:path");
const { Worker } = require("node:worker_threads");
const { spawn } = require("node:child_process");
const { app } = require("electron");
const [mode, dir, out, seconds] = process.argv.slice(-4);
app.dock?.hide?.();
const say = (o) => fs.appendFileSync(out, JSON.stringify({ at: Date.now(), ...o }) + "\n");
let last = process.hrtime.bigint(), worst = 0, gaps = [];
app.whenReady().then(() => {
  setInterval(() => {
    const now = process.hrtime.bigint(), ms = Number(now - last) / 1e6; last = now;
    if (ms > 250) { gaps.push(Math.round(ms)); say({ gap: Math.round(ms) }); }
    if (ms > worst) worst = ms;
  }, 10);
  const heard = (name) => say({ heard: String(name) });
  if (mode === "main") fs.watch(dir, { recursive: true }, (_e, n) => heard(n));
  if (mode === "worker") new Worker(`const {workerData:d,parentPort:p}=require("node:worker_threads");require("node:fs").watch(d,{recursive:true},(_e,n)=>p.postMessage(String(n)))`, { eval: true, workerData: dir }).on("message", heard);
  if (mode === "child") { const c = spawn(process.execPath, ["-e", `require("node:fs").watch(${JSON.stringify(dir)},{recursive:true},(_e,n)=>console.log(n))`], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } }); c.stdout.on("data", (d) => heard(String(d).trim())); app.on("quit", () => c.kill()); }
  if (mode === "helper") { const c = spawn(process.env.HELPER, [dir]); c.stdout.on("data", (d) => heard(String(d).trim().replaceAll("\0", " "))); app.on("quit", () => c.kill()); }
  say({ ready: mode, pid: process.pid });
  setTimeout(() => { say({ done: mode, worst: Math.round(worst), gaps }); app.exit(0); }, seconds * 1000);
});
