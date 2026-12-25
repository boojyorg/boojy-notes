// TEMPORARY DIAGNOSTIC. Patches a checkout's harness so every test's seeded
// notes have their exact file ids logged, and each launch is traced.
import fs from "node:fs";

const file = process.argv[2];
let text = fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const swap = (from, to) => {
  if (text.split(from).length !== 2) throw new Error(`not found once: ${from}`);
  text = text.replace(from, () => to);
};
swap(
  "  prepare?.(vault);\n",
  `  prepare?.(vault);
  fs.appendFileSync(
    path.join(process.env.DIAG_OUT!, "ids.jsonl"),
    JSON.stringify({
      root: path.basename(root),
      test: base.info().title,
      retry: base.info().retry,
      ids: Object.fromEntries(
        vault
          .list()
          .filter((f) => f.endsWith(".md"))
          .map((f) => [f, String(fs.statSync(vault.file(f), { bigint: true }).ino)]),
      ),
    }) + "\\n",
  );
`,
);
swap(
  "      BOOJY_TEST_USERDATA: userData,\n",
  `      BOOJY_TEST_USERDATA: userData,
      BOOJY_TRACE: path.join(
        process.env.DIAG_OUT!,
        \`trace-\${path.basename(path.dirname(userData))}.log\`,
      ),
`,
);
swap(
  'from "@playwright/test";\n',
  'from "@playwright/test";\nimport { test as base } from "@playwright/test";\n',
);
fs.writeFileSync(file, text);
