import { conflictCopyTitle } from "../utils/conflictCopy";
import { contentHash } from "./contentHash";
import { discover, loadRecord, type Synced, type SyncRecord, saveRecord } from "./syncRecord";
import {
  keyOf,
  LocalFileBlockedError,
  type LocalMove,
  type LocalStore,
  type Remote,
  RemoteConflictError,
  type RemoteFile,
  RemoteFullError,
  RemoteNotFoundError,
  RemoteRefusedError,
  RemoteTooLargeError,
  RemoteUnavailableError,
} from "./types";
import { VAULT_FILES } from "./vaultFiles";

/**
 * One sync pass between the phone's copy of a vault and Dropbox.
 *
 * Every file is judged on three things: what the phone holds, what Dropbox
 * holds, and what both held at the last sync (the record). Contents are
 * compared by hash, so a pass repeated after a crash finds the work already
 * done and records it rather than copying anything twice. The record is saved
 * after every change, never before the change it describes; what such a repeat
 * would find done (a download, a file already the same on both sides) waits
 * for the next save, at most `SAVE_EVERY` files on.
 *
 * When both sides changed a file differently, both versions are kept: the
 * phone's goes up as `Name (Pixel 8a version).md`. An edit beats a delete. The
 * app's own files alone are merged (`reconcileVaultFile`): no one could put them
 * back together from two copies. The phone never deletes a folder in Dropbox:
 * Dropbox cannot make a folder delete conditional, so a file another device just
 * added could go too.
 */

/** A file left alone until a person acts; the rest of the vault syncs meanwhile. */
export type Attention =
  /** Names that differ only in case, which Dropbox takes for one, or in how an accent is spelled. */
  | { kind: "case"; paths: string[] }
  /** Over Dropbox's single-upload limit. */
  | { kind: "too-large"; path: string }
  /** A name or path Dropbox won't take at all. */
  | { kind: "refused"; path: string }
  /** Dropbox has it but won't let it be downloaded; asked for again each pass. */
  | { kind: "unavailable"; path: string }
  /** On the device, but it can't be read, written or moved there now; tried again each pass. */
  | { kind: "blocked"; path: string }
  /** In Dropbox, under a name this device can't give a file: it stays there. */
  | { kind: "unholdable"; path: string }
  /**
   * Dropbox has none of the synced files any more, or has lost most of the
   * notes: `count` files, `notes` of them notes, wait on the phone for an
   * answer. `set` stands for exactly which files, in which version.
   */
  | { kind: "all-deleted"; count: number; notes: number; set: string }
  /** The phone has: the same of files waiting in Dropbox. */
  | { kind: "all-missing"; count: number; notes: number; set: string };

/**
 * The person's answer to `all-deleted` or `all-missing`: copy the files back
 * to the side that lost them, or let them go from the other too. A removal
 * names the `set` it was confirmed for: a pass may have changed what waits
 * while the confirmation was open, and then nothing is removed.
 */
export type HeldAnswer = "keep" | { remove: string };

/** Each question's answer, once given. One question's is never the other's. */
export interface HeldAnswers {
  allDeleted?: HeldAnswer;
  allMissing?: HeldAnswer;
}

/**
 * Fewer synced files than this are removed from the phone unasked: one note
 * deleted is no emptied Dropbox, and Recently Deleted keeps it. The other way
 * there is no such number: even the only synced note is asked about.
 */
export const ASK_BEFORE_REMOVING = 2;

/** This many notes, when they are also more than half of those synced, are never deleted unasked. */
export const ASK_FROM_NOTES = 10;

export interface PassResult {
  /** Something changed while the pass ran, or a condition failed: run another pass. */
  again: boolean;
  attention: Attention[];
  /** What the pass did, one line per change. */
  log: string[];
}

export interface PassDeps extends HeldAnswers {
  local: LocalStore;
  remote: Remote;
  /** What this device's version of a clashing file is named after (`deviceName`). */
  device?: string;
  /** How many of the files that differ are dealt with, said as each one is. */
  onProgress?: (done: number, total: number) => void;
  /**
   * The questions that still wait (`all-deleted`, `all-missing`; none, often),
   * once this pass has taken what was answered and before it does the work.
   */
  onQuestions?: (waiting: Attention[]) => void;
  /** Two versions of a file are kept: `path`, and the phone's own as `copyPath`. */
  onKept?: (path: string, copyPath: string) => void;
  /**
   * Settles once the sign-in is known to be these notes' account. The pass may
   * ask Dropbox what changed meanwhile, but keeps and does nothing until this
   * resolves; rejected, the pass fails with its error, whatever else failed.
   */
  allowed?: Promise<void>;
}

/** Files recorded without a save of their own, before the record is saved for them all. */
export const SAVE_EVERY = 25;

const isNote = (path: string) => path.endsWith(".md");

/** Notes first, then A to Z: a first sync fills the list before the pictures arrive. */
const notesFirst = (a: string, b: string) =>
  Number(!isNote(a)) - Number(!isNote(b)) || (a < b ? -1 : a > b ? 1 : 0);

interface LocalFile {
  path: string;
  hash: string;
}

/** What Finder and Explorer leave in a folder about its looks. */
const SYSTEM_FILE = /(^|\/)(icon\r|desktop\.ini|thumbs\.db)$/i;

/**
 * Dot files and folders (`.DS_Store`, a save's `.~Note.md.tmp`) and the
 * system's own are never synced, but the app's own are, which every device
 * must agree on (`VAULT_FILES`).
 */
export const isIgnored = (path: string) =>
  !VAULT_FILES.has(keyOf(path)) &&
  (SYSTEM_FILE.test(path) || path.split("/").some((part) => part.startsWith(".")));

const decoder = new TextDecoder();

