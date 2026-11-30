// Converts EFF's eff_large_wordlist.txt into assets/tools/vendor/eff-large-wordlist.js.
// Usage: node tools/make-eff-wordlist.js <path/to/eff_large_wordlist.txt> <repo root>
// Source: https://www.eff.org/files/2016/07/18/eff_large_wordlist.txt (linked from
// https://www.eff.org/deeplinks/2016/07/new-wordlists-random-passphrases).
const fs = require("fs");
const path = require("path");
const [src, root] = process.argv.slice(2);
if (!src || !root) { console.error("usage: node tools/make-eff-wordlist.js <eff_large_wordlist.txt> <repo root>"); process.exit(2); }

const lines = fs.readFileSync(src, "utf8").replace(/\r/g, "").split("\n").filter((l) => l.trim() !== "");
if (lines.length !== 7776) throw new Error(`expected 7,776 lines, got ${lines.length}`);

// Every dice roll 11111..66666 must appear once, in order.
const rolls = [];
for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) for (let c = 1; c <= 6; c++)
  for (let d = 1; d <= 6; d++) for (let e = 1; e <= 6; e++) rolls.push(`${a}${b}${c}${d}${e}`);

const words = lines.map((line, i) => {
  const m = /^([1-6]{5})\s+(\S+)$/.exec(line);
  if (!m) throw new Error(`line ${i + 1} doesn't look like "<5 dice digits> <word>": ${JSON.stringify(line)}`);
  if (m[1] !== rolls[i]) throw new Error(`line ${i + 1}: expected roll ${rolls[i]}, got ${m[1]}`);
  if (!/^[a-z-]+$/.test(m[2])) throw new Error(`line ${i + 1}: unexpected characters in ${JSON.stringify(m[2])}`);
  return m[2];
});
if (new Set(words).size !== 7776) throw new Error("words are not unique");

const out = "/* EFF Large Wordlist for passphrases (7,776 words), by Joseph Bonneau and the Electronic Frontier\n" +
  "   Foundation, 2016: https://www.eff.org/deeplinks/2016/07/new-wordlists-random-passphrases\n" +
  "   Published on eff.org under a Creative Commons Attribution license (https://www.eff.org/copyright).\n" +
  "   Reformatted for getnoxium.app: the dice numbers are removed; the words and their order are unchanged. */\n" +
  "window.NoxEffWords=" + JSON.stringify(words) + ";\n";
const dest = path.join(root, "assets/tools/vendor/eff-large-wordlist.js");
fs.writeFileSync(dest, out);
console.log(`wrote ${dest}: ${words.length} words, ${out.length} bytes; first ${words[0]}, last ${words[7775]}`);
