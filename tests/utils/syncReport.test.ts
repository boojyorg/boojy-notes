import { describe, expect, it } from "vitest";
import { createSyncStatus, type SyncStatus } from "../../src/sync/syncStatus";
import { syncReport } from "../../src/utils/syncWords";

const APP = { version: "1.2.3", system: "Windows" };

// Sent to whoever helps, often by a person who doesn't read it first.
describe("the sync details to copy", () => {
  it("says how sync stands by kind and number, and nothing of whose or which notes", () => {
    const status: SyncStatus = {
      ...createSyncStatus().status(),
      state: "problem",
      folder: "Secret folder",
      account: "tester@example.com",
      lastSynced: Date.UTC(2026, 11, 31, 14, 2),
      problems: [
        { kind: "failing", message: "409 /Secret/Diary.md" },
        { kind: "too-large", path: "Secret/Film.mov" },
        { kind: "too-large", path: "Secret/Other.mov" },
        { kind: "all-deleted", count: 3, notes: 2, set: "Secret/Diary.md" },
      ],
      progress: { done: 3, total: 10 },
      unreachable: true,
      kept: [{ path: "Secret/Plan.md", copyPath: "Secret/Plan (Mac version).md" }],
    };
    const said = syncReport(status, APP);
    expect(said.split("\n").slice(0, 6)).toEqual([
      "Boojy Notes 1.2.3, Windows",
      "Sync: problem, Dropbox out of reach",
      "Problems: failing, too-large ×2, all-deleted (2 notes and 1 other file)",
      "Last synced: 2026-12-31T14:02:00.000Z",
      "Progress: 3 of 10",
      "Kept in two versions: 1",
    ]);
    expect(said).not.toMatch(/secret|diary|film|plan|tester|@/i);
  });
});