/** `Note (Pixel 8a version).md`, then `…-2.md` and on, until `taken` says no. */
export function clashCopyPath(
  path: string,
  device: string | undefined,
  taken: (key: string) => boolean,
): string {
  const slash = path.lastIndexOf("/");
  const dot = path.lastIndexOf(".");
  const hasExt = dot > slash + 1;
  const stem = conflictCopyTitle(hasExt ? path.slice(0, dot) : path, device);
  const ext = hasExt ? path.slice(dot) : "";
  for (let n = 1; ; n++) {
    const candidate = `${stem}${n === 1 ? "" : `-${n}`}${ext}`;
    if (!taken(keyOf(candidate))) return candidate;
  }
}

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Where a capitals-only rename waits between its two moves: hidden, so no side syncs it. */
export const tempPath = (to: string) => {
  const slash = to.lastIndexOf("/");
  return `${to.slice(0, slash + 1)}.~${to.slice(slash + 1)}.case`;
};

const syncedFrom = (file: RemoteFile, hash: string): Synced => ({
  path: file.path,
  id: file.id,
  rev: file.rev,
  hash,
});

export async function syncPass({
  local,
  remote,
  device,
  onProgress = () => {},
  onQuestions = () => {},
  onKept = () => {},
  allDeleted,
  allMissing,
  allowed,
}: PassDeps) {
  const say = { onProgress, onQuestions, onKept };
  return new Pass(local, remote, device, say, { allDeleted, allMissing }, allowed).run();
}

class Pass {
  private record!: SyncRecord;
  private files = new Map<string, LocalFile>();
  private folders = new Map<string, string>();
  private skip = new Set<string>();
  /** What the app itself renamed since the last pass (`LocalStore.moved`). */
  private moves: LocalMove[] = [];
  /** A rename could not be carried to Dropbox yet: `moves` are kept for the next pass. */
  private moveWaits = false;
  /** What the device has but doesn't follow (`LocalStore.list`), by key. */
  private closed = new Map<string, string>();
  private result: PassResult = { again: false, attention: [], log: [] };
  /** Files recorded since the record was last saved (`saveSoon`). */
  private unsaved = 0;
  /**
   * Dropbox's word that it is full. Nothing more is sent, but the rest goes on:
   * what comes down needs no room there, and a delete makes some. Thrown at
   * the pass's end, so the notes never count as synced.
   */
  private full: RemoteFullError | null = null;

  constructor(
    private local: LocalStore,
    private remote: Remote,
    private device: string | undefined,
    private say: Required<Pick<PassDeps, "onProgress" | "onQuestions" | "onKept">>,
    private answers: HeldAnswers,
    private allowed: Promise<void> = Promise.resolve(),
  ) {}

  async run(): Promise<PassResult> {
    // Told below, where it is awaited.
    this.allowed.catch(() => {});
    let restored: string[] | null = null;
    let scanning: Promise<void> | null = null;
    let found: Awaited<ReturnType<typeof discover>>;
    try {
      this.record = await loadRecord(this.local);
      // The phone's files are read while Dropbox answers: neither waits on the
      // other. Not with a clash or a capitals-only rename left unfinished, whose
      // steps move files the scan must see moved. The scan is only a picture:
      // every write, removal and upload checks the file again
      // (`writeIfUnchanged`, `removeIfUnchanged`, the bytes read at upload), so
      // what the person does after it is the next pass's, as during any pass.
      // The notes put back from Recently Deleted are read first: one listed is
      // one the scan has seen.
      if (!this.record.plan && !this.record.caseMove) {
        restored = await this.local.restored();
        this.moves = await this.local.moved();
        scanning = this.scan();
        scanning.catch(() => {});
      }
      found = await this.discovered();
    } catch (error) {
      // The pass ends with nothing of its own still reading the phone, and the
      // account's refusal is the failure told, whatever else failed first.
      await scanning?.catch(() => {});
      await this.allowed;
      throw error;
    }
    // The new picture of Dropbox and its cursor are saved before anything is
    // acted on, so the changes they describe are never skipped after a crash.
    Object.assign(this.record, found);
    await this.save();
    await this.adoptRestored(restored ?? (await this.local.restored()));
    if (this.record.plan) await this.finishClash();
    if (this.record.caseMove) await this.finishCaseMove();
    if (scanning) await scanning;
    else {
      this.moves = await this.local.moved();
      await this.scan();
    }
    this.leaveClosed();
    this.leaveThere();
    await this.followCaseRenames();
    await this.followRemoteRenames();
    await this.sendLocalRenames();
    if (this.moves.length && !this.moveWaits) await this.local.forgetMoved(this.moves.length);
    const keys = new Set([
      ...this.files.keys(),
      ...Object.keys(this.record.remote),
      ...Object.keys(this.record.synced),
    ]);
    const waiting = await this.heldForAnswer(keys);
    this.say.onQuestions(
      this.result.attention.filter((a) => a.kind === "all-deleted" || a.kind === "all-missing"),
    );
    await this.adoptTimes();
    const order = [...keys]
      .filter(
        (key) =>
          !VAULT_FILES.has(key) && !this.skip.has(key) && !isIgnored(key) && !waiting.has(key),
      )
      .sort(notesFirst);
    // Judged before anything is done: the work changes both pictures.
    const differ = new Set(
      order.filter(
        (key) => (this.files.get(key)?.hash ?? null) !== (this.record.remote[key]?.hash ?? null),
      ),
    );
    let done = 0;
    if (differ.size) this.say.onProgress(0, differ.size);
    for (const key of order) {
      try {
        await this.reconcile(key);
      } catch (error) {
        // One file Dropbox won't take or hand over is held back; the rest still sync.
        const path = this.files.get(key)?.path ?? this.record.remote[key]?.path ?? key;
        if (this.isFull(error)) continue;
        if (!this.heldBack(error, path)) throw error;
      }
      if (differ.has(key)) this.say.onProgress(++done, differ.size);
    }
    // After the notes they name; not while the notes wait for an answer, when
    // nothing here should be read as Dropbox's word on them.
    for (const key of VAULT_FILES.keys()) {
      if (waiting.size || this.skip.has(key)) continue;
      try {
        await this.reconcileVaultFile(key);
      } catch (error) {
        if (!this.isFull(error) && !this.heldBack(error, key)) throw error;
      }
    }
    if (this.unsaved) await this.save();
    await this.reconcileFolders(waiting);
    if (this.full) throw this.full;
    return this.result;
  }

