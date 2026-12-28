import { describe, expect, it } from "vitest";
import { binnedToast, deletionPrompt, trashedToast } from "../../src/utils/deletionPrompt";

describe("deletionPrompt — desktop (files move to the OS Trash)", () => {
  it("does not prompt for a single note", () => {
    expect(deletionPrompt("note", { count: 1, name: "Loose one", isWeb: false })).toBeNull();
  });

  it("asks before a folder, counting its notes and promising to leave other files alone", () => {
    const p = deletionPrompt("folder", { count: 1, name: "Work", isWeb: false });
    expect(p?.title).toBe("Move 1 note to the Trash?");
    expect(p?.message).toContain('"Work"');
    expect(p?.message).toContain("stays exactly where it is");
    // Folders are directories: the emptied one goes, one holding other files stays.
    expect(p?.message).toContain("removed only if nothing is left in it");
    expect(p?.message).not.toMatch(/delete/i);
    expect(p?.confirmLabel).toBe("Move to Trash");
    expect(p?.danger).toBe(false);

    expect(deletionPrompt("folder", { count: 12, name: "Work", isWeb: false })?.title).toBe(
      "Move 12 notes to the Trash?",
    );
  });

  it("does not prompt for a folder with no notes: no note is at stake", () => {
    expect(deletionPrompt("folder", { count: 0, name: "Empty", isWeb: false })).toBeNull();
  });

  it("asks before a bulk selection, counting the notes", () => {
    const p = deletionPrompt("bulk", { count: 2, isWeb: false });
    expect(p?.title).toBe("Move 2 notes to the Trash?");
    expect(p?.message).toContain("restored from the system Trash");
    expect(p?.confirmLabel).toBe("Move to Trash");
    expect(deletionPrompt("bulk", { count: 0, isWeb: false })).toBeNull();
  });

  it("a selection with folders always asks, and counts the notes inside them", () => {
    const ask = (count: number, inside: number, folders: number) =>
      deletionPrompt("bulk", { count, inside, folders, selected: "3 items", isWeb: false });
    // The title counts the rows chosen, the message the notes that go.
    expect(ask(7, 5, 1)?.title).toBe("Delete 3 items?");
    expect(ask(7, 5, 1)?.message).toMatch(
      /^7 notes will move to the system Trash, 5 of them inside the selected folder\. /,
    );
    expect(ask(7, 5, 1)?.message).toContain("stays exactly where it is");
    expect(ask(1, 1, 2)?.message).toMatch(/^1 note inside the selected folders will move/);
    expect(ask(2, 0, 1)?.message).toMatch(/^2 notes will move to the system Trash\. /);
    expect(ask(0, 0, 2)?.message).toMatch(/^There are no notes inside the selected folders\. /);
    const web = deletionPrompt("bulk", { count: 3, inside: 2, folders: 1, isWeb: true });
    expect(web?.message).toContain("permanently deleted, 2 of them");
    expect(web?.danger).toBe(true);
  });

  it("names the trashed note in the toast", () => {
    expect(trashedToast("Loose one")).toBe('"Loose one" moved to the Trash');
    expect(trashedToast("")).toBe('"Untitled" moved to the Trash');
    expect(binnedToast("Old plan")).toBe('"Old plan" moved to Recently Deleted');
  });
});

describe("deletionPrompt — web (permanent)", () => {
  it("asks for every kind, in the danger colour, and says it is permanent", () => {
    for (const [kind, ctx] of [
      ["note", { count: 1, name: "A", isWeb: true }],
      ["folder", { count: 3, name: "Work", isWeb: true }],
      ["bulk", { count: 2, isWeb: true }],
    ] as const) {
      const p = deletionPrompt(kind, ctx);
      expect(p?.danger, kind).toBe(true);
      expect(p?.confirmLabel, kind).toBe("Delete");
      expect(p?.message, kind).toContain("permanently");
    }
    expect(deletionPrompt("note", { count: 1, name: "A", isWeb: true })?.title).toBe(
      "Delete note?",
    );
    expect(deletionPrompt("bulk", { count: 2, isWeb: true })?.title).toBe("Delete 2 notes?");
  });
});

describe("deletionPrompt — phone (notes go to Recently Deleted)", () => {
  const phone = { isWeb: false, isPhone: true };

  it("never promises a system Trash the phone does not have", () => {
    const folder = deletionPrompt("folder", { ...phone, count: 3, name: "Work" });
    const bulk = deletionPrompt("bulk", { ...phone, count: 2 });
    for (const p of [folder, bulk]) {
      expect(p?.title).toMatch(/to Recently Deleted\?$/);
      expect(p?.message).toContain("Recently Deleted for 30 days");
      expect(p?.message).not.toMatch(/Trash/);
      expect(p?.confirmLabel).toBe("Delete");
      expect(p?.danger).toBe(false);
    }
    expect(folder?.message).toContain("stays exactly where it is");
  });

  it("asks only where the desktop asks", () => {
    expect(deletionPrompt("note", { ...phone, count: 1, name: "A" })).toBeNull();
    expect(deletionPrompt("folder", { ...phone, count: 0, name: "Empty" })).toBeNull();
    expect(deletionPrompt("bulk", { ...phone, count: 0 })).toBeNull();
  });
});
