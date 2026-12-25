/**
 * TEMPORARY DIAGNOSTIC, never merged. "another note deleted outside leaves the
 * caret" (outside-edit-view.spec.ts), run on a pair of files chosen for their
 * ids: `clash`, two exact ids that round to one Number, or `ordinary`, two as
 * large that do not. It records what the files hold and judges nothing.
 */
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { END_OF_LINE, SETTLE_MS, type Vault, launchApp, sleep } from "./harness";

const FILES = { "Essay.md": "First.\n\nSecond.\n", "Other.md": "Other.\n" };
const OUT = process.env.DIAG_OUT as string;
const BUILD = process.env.DIAG_BUILD as string;
const id = (p: string) => fs.statSync(p, { bigint: true }).ino;

function choosePair(vault: Vault, clash: boolean) {
  const pool = path.join(vault.dir, "..", "pool");
  const deadline = Date.now() + 90_000;
  for (let round = 1; Date.now() < deadline; round++) {
    fs.mkdirSync(pool);
    const made = Array.from({ length: 200 }, (_, i) => {
      const p = path.join(pool, `${i}.md`);
      fs.writeFileSync(p, "x");
      return { p, exact: id(p) };
    }).sort((a, b) => (a.exact < b.exact ? -1 : 1));
    const i = made.findIndex((a, k) => {
      const b = made[k + 1];
      if (!b || a.exact < 2n ** 53n || a.exact === b.exact) return false;
      return (Number(a.exact) === Number(b.exact)) === clash;
    });
    if (i >= 0) {
      // A rename keeps a file's id, and so does writing into it in place.
      for (const [k, name] of ["Essay.md", "Other.md"].entries()) {
        fs.rmSync(vault.file(name));
        fs.renameSync(made[i + k].p, vault.file(name));
        fs.writeFileSync(vault.file(name), FILES[name as keyof typeof FILES]);
      }
      fs.rmSync(pool, { recursive: true });
      return round;
    }
    fs.rmSync(pool, { recursive: true });
  }
  throw new Error(`no ${clash ? "clashing" : "ordinary"} pair found`);
}

for (const arm of (process.env.DIAG_ARMS ?? "clash,ordinary").split(",")) {
  for (let run = 0; run < 5; run++) {
    test(`diag ${arm} ${run}`, async () => {
      test.setTimeout(180_000);
      fs.mkdirSync(OUT, { recursive: true });
      process.env.BOOJY_TRACE = path.join(OUT, `trace-${BUILD}-${arm}-${run}.log`);
      let rounds = 0;
      const h = await launchApp(FILES, {
        prepare: (vault) => {
          if (process.platform === "win32") rounds = choosePair(vault, arm === "clash");
        },
      });
      try {
        await h.openNote("Essay");
        await h.page.locator("[data-block-id]").nth(1).click();
        await h.page.keyboard.press(END_OF_LINE);
        await sleep(SETTLE_MS);
        const essay = id(h.vault.file("Essay.md"));
        const other = id(h.vault.file("Other.md"));
        fs.unlinkSync(h.vault.file("Other.md"));
        let rowGone = true;
        await expect(h.page.locator('[role="treeitem"]').filter({ hasText: "Other" }))
          .toHaveCount(0, { timeout: 5_000 })
          .catch(() => {
            rowGone = false;
          });
        await h.page.keyboard.type(" typed");
        await sleep(4000 + SETTLE_MS);
        const files = Object.fromEntries(h.vault.list().map((f) => [f, h.vault.read(f)]));
        const result = {
          build: BUILD,
          arm,
          run,
          rounds,
          essay: `0x${essay.toString(16)}`,
          other: `0x${other.toString(16)}`,
          essayRounded: String(Number(essay)),
          otherRounded: String(Number(other)),
          // Read at the moment of the delete: a pair that is not what the arm
          // asks for makes the run void, never clean.
          valid: essay !== other && (Number(essay) === Number(other)) === (arm === "clash"),
          rowGone,
          files,
        };
        fs.appendFileSync(path.join(OUT, "results.jsonl"), `${JSON.stringify(result)}\n`);
        process.stdout.write(`CLASH-DIAG ${JSON.stringify(result)}\n`);
      } finally {
        await h.close();
        delete process.env.BOOJY_TRACE;
      }
    });
  }
}