  /**
   * The files one side seems to have lost whole, which wait for an answer
   * while the rest syncs:
   *
   * - **Dropbox holds none of the synced files** (`all-deleted`): its folder
   *   deleted, renamed, moved or emptied there, which the change feed tells
   *   exactly as a person deleting every note.
   * - **The phone holds none of the synced notes** (`all-missing`): its folder
   *   emptied, or removed and made again under its old name, by another app.
   *   Pictures left behind are no sign that the notes were meant to go.
   *
   * Or lost most of: more than half the synced notes, and `ASK_FROM_NOTES` at
   * least. A file moved is not lost (`movedOn`).
   */
  private async heldForAnswer(keys: Set<string>) {
    const { synced, remote } = this.record;
    // The app's own files are no note: left when every note has gone, they
    // must not make it look as if something survived.
    const judged = [...keys].filter(
      (key) => !VAULT_FILES.has(key) && !!synced[key] && !isIgnored(key) && !this.skip.has(key),
    );
    const notes = judged.filter(isNote);
    const movedThere = this.movedOn(
      judged.filter((key) => !remote[key]),
      Object.entries(remote).filter(([key]) => !synced[key]),
    );
    const movedHere = this.movedOn(
      judged.filter((key) => !this.files.has(key)),
      [...this.files].filter(([key]) => !synced[key]),
    );
    const deleted = await this.hold("all-deleted", "held", {
      judged,
      emptied: !judged.some((key) => remote[key]),
      /** Gone from Dropbox, unchanged here: what the ordinary rules remove. */
      doomed: (key) =>
        !remote[key] && !movedThere.has(key) && this.files.get(key)?.hash === synced[key].hash,
      askFrom: ASK_BEFORE_REMOVING,
      answer: this.answers.allDeleted,
    });
    const missing = await this.hold("all-missing", "heldThere", {
      judged,
      emptied: !(notes.length ? notes : judged).some((key) => this.files.has(key)),
      /** Gone from the phone, unchanged in Dropbox: what the ordinary rules delete there. */
      doomed: (key) =>
        !this.files.has(key) && !movedHere.has(key) && remote[key]?.hash === synced[key].hash,
      askFrom: 1,
      answer: this.answers.allMissing,
    });
    return new Set([...deleted, ...missing]);
  }

  /**
   * Of the files `gone` from one side, those it holds elsewhere: a file new to
   * the record with the same contents (or id, in Dropbox) stands for one of
   * them. The rename steps follow most moves; this is for the rest, told as a
   * delete and a new file, or of notes that share their words.
   */
  private movedOn(gone: string[], fresh: [string, { hash: string; id?: string }][]) {
    const ids = new Set(fresh.map(([, file]) => file.id));
    const copies = new Map<string, number>();
    for (const [, { hash }] of fresh) copies.set(hash, (copies.get(hash) ?? 0) + 1);
    const moved = new Set<string>();
    for (const key of gone.sort()) {
      const { id, hash } = this.record.synced[key];
      const left = copies.get(hash) ?? 0;
      if (!left && !ids.has(id)) continue;
      if (left) copies.set(hash, left - 1);
      moved.add(key);
    }
    return moved;
  }

  /**
   * One side's question. It is kept in the record (`field`), since what syncs
   * meanwhile puts files back on the emptied side, and by that alone it would
   * no longer look emptied. A held file stops waiting only when it is no
   * longer `doomed` (edited, or back) or the question is answered; an answer is
   * to the files asked about, never to ones found since, and a removal is
   * taken only if they are the very ones it was confirmed for. Kept, they are
   * forgotten as synced, so they read as new and are copied back; let go, the
   * ordinary rules take them.
   */
  private async hold(
    kind: "all-deleted" | "all-missing",
    field: "held" | "heldThere",
    side: {
      judged: string[];
      emptied: boolean;
      doomed: (key: string) => boolean;
      /** Fewer than this go unasked. */
      askFrom: number;
      answer?: HeldAnswer;
    },
  ) {
    const { synced } = this.record;
    const before = this.record[field] ?? [];
    const gone = side.judged.filter(side.doomed);
    const asked = gone.filter((key) => before.includes(key));
    const given = asked.length ? side.answer : undefined;
    const stale = typeof given === "object" && given.remove !== (await this.setOf(asked));
    const answer = stale ? undefined : given;
    // Judged with those still waiting, and without those just answered for.
    const open = answer ? gone.filter((key) => !asked.includes(key)) : gone;
    const known = side.judged.filter((key) => isNote(key) && !(answer && asked.includes(key)));
    const lost = open.filter(isNote).length;
    const most = lost >= ASK_FROM_NOTES && lost * 2 > known.length;
    const found = side.emptied || most ? gone.filter((key) => !asked.includes(key)) : [];
    if (answer === "keep") {
      for (const key of asked) delete synced[key];
      // Pins begun on an emptied phone join Dropbox's, not replace them.
      if (kind === "all-missing") {
        for (const key of VAULT_FILES.keys()) delete synced[key];
        delete this.record.bases;
      } else {
        // The folders gone from Dropbox go back with them, the empty ones too.
        const { remoteFolders, syncedFolders } = this.record;
        for (const key of Object.keys(syncedFolders)) {
          if (!remoteFolders[key]) delete syncedFolders[key];
        }
      }
    }
    const waiting = [...(answer ? [] : asked), ...found].sort();
    if (!asked.length && waiting.length < side.askFrom) waiting.length = 0;
    if (answer === "keep" || waiting.join("\n") !== before.join("\n")) {
      if (waiting.length) this.record[field] = waiting;
      else delete this.record[field];
      await this.save();
    }
    // First of what is held back: it is the one that stops notes syncing at all.
    if (waiting.length) {
      const set = await this.setOf(waiting);
      const count = waiting.length;
      this.result.attention.unshift({ kind, count, notes: waiting.filter(isNote).length, set });
    }
    return waiting;
  }

  /** One short string for these files as last synced: another file, or another version, is another. */
  private setOf(keys: string[]) {
    const files = [...keys].sort().map((key) => [key, this.record.synced[key].rev]);
    return contentHash(new TextEncoder().encode(JSON.stringify(files)));
  }

