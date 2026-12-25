// TEMPORARY DIAGNOSTIC. How often a shard's own notes round alike.
import fs from "node:fs";

const rows = fs.readFileSync(process.argv[2], "utf8").trim().split("\n").map(JSON.parse);
let pairs = 0;
let large = 0;
let alike = 0;
rows.forEach((r, n) => {
  const ids = Object.entries(r.ids).map(([f, i]) => [f, BigInt(i)]);
  const reuse = ids.map(([, i]) => Number(i >> 48n));
  for (let a = 0; a < ids.length; a++)
    for (let b = a + 1; b < ids.length; b++) {
      pairs++;
      if (ids[a][1] > 2n ** 53n && ids[b][1] > 2n ** 53n) large++;
      if (ids[a][1] !== ids[b][1] && Number(ids[a][1]) === Number(ids[b][1])) {
        alike++;
        console.log(
          `ALIKE launch ${n}: ${ids[a][0]} / ${ids[b][0]} in "${r.test}" retry ${r.retry} (${r.root})`,
        );
      }
    }
  if (/another note deleted outside/.test(r.test))
    console.log(
      `DELETE-TEST launch ${n} retry ${r.retry}: ${ids.map(([f, i]) => `${f} 0x${i.toString(16)}`).join(", ")}`,
    );
  if (n % 15 === 0) console.log(`launch ${n}: reuse counts ${reuse.join(",")}`);
});
console.log(
  `IDS launches=${rows.length} pairs=${pairs} bothAbove2^53=${large} roundAlike=${alike}`,
);
