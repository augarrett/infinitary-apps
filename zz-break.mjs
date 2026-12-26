import { readFileSync, writeFileSync } from "node:fs";
const vote = "src/shared/plugins/frameVoteScript.ts", hold = "src/share-page/pressHold.ts";
const breaks = {
  none: [],
  "card presses are not kept": [vote, '}${author ? "" : PRESS_KEPT}', "}"],
  "the page draws during a press": [hold, "return () => over;", "return () => (over, Promise.resolve());"],
  "the browser's own click is not dropped": [vote, "if (!clicked || !event.isTrusted) return;", "return;"],
  "a slide off still counts": [vote, "if (x < was.box.left || x > was.box.right || y < was.box.top || y > was.box.bottom) return;", ""],
};
const [file, from, to] = breaks[process.argv[2]] ?? process.exit(1);
if (file) {
  const text = readFileSync(file, "utf8");
  if (text.split(from).length !== 2) throw new Error("nothing to break");
  writeFileSync(file, text.replace(from, () => to));
}
console.log(`break: ${process.argv[2]}`);