  /**
   * What Dropbox holds now, once the sign-in is known to be the right account.
   * The two are asked together only where asking changes nothing in Dropbox: a
   * first listing may make the notes' folder there, so it waits for the account.
   */
  private async discovered() {
    if (!this.record.cursor) await this.allowed;
    const found = await discover(this.remote, this.record);
    await this.allowed;
    return found;
  }

  private save() {
    this.unsaved = 0;
    return saveRecord(this.local, this.record);
  }

  /**
   * For a change a repeated pass would find already made: saved with the
   * next save, or once `SAVE_EVERY` are waiting. The record lists every
   * file, so a save per file made a first sync slower with each one.
   */
  private async saveSoon() {
    if (++this.unsaved >= SAVE_EVERY) await this.save();
  }

  /** Whether the failure is Dropbox being full, which is then kept (`full`). */
  private isFull(error: unknown) {
    if (!(error instanceof RemoteFullError)) return false;
    this.full = error;
    return true;
  }

  /** Holds `path` back if the failure is about that file alone; false for any other. */
  private heldBack(error: unknown, path: string) {
    if (error instanceof RemoteRefusedError) {
      this.result.attention.push({ kind: "refused", path });
    } else if (error instanceof RemoteUnavailableError) {
      this.result.attention.push({ kind: "unavailable", path });
    } else if (error instanceof RemoteTooLargeError) {
      this.result.attention.push({ kind: "too-large", path });
    } else if (error instanceof LocalFileBlockedError) {
      this.result.attention.push({ kind: "blocked", path });
    } else return false;
    return true;
  }

  /**
   * Notes put back from Recently Deleted. One that Dropbox deleted while the
   * record still holds it as synced was binned by a pass that died before
   * recording it: the delete is recorded now, so the restored note reads as
   * new and goes back up, not as unchanged and deleted again. Any other
   * restore the ordinary rules already handle. The store forgets the paths
   * only once the record is saved, so a crash between hands them over again.
   */
  private async adoptRestored(paths: string[]) {
    if (!paths.length) return;
    let changed = false;
    for (const path of paths) {
      const key = keyOf(path);
      if (this.record.synced[key] && !this.record.remote[key]) {
        delete this.record.synced[key];
        changed = true;
      }
    }
    if (changed) await this.save();
    await this.local.forgetRestored(paths);
  }

  /**
   * Where a Dropbox path goes on the phone: its folders as the phone already
   * spells them. Dropbox promises the capitals of a path's last part alone,
   * and on the phone, unlike the Mac, `work` beside `Work` is a second folder.
   */
  private localPath(path: string) {
    const slash = path.lastIndexOf("/");
    if (slash < 0) return path;
    return `${this.localFolder(path.slice(0, slash))}/${path.slice(slash + 1)}`;
  }

  /**
   * A folder, and each above it, as the phone spells it. One new here takes
   * its name from Dropbox's listing of the folder itself, whose last part is
   * the one spelling Dropbox promises: a note listed under it may spell it
   * otherwise, and the folder made after would stand beside the note's.
   */
  private localFolder(path: string) {
    let folder = "";
    for (const part of path.split("/")) {
      const key = keyOf(folder ? `${folder}/${part}` : part);
      const listed = this.record.remoteFolders[key];
      const name = listed ? listed.slice(listed.lastIndexOf("/") + 1) : part;
      folder = this.folders.get(key) ?? (folder ? `${folder}/${name}` : name);
    }
    return folder;
  }

  /**
   * The files both sides hold alike take Dropbox's word on when they were
   * edited: a phone that already had the notes, or died before keeping a
   * download's time, has only the moment each landed.
   */
  private async adoptTimes() {
    if (!this.local.adoptTimes) return;
    const same = [...this.files].flatMap(([key, { path, hash }]) => {
      const there = this.record.remote[key];
      return there?.modified && there.hash === hash ? [{ path, hash, at: there.modified }] : [];
    });
    if (same.length) await this.local.adoptTimes(same);
  }

  /** When the phone's file was edited, to go up with it; an upload never waits on not knowing. */
  private async editedAt(path: string, bytes: Uint8Array) {
    return (await this.local.editedAt?.(path, bytes).catch(() => null)) ?? undefined;
  }

  private note(line: string) {
    this.result.log.push(line);
  }

  /**
   * The phone's files, hashed. Two names that differ only in case cannot both
   * sync: their key is skipped, so no step reads it as missing (a rename) either.
   */
  private async scan() {
    this.files.clear();
    this.folders.clear();
    const { files, folders, closed = [] } = await this.local.list();
    this.closed = new Map(closed.map((path) => [keyOf(path), path]));
    const byKey = new Map<string, string[]>();
    for (const path of files) {
      if (isIgnored(path)) continue;
      const key = keyOf(path);
      byKey.set(key, [...(byKey.get(key) ?? []), path]);
    }
    for (const [key, paths] of byKey) {
      if (this.skip.has(key)) continue; // set aside by a clash left unfinished
      if (paths.length > 1) {
        this.skip.add(key);
        this.result.attention.push({ kind: "case", paths: paths.sort() });
        continue;
      }
      try {
        const hash = await (this.local.hash?.(paths[0]) ?? this.hashOf(paths[0]));
        if (hash) this.files.set(key, { path: paths[0], hash });
      } catch (error) {
        // There, though unread: left alone on both sides, never taken for deleted.
        if (!this.heldBack(error, paths[0])) throw error;
        this.skip.add(key);
      }
    }
    for (const path of folders) if (!isIgnored(path)) this.folders.set(keyOf(path), path);
  }

  /** The closed path that `key` is, or is under. */
  private closedAt(key: string) {
    if (!this.closed.size) return undefined;
    for (let at = key.length; at > 0; at = key.lastIndexOf("/", at - 1)) {
      const path = this.closed.get(key.slice(0, at));
      if (path) return path;
    }
    return undefined;
  }

  /**
   * What is under a closed path is neither missing here nor to be written
   * through: set aside on both sides, and said where there is something to sync.
   */
  private leaveClosed() {
    if (!this.closed.size) return;
    const met = new Set<string>();
    for (const key of [...Object.keys(this.record.remote), ...Object.keys(this.record.synced)]) {
      const path = this.closedAt(key);
      if (!path || isIgnored(key)) continue;
      this.skip.add(key);
      met.add(path);
    }
    for (const path of met) this.result.attention.push({ kind: "blocked", path });
  }

  /**
   * The files that stay in Dropbox, and are said: those under a name this
   * device can't have, and two whose names differ only in how an accent is
   * spelled. One renamed to such a name keeps its old one here, set aside
   * too, as it is not deleted.
   */
  private leaveThere() {
    const left = new Set<string>();
    const { remote } = this.record;
    for (const [twin, there] of Object.entries(remote)) {
      const key = keyOf(there.path);
      if (twin === key || isIgnored(key)) continue;
      const said = this.skip.has(key);
      for (const k of [key, twin]) {
        this.skip.add(k);
        left.add(remote[k].id);
      }
      const paths = [remote[key].path, there.path];
      if (!said) this.result.attention.push({ kind: "case", paths });
    }
    for (const [key, there] of Object.entries(remote)) {
      if (this.files.has(key) || this.skip.has(key) || isIgnored(key)) continue;
      if (this.local.canHold?.(there.path) ?? true) continue;
      this.skip.add(key);
      left.add(there.id);
      this.result.attention.push({ kind: "unholdable", path: there.path });
    }
    if (!left.size) return;
    for (const [key, synced] of Object.entries(this.record.synced)) {
      if (left.has(synced.id)) this.skip.add(key);
    }
  }

  /** Moves the device's file, or sets it aside (false) while something there holds it. */
  private async renameHere(from: string, to: string, ...keys: string[]) {
    try {
      await this.local.rename(from, to);
      return true;
    } catch (error) {
      if (!this.heldBack(error, from)) throw error;
      for (const key of keys) this.skip.add(key);
      return false;
    }
  }

  /** Where the app's own renames, its folders' too, took a synced note, or null when they took it nowhere. */
  private movedTo(synced: Synced): LocalFile | null {
    let key = keyOf(synced.path);
    for (const { from, to } of this.moves) {
      const was = keyOf(from);
      if (key === was || key.startsWith(`${was}/`)) key = keyOf(to) + key.slice(was.length);
    }
    return key === keyOf(synced.path) ? null : (this.files.get(key) ?? null);
  }

  /**
   * A local file the record's note was renamed to on the phone: the one the
   * app says it renamed it to, whatever has been typed in it since; else (a
   * rename by another app) the only file with no record, nothing in Dropbox at
   * its name, and the record's contents, while no other missing note shares
   * those contents (empty notes all do).
   */
  private renamedHere(synced: Synced): LocalFile | null {
    const told = this.movedTo(synced);
    if (told) {
      const key = keyOf(told.path);
      if (!this.record.synced[key] && !this.record.remote[key]) return told;
    }
    const missing = Object.entries(this.record.synced).filter(
      ([key, s]) => s.hash === synced.hash && !this.files.has(key) && !this.skip.has(key),
    );
    if (missing.length !== 1) return null;
    const twins = [...this.files.entries()].filter(
      ([key, f]) => f.hash === synced.hash && !this.record.synced[key] && !this.record.remote[key],
    );
    return twins.length === 1 ? twins[0][1] : null;
  }

  /**
   * A note whose name changed only in capitals keeps its key, so the other
   * rename steps never see it. The side that changed it is followed; when
   * both did, Dropbox's name wins, as for any rename. Only the name itself is
   * compared: Dropbox promises the capitals of a path's last part alone, and
   * may answer its folders in others. Its change feed may also leave out a
   * rename of capitals alone, so one made elsewhere can wait for a full
   * listing (an expired cursor, a new phone); a rename from Finder arrived.
   */
  private async followCaseRenames() {
    for (const [key, synced] of Object.entries(this.record.synced)) {
      const here = this.files.get(key);
      const there = this.record.remote[key];
      if (!here || !there || there.id !== synced.id || this.skip.has(key)) continue;
      const name = nameOf(there.path);
      // An accent's two spellings are one name: nothing to carry across.
      if (nameOf(here.path).normalize("NFC") === name.normalize("NFC")) continue;
      if (name === nameOf(synced.path)) {
        this.record.caseMove = { id: synced.id, to: here.path };
        await this.save();
        await this.finishCaseMove();
        continue;
      }
      // The phone keeps its own spelling of the folder.
      const to = folderOf(here.path) + name;
      if (!(await this.renameHere(here.path, to, key))) continue;
      this.files.set(key, { ...here, path: to });
      this.record.synced[key] = { ...synced, path: there.path };
      await this.save();
      this.note(`renamed here: ${here.path} → ${to}`);
    }
  }

  /**
   * Carries a capitals-only rename to Dropbox: to the hidden name, then to the
   * new one. Where the file is now (from the listing) says which moves are
   * left, keys compared, as Dropbox may answer a folder in other capitals. A
   * file renamed or deleted meanwhile by another device ends the plan, and the
   * ordinary rules take it from there. Once at the hidden name the plan holds
   * until the file has left it: a note is never left hidden.
   */
  private async finishCaseMove() {
    const plan = this.record.caseMove;
    if (!plan) return;
    const key = keyOf(plan.to);
    const temp = tempPath(plan.to);
    const end = async () => {
      this.record.caseMove = null;
      await this.save();
    };
    const moveTo = async (file: RemoteFile, to: string) => {
      const moved = await this.remote.move(plan.id, to);
      delete this.record.remote[keyOf(file.path)];
      this.record.remote[keyOf(moved.path)] = moved;
      return moved;
    };
    let file = Object.values(this.record.remote).find((f) => f.id === plan.id);
    if (!file || (keyOf(file.path) !== key && keyOf(file.path) !== keyOf(temp))) return end();
    if (keyOf(file.path) === key && nameOf(file.path) !== nameOf(plan.to)) {
      try {
        file = await moveTo(file, temp);
      } catch (error) {
        if (error instanceof RemoteConflictError || error instanceof RemoteNotFoundError) {
          this.result.again = true;
          return end();
        }
        if (this.heldBack(error, plan.to)) return end();
        throw error;
      }
      await this.save();
    }
    if (keyOf(file.path) === keyOf(temp)) {
      try {
        file = await moveTo(file, plan.to);
      } catch (error) {
        if (error instanceof RemoteNotFoundError) {
          // Deleted at the hidden name by another device: nothing is hidden.
          this.result.again = true;
          return end();
        }
        if (!(error instanceof RemoteConflictError)) throw error;
        // Another device took the name meanwhile: both are kept, this one as a
        // conflicted copy, which the phone's note follows as a rename. Any other
        // failure throws with the plan kept, so the next pass tries again.
        const taken = (k: string) =>
          this.files.has(k) || k in this.record.remote || k in this.record.synced;
        file = await moveTo(file, clashCopyPath(plan.to, this.device, taken));
        this.result.again = true;
        this.note(`kept both: ${plan.to} and ${file.path}`);
        this.say.onKept(plan.to, file.path);
        return end();
      }
    }
    const synced = this.record.synced[key];
    if (synced) this.record.synced[key] = { ...synced, path: file.path, rev: file.rev };
    this.note(`renamed in Dropbox: ${plan.to}`);
    return end();
  }

  /** A file Dropbox now holds under another name keeps its id: the phone's copy follows it. */
  private async followRemoteRenames() {
    const byId = new Map(Object.values(this.record.remote).map((f) => [f.id, f]));
    for (const [key, synced] of Object.entries(this.record.synced)) {
      if (this.record.remote[key]?.id === synced.id) continue;
      const moved = byId.get(synced.id);
      const target = moved && keyOf(moved.path);
      if (!moved || !target || target === key || this.record.synced[target]) continue;
      if (this.skip.has(key) || this.skip.has(target)) continue;
      if (this.files.has(target)) {
        // This rename, carried to Dropbox by a pass that ended before the record said so.
        const told = this.files.has(key) ? null : this.movedTo(synced);
        if (!told || keyOf(told.path) !== target) continue;
        this.record.synced[target] = { ...synced, path: moved.path };
        delete this.record.synced[key];
        await this.save();
        continue;
      }
      // Renamed on the phone too: Dropbox's name wins, the contents are the same.
      const here = this.files.get(key) ?? this.renamedHere(synced);
      if (here) {
        const to = this.localPath(moved.path);
        if (!(await this.renameHere(here.path, to, key, target, keyOf(here.path)))) continue;
        this.files.delete(keyOf(here.path));
        this.files.set(target, { path: to, hash: here.hash });
      }
      this.record.synced[target] = { ...synced, path: moved.path };
      delete this.record.synced[key];
      // One waiting for an answer waits under its new name.
      const { heldThere } = this.record;
      if (heldThere) this.record.heldThere = heldThere.map((k) => (k === key ? target : k));
      await this.save();
      this.note(`renamed here: ${synced.path} → ${moved.path}`);
    }
  }

  /** A note renamed on the phone is moved in Dropbox, so the Mac sees a rename, not a new note. */
  private async sendLocalRenames() {
    for (const [key, synced] of Object.entries(this.record.synced)) {
      if (this.files.has(key) || this.skip.has(key)) continue;
      const there = this.record.remote[key];
      if (!there || there.id !== synced.id) continue;
      const here = this.renamedHere(synced);
      if (!here) continue;
      let file: RemoteFile;
      try {
        file = await this.remote.move(there.id, here.path);
      } catch (error) {
        if (this.heldBack(error, here.path)) {
          // Both names wait for a name Dropbox takes: the old one is no delete.
          this.skip.add(key);
          this.skip.add(keyOf(here.path));
          this.moveWaits = true;
          continue;
        }
        if (!(error instanceof RemoteConflictError || error instanceof RemoteNotFoundError)) {
          throw error;
        }
        this.result.again = true;
        this.moveWaits = true;
        continue;
      }
      const target = keyOf(here.path);
      delete this.record.remote[key];
      delete this.record.synced[key];
      this.record.remote[target] = file;
      // Both sides held the record's contents under the new name; if Dropbox's
      // were edited meanwhile, the ordinary rules download them next.
      this.record.synced[target] = syncedFrom(file, synced.hash);
      await this.save();
      this.note(`renamed in Dropbox: ${synced.path} → ${here.path}`);
    }
  }

  private async reconcile(key: string) {
    const here = this.files.get(key) ?? null;
    const there = this.record.remote[key] ?? null;
    const synced = this.record.synced[key] ?? null;
    const hereHash = here?.hash ?? null;
    const thereHash = there?.hash ?? null;

    if (hereHash === thereHash) {
      // The same on both sides, or gone from both: only the record may need to catch up.
      if (here && there) {
        if (synced?.rev !== there.rev || synced.path !== there.path) {
          this.record.synced[key] = syncedFrom(there, there.hash);
          await this.saveSoon();
        }
      } else if (synced) {
        delete this.record.synced[key];
        await this.save();
      }
      return;
    }

    const changedHere = hereHash !== (synced?.hash ?? null);
    const changedThere = thereHash !== (synced?.hash ?? null);
    if (changedHere && !changedThere) {
      if (here) return this.upload(key, here, there);
      if (there) return this.deleteThere(key, there);
    }
    if (changedThere && !changedHere) {
      if (there) return this.download(key, here, there);
      if (here) return this.deleteHere(key, here);
    }
    // Changed on both sides, differently. An edit beats a delete.
    if (!here && there) return this.download(key, null, there);
    if (here && !there) return this.upload(key, here, null);
    if (here && there) return this.clash(key, here);
  }

  private async upload(key: string, here: LocalFile, there: RemoteFile | null) {
    if (this.full) throw this.full;
    const bytes = await this.local.read(here.path);
    if (!bytes) {
      this.result.again = true;
      return;
    }
    // The record takes the hash of the bytes sent, not of the file now: typing
    // during the upload leaves the note changed for the next pass.
    const hash = await contentHash(bytes);
    let file: RemoteFile;
    try {
      file = await this.remote.upload(
        there?.path ?? here.path,
        bytes,
        there ? { kind: "update", rev: there.rev } : { kind: "add" },
        await this.editedAt(here.path, bytes),
      );
    } catch (error) {
      if (error instanceof RemoteTooLargeError) {
        this.result.attention.push({ kind: "too-large", path: here.path });
        return;
      }
      if (!(error instanceof RemoteConflictError)) throw error;
      this.result.again = true;
      return;
    }
    this.record.remote[key] = file;
    this.record.synced[key] = syncedFrom(file, hash);
    this.keepBase(key, hash, bytes);
    await this.save();
    this.note(`uploaded: ${file.path}`);
  }

  private async download(key: string, here: LocalFile | null, there: RemoteFile) {
    let got: { file: RemoteFile; bytes: Uint8Array };
    try {
      got = await this.remote.download(there.path);
    } catch (error) {
      if (!(error instanceof RemoteNotFoundError)) throw error;
      this.result.again = true;
      return;
    }
    const hash = await contentHash(got.bytes);
    // Written only over what the pass saw: a note edited since is left alone,
    // and the next pass judges the two versions.
    if (
      !(await this.local.writeIfUnchanged(
        here?.path ?? this.localPath(got.file.path),
        got.bytes,
        here?.hash ?? null,
        got.file.modified,
      ))
    ) {
      this.result.again = true;
      return;
    }
    this.record.remote[key] = got.file;
    this.record.synced[key] = syncedFrom(got.file, hash);
    this.keepBase(key, hash, got.bytes);
    await this.saveSoon();
    this.note(`downloaded: ${got.file.path}`);
  }

  private async deleteThere(key: string, there: RemoteFile) {
    try {
      await this.remote.remove(there.path, there.rev);
    } catch (error) {
      if (error instanceof RemoteConflictError) {
        this.result.again = true;
        return;
      }
      if (!(error instanceof RemoteNotFoundError)) throw error;
    }
    delete this.record.remote[key];
    delete this.record.synced[key];
    await this.save();
    this.note(`deleted in Dropbox: ${there.path}`);
  }

  private async deleteHere(key: string, here: LocalFile) {
    if (!(await this.local.removeIfUnchanged(here.path, here.hash))) {
      this.result.again = true;
      return;
    }
    delete this.record.synced[key];
    await this.save();
    this.note(`deleted here: ${here.path}`);
  }

  /** One of the app's own files as both sides now hold it, kept to merge the next changes against. */
  private keepBase(key: string, hash: string, bytes: Uint8Array) {
    const file = VAULT_FILES.get(key);
    if (!file) return;
    const text = decoder.decode(bytes);
    this.record.bases ??= {};
    if (file.readable(text)) this.record.bases[key] = { hash, text };
    else delete this.record.bases[key];
  }

  /**
   * One of the app's own files (`VAULT_FILES`). Changed on one side, it goes
   * across as any other. It is never deleted: a side without it is given the
   * other's. Changed on both, the two are merged against the one both last
   * held, and both sides get the result.
   */
  private async reconcileVaultFile(key: string) {
    const here = this.files.get(key) ?? null;
    const there = this.record.remote[key] ?? null;
    const synced = this.record.synced[key] ?? null;
    if (!here && !there) {
      if (!synced) return;
      delete this.record.synced[key];
      delete this.record.bases?.[key];
      return this.save();
    }
    if (!there) return this.upload(key, here as LocalFile, null);
    if (!here) return this.download(key, null, there);
    if (here.hash === there.hash) {
      // The same on both sides: only the record may need to catch up.
      if (synced?.rev === there.rev && this.record.bases?.[key]?.hash === here.hash) return;
      const bytes = await this.local.read(here.path);
      if (!bytes) return;
      this.record.synced[key] = syncedFrom(there, there.hash);
      this.keepBase(key, there.hash, bytes);
      return this.save();
    }
    if (there.hash === synced?.hash) return this.upload(key, here, there);
    if (here.hash === synced?.hash) return this.download(key, here, there);
    return this.mergeVaultFile(key, here, there, synced);
  }

  /**
   * Both sides changed the file. The phone's is written first, then Dropbox's,
   * then the record: cut short anywhere, the next pass merges again and comes
   * to the same text.
   */
  private async mergeVaultFile(
    key: string,
    here: LocalFile,
    there: RemoteFile,
    synced: Synced | null,
  ) {
    const file = VAULT_FILES.get(key);
    if (!file) return;
    const mine = await this.local.read(here.path);
    let got: { file: RemoteFile; bytes: Uint8Array };
    try {
      got = await this.remote.download(there.path);
    } catch (error) {
      if (!(error instanceof RemoteNotFoundError)) throw error;
      this.result.again = true;
      return;
    }
    if (!mine) {
      this.result.again = true;
      return;
    }
    const a = decoder.decode(mine);
    const b = decoder.decode(got.bytes);
    // A file that cannot be read has no say: the other replaces it. Neither
    // readable, Dropbox's stands.
    if (!file.readable(a)) return this.download(key, here, got.file);
    if (!file.readable(b)) return this.upload(key, here, got.file);
    const known = this.record.bases?.[key];
    const base = synced && known?.hash === synced.hash ? known.text : null;
    const bytes = new TextEncoder().encode(file.merge(base, a, b));
    const hash = await contentHash(bytes);
    const mineHash = await contentHash(mine);
    if (hash !== mineHash && !(await this.local.writeIfUnchanged(here.path, bytes, mineHash))) {
      this.result.again = true;
      return;
    }
    let sent = got.file;
    if (hash !== got.file.hash) {
      try {
        if (this.full) throw this.full;
        sent = await this.remote.upload(sent.path, bytes, { kind: "update", rev: sent.rev });
      } catch (error) {
        if (!(error instanceof RemoteConflictError)) throw error;
        this.result.again = true;
        return;
      }
    }
    this.record.remote[key] = sent;
    this.record.synced[key] = syncedFrom(sent, hash);
    this.keepBase(key, hash, bytes);
    await this.save();
    this.note(`merged: ${sent.path}`);
  }

  /** Both changed: write down the plan, then carry it out. */
  private async clash(key: string, here: LocalFile) {
    const taken = (k: string) =>
      this.files.has(k) || k in this.record.remote || k in this.record.synced;
    // The phone is asked too: a file set aside (`skip`) or written since the
    // listing holds its name as well, and the plan would take it for the copy.
    const held = new Set<string>();
    let copyPath: string;
    do {
      copyPath = clashCopyPath(here.path, this.device, (k) => taken(k) || held.has(k));
      held.add(keyOf(copyPath));
    } while (await this.local.exists(copyPath));
    this.record.plan = { path: here.path, copyPath, step: 0 };
    await this.save();
    await this.finishClash();
    this.skip.add(key);
    this.skip.add(keyOf(copyPath));
  }

  /**
   * Carries a clash plan through from whatever step it reached. Each step is
   * checked against the files themselves, so a crash between a step and its
   * tick in the record is found and not repeated.
   */
  private async finishClash() {
    const plan = this.record.plan;
    if (!plan) return;
    if (plan.step === 0) {
      if (!(await this.local.exists(plan.copyPath))) {
        if (!(await this.local.exists(plan.path))) {
          this.record.plan = null;
          await this.save();
          return;
        }
        try {
          await this.local.rename(plan.path, plan.copyPath);
        } catch (error) {
          // Nothing is done yet: given up, for a pass that can move the note.
          if (!this.heldBack(error, plan.path)) throw error;
          this.skip.add(keyOf(plan.path));
          this.record.plan = null;
          return this.save();
        }
      }
      plan.step = 1;
      await this.save();
    }
    if (plan.step === 1) {
      const key = keyOf(plan.path);
      try {
        const got = await this.remote.download(plan.path);
        const hash = await contentHash(got.bytes);
        const placed =
          (await this.local.writeIfUnchanged(plan.path, got.bytes, null, got.file.modified)) ||
          (await this.hashOf(plan.path)) === hash;
        if (placed) {
          this.record.remote[key] = got.file;
          this.record.synced[key] = syncedFrom(got.file, hash);
        } else {
          // A new note took the name meanwhile; the next pass judges it.
          this.result.again = true;
        }
      } catch (error) {
        // Dropbox's version can't be had: the phone's still goes up as the copy,
        // and the rest of the vault doesn't wait. This pass has asked for it;
        // the next asks again.
        if (this.heldBack(error, plan.path)) this.skip.add(key);
        else if (!(error instanceof RemoteNotFoundError)) throw error;
        // The phone's note left this name for the copy's. Still recorded as
        // synced, it would read as deleted here, and go from Dropbox too.
        delete this.record.synced[key];
      }
      plan.step = 2;
      await this.save();
    }
    let bytes: Uint8Array | null = null;
    try {
      bytes = await this.local.read(plan.copyPath);
    } catch (error) {
      // It goes up as any new file, once it can be read.
      if (!this.heldBack(error, plan.copyPath)) throw error;
      this.skip.add(keyOf(plan.copyPath));
    }
    // Said before the copy is sent, which may have to wait: it has its name already.
    if (bytes && (await this.local.exists(plan.path))) {
      this.say.onKept(plan.path, plan.copyPath);
    }
    if (bytes) {
      const hash = await contentHash(bytes);
      try {
        if (this.full) throw this.full;
        const file = await this.remote.upload(
          plan.copyPath,
          bytes,
          { kind: "add" },
          await this.editedAt(plan.copyPath, bytes),
        );
        this.record.remote[keyOf(file.path)] = file;
        this.record.synced[keyOf(file.path)] = syncedFrom(file, hash);
      } catch (error) {
        if (error instanceof RemoteTooLargeError) {
          // The copy stays on the phone, a file with no record, and each pass
          // holds it back as any other file too big.
          this.result.attention.push({ kind: "too-large", path: plan.copyPath });
        } else if (this.isFull(error)) {
          // The copy stays too, and goes up as any new file once there is room.
        } else if (this.heldBack(error, plan.copyPath)) {
          // Held back as any file Dropbox won't take: the copy stays on the phone.
        } else if (error instanceof RemoteConflictError) {
          // Already there (an upload whose answer was lost): the next pass
          // compares the two and records them if they match.
          this.result.again = true;
        } else throw error;
      }
    }
    this.note(`kept both: ${plan.path} and ${plan.copyPath}`);
    this.record.plan = null;
    await this.save();
  }

  private async hashOf(path: string) {
    const bytes = await this.local.read(path);
    return bytes ? contentHash(bytes) : null;
  }

  /**
   * Folders exist on both sides, so an empty one shows everywhere. A folder
   * gone from Dropbox goes here once it is empty; a folder gone here stays in
   * Dropbox, and the record keeps it from coming back. None goes from the
   * phone while files wait for an answer: an empty one gone from Dropbox may
   * have gone with them, and a folder has no Recently Deleted.
   */
  private async reconcileFolders(waiting: Set<string>) {
    const { remoteFolders, syncedFolders } = this.record;
    // The folders of files waiting for an answer wait with them: judged now,
    // each would be made again in Dropbox.
    const heldFolders = new Set<string>();
    for (const key of waiting) {
      for (let at = key.lastIndexOf("/"); at > 0; at = key.lastIndexOf("/", at - 1)) {
        heldFolders.add(key.slice(0, at));
      }
    }
    const keys = new Set([
      ...this.folders.keys(),
      ...Object.keys(remoteFolders),
      ...Object.keys(syncedFolders),
    ]);
    let changed = false;
    // Deepest first, so a folder is emptied of its folders before it is judged.
    for (const key of [...keys].sort((a, b) => b.length - a.length)) {
      if (isIgnored(key) || heldFolders.has(key) || this.closedAt(key)) continue;
      const here = this.folders.get(key);
      const there = remoteFolders[key];
      const known = key in syncedFolders;
      if (here && there) {
        if (!known) syncedFolders[key] = there;
      } else if (here) {
        if (known) {
          if (waiting.size) continue;
          await this.local.removeFolderIfEmpty(here);
          delete syncedFolders[key];
        } else {
          try {
            await this.remote.createFolder(here);
          } catch (error) {
            if (this.heldBack(error, here)) continue;
            throw error;
          }
          remoteFolders[key] = here;
          syncedFolders[key] = here;
        }
      } else if (there) {
        if (!known) {
          if (this.local.canHold && !this.local.canHold(there)) continue;
          await this.local.makeFolder(this.localFolder(there));
          syncedFolders[key] = there;
        }
      } else if (known) {
        delete syncedFolders[key];
      }
      changed = true;
    }
    if (changed) await this.save();
  }
}
