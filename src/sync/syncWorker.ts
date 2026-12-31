import {
  authorizeUrl,
  createDropboxRemote,
  createPkce,
  exchangeCode,
  refreshingToken,
} from "./dropboxClient";
import { type HeldAnswers, type PassResult, syncPass } from "./engine";
import { loadRecord } from "./syncRecord";
import { createSyncRunner } from "./syncRunner";
import { createSyncStatus, type FailureMeaning, SyncProblemError } from "./syncStatus";
import { CursorResetError, type LocalStore } from "./types";
import {
  type ConnectQuestions,
  type FolderContents,
  folderChosen,
  folderClash,
  holdsNotes,
  type TakenFolder,
  takenIn,
} from "./syncFolder";

/**
 * Sign-in and sync for one storage location on this device, both optional:
 * with no Dropbox connected the notes are the device's alone and nothing here
 * reaches the network. What differs between devices (how Dropbox's page opens
 * and answers, what wakes the worker) is the `SyncDevice` handed in.
 *
 * **Connected is one file, the binding** (`state/binding.json`): the Dropbox
 * folder the notes sync with and the account it is in. A connect writes it
 * last, so one cut short leaves the notes unconnected. A binding whose
 * sign-in is missing or damaged is signed out, never unconnected, so nobody
 * is locked out and nothing is merged twice. **No pass reaches Dropbox's
 * files until the sign-in's account is the binding's** (`verify`, once per
 * sign-in): a leftover sign-in or a connect cut short can never sync one
 * account's notes against another's folder.
 *
 * **Nothing is kept or synced until the person has confirmed the connect**
 * (`connect`): the browser may be signed in to someone else's account. Whose
 * account it is and when it last synced are kept beside the binding for
 * people to read (`ABOUT`), never to decide by.
 *
 * A connect starts from no sync record, so the engine merges: notes only on
 * the device go up, only in Dropbox come down, and one different on both is
 * kept twice. A disconnect forgets the record, then the binding, then the
 * sign-in, keeping every note. A note deleted while disconnected comes back
 * at the next connect, by design: a record kept for another folder would read
 * as every note deleted there.
 *
 * The refresh token is kept through the `files` handed in, which must be the
 * app's own private storage.
 *
 * Sync runs while the app is open and connected: on opening and on coming
 * back to the front, a moment after a save, whenever Dropbox's long-poll says
 * the vault changed, and when Dropbox can be reached again after it could
 * not. The device's own word that it is online is a hint, never relied on. A pass that fails is tried again later: when
 * Dropbox says (a 429 or 503's Retry-After), soon when it was out of reach,
 * slowly while a problem stands, and not at all while signed out or signed
 * in to another account.
 *
 * There is one worker (runner, long-poll, listeners) for the app's life: it
 * idles while disconnected, and connecting or signing in again swaps the
 * token it uses, never starts a second.
 */

const APP_KEY = "fupgkw6riwb8yrj"; // The Boojy Notes app key, which is public.
const SECRETS = "state/dropbox.json";
const BINDING = "state/binding.json";
const ABOUT = "state/dropbox-about.json";
const PENDING = "state/sign-in.json";
const SAVE_DELAY_MS = 1500;
const RETRY_MS = 15_000;
/** While a problem stands, a retry is a slow check that it has gone. */
const PROBLEM_RETRY_MS = 5 * 60_000;
/** A look at a folder longer than this is given up, and the connect says what is true either way. */
export const LOOK_MS = 10_000;

/** The app's private files, which the binding and the sign-in are kept in. */
export interface SyncFiles {
  read(path: string): Promise<Uint8Array | null>;
  /** Whole or not at all, parent directories made. */
  write(path: string, bytes: Uint8Array): Promise<void>;
  remove(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;
}

/** Dropbox's page, open for one sign-in. */
export interface SignInPage {
  /** Where Dropbox sends the browser back to: an address registered for the app. */
  redirectUri: string;
  open(url: string): Promise<void>;
  /** Dropbox has answered: the page may go, where the app can close it. */
  close(): void;
  /** The sign-in is over, answered or not: nothing is listened for any more. */
  end(): Promise<void>;
}

/** What the worker asks of the device it runs on. */
export interface SyncDevice {
  /** What its version of a clashing note is named after; without it, as the page's browser says (`deviceName`). */
  name?: string;
  /** How it reaches Dropbox; without it, the page's own `fetch`. */
  fetch?: typeof fetch;
  /**
   * Listens for a sign-in's answer, before its page opens. `answered` takes
   * what Dropbox sent back, whichever sign-in it was for (the worker checks);
   * `left` says the person came back without one.
   */
  signInPage(on: { answered: (params: URLSearchParams) => void; left: () => void }): SignInPage;
  /** For the app's life: the app comes to the front or leaves it, or the device says it is online. */
  watch(on: { active: (isActive: boolean) => void; online: () => void }): void;
}

interface Secrets {
  refreshToken: string;
  /** Missing in a sign-in kept before accounts were checked. */
  accountId?: string;
}

/** The Dropbox folder the notes sync with, and the account it is in. */
interface Binding {
  /** Its name in Apps/Boojy Notes; "" is that folder itself. */
  folder: string;
  /** Missing in a binding made before accounts were bound: learnt before its first pass. */
  accountId?: string;
}

/**
 * What Settings says of a binding, also offline and while the location is
 * closed. A file of its own, so the binding is never rewritten to say it. It
 * names the binding it is about: read beside any other, it says nothing.
 */
interface About {
  folder: string;
  accountId: string;
  /** The account's email; false when Dropbox has none it has verified, null when it hasn't said. */
  email: string | false | null;
  /** When a pass last settled with nothing held back or left unsent (ms). */
  lastSynced: number | null;
}

/** The device's store, with what only a connect or disconnect asks of it. */
export type SyncStore = LocalStore & {
  /** Forgets what sync knew (the record). */
  forgetSync(): Promise<void>;
  /** Whether there is any file that isn't hidden, in any folder: a listing, reading and keeping nothing. */
  holdsFiles(): Promise<boolean>;
};

/**
 * Dropbox's page was closed or its Cancel pressed, or the folder's choice was
 * left: nothing changes, and nothing needs saying.
 */
export class SignInCancelled extends Error {
  name = "SignInCancelled";
  constructor() {
    super("cancelled");
  }
}

/** `work`, or the cancel `leave` makes of it: what is slow or never answers is not waited out. */
function untilLeft<T>(work: Promise<T>, leave?: AbortSignal): Promise<T> {
  if (!leave) return work;
  return new Promise((resolve, reject) => {
    const cancel = () => reject(new SignInCancelled());
    if (leave.aborted) cancel();
    leave.addEventListener("abort", cancel, { once: true });
    work.then(resolve, reject);
  });
}

/** Where a binding's folder is for Dropbox's API, whose root is Apps/Boojy Notes. */
const rootOf = (bound: Binding) => (bound.folder ? `/${bound.folder}` : "");

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const decode = (bytes: Uint8Array | null) =>
  bytes ? JSON.parse(new TextDecoder().decode(bytes)) : null;
const message = (error: unknown) => (error as Error)?.message ?? String(error);

/**
 * The kept sign-in. A file that doesn't read as one (damaged) is no sign-in:
 * a connected device is then signed out, and signing in again replaces it.
 * Notes are untouched.
 */
export async function readSecrets(files: SyncFiles): Promise<Secrets | null> {
  try {
    const secrets = decode(await files.read(SECRETS));
    return typeof secrets?.refreshToken === "string" ? secrets : null;
  } catch {
    return null;
  }
}

/**
 * The binding, or null: no Dropbox connected. One that doesn't read as one
 * (damaged) is none; a connect replaces it, from no record.
 */
export async function readBinding(files: SyncFiles): Promise<Binding | null> {
  try {
    const binding = decode(await files.read(BINDING));
    return typeof binding?.folder === "string" ? binding : null;
  } catch {
    return null;
  }
}

/** What is kept about `bound`; nothing known where the file is missing, damaged or another's. */
async function readAbout(files: SyncFiles, bound: Binding | null) {
  const none = { email: null, lastSynced: null };
  if (!bound?.accountId) return none;
  try {
    const about = decode(await files.read(ABOUT));
    if (about?.accountId !== bound.accountId || about.folder !== bound.folder) return none;
    const { email, lastSynced } = about;
    return {
      email: email === false || (typeof email === "string" && email) ? email : null,
      // A time still to come is the device's clock changed: no time to show anyone.
      lastSynced:
        typeof lastSynced === "number" && lastSynced > 0 && lastSynced <= Date.now()
          ? lastSynced
          : null,
    };
  } catch {
    return none;
  }
}

/** A location's binding with what is kept about it, or null with no Dropbox connected. */
export async function readConnection(files: SyncFiles) {
  const binding = await readBinding(files);
  return binding ? { ...binding, ...(await readAbout(files, binding)) } : null;
}

/**
 * The notes folder was lost and chosen again: what synced was the old one's
 * notes, so the time goes. The account is still the binding's.
 */
export async function forgetLastSynced(files: SyncFiles) {
  try {
    const about = decode(await files.read(ABOUT));
    if (about) await files.write(ABOUT, encode({ ...about, lastSynced: null }));
  } catch (error) {
    log("last sync's time not forgotten:", message(error));
  }
}

const log = (...parts: unknown[]) => console.log("[sync]", ...parts);
const nothingDone = (): PassResult => ({ again: false, attention: [], log: [] });

export function createSyncWorker(
  files: SyncFiles,
  local: SyncStore,
  device: SyncDevice,
  /** The Dropbox folders this device's other storage locations sync with: never this one's. */
  { taken = async () => [] }: { taken?: () => Promise<TakenFolder[]> } = {},
) {
  const status = createSyncStatus();
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  /**
   * Asks for a pass; one the person asked for (`byHand`) needn't wait out
   * Dropbox. Settles when that pass has, or at once when it waits.
   */
  let request: (byHand?: boolean) => Promise<void> = async () => {};
  /** Dropbox asked for no request before this (Retry-After), ms. */
  let notBefore = 0;
  /** What the notes sync with; null while they are the device's alone. */
  let binding: Binding | null = null;
  let remote: ReturnType<typeof createDropboxRemote> | null = null;
  /** The kept sign-in; null while signed out. */
  let secrets: Secrets | null = null;
  /** The sign-in found to be the binding's account (its refresh token). */
  let verified: string | null = null;
  let token: () => Promise<string> = () => Promise.reject(new Error("not signed in"));
  /** The pass under way, which a disconnect waits out. */
  let inFlight: Promise<unknown> = Promise.resolve();
  /** Writes about the binding, one after another; a disconnect waits them out too. */
  let noting: Promise<void> = Promise.resolve();
  let begun = false;
  let stopped = false;
  /** The sign-in under way. A device listens for one at a time, so a new one ends it. */
  let signingIn: AbortController | null = null;
  /** The last sign-in has stopped listening. */
  let signInOver: Promise<void> = Promise.resolve();
  /**
   * What the person said to one side holding none of the synced files, for the
   * next pass alone, whether or not it gets through: an answer left armed
   * through a failure (offline, signed out) would act days later, unasked,
   * on whatever waited then. The question stands until it is answered again.
   */
  let answers: HeldAnswers = {};

  const takeSecrets = (kept: Secrets | null) => {
    secrets = kept;
    token = kept
      ? refreshingToken({ clientId: APP_KEY, refreshToken: kept.refreshToken, fetch: device.fetch })
      : () => Promise.reject(new Error("not signed in"));
  };

  /**
   * Opens Dropbox's sign-in; resolves with the tokens once Dropbox sends the
   * browser back. Back in the app with no answer (the page closed) is a
   * cancel: the sign-in kept before is untouched. `otherAccount` has Dropbox
   * ask who it is, where the browser would answer with the same account again.
   * `asked` ends the wait from the app itself, as does a later sign-in or
   * `stop`; an answer after it is nobody's.
   */
  async function signIn({
    otherAccount = false,
    leave: asked,
  }: {
    otherAccount?: boolean;
    leave?: AbortSignal;
  } = {}): Promise<Secrets> {
    signingIn?.abort();
    const mine = new AbortController();
    signingIn = mine;
    const leave = mine.signal;
    const end = () => mine.abort();
    if (asked?.aborted || stopped) end();
    asked?.addEventListener("abort", end, { once: true });
    const before = signInOver;
    let over = () => {};
    signInOver = new Promise((resolve) => {
      over = resolve;
    });
    // What waits may be a later sign-in's.
    const forget = () => {
      if (signingIn === mine) files.remove(PENDING).catch(() => {});
    };
    try {
      await before;
      if (leave.aborted) throw new SignInCancelled();
      return await signInOnce(otherAccount, leave, forget);
    } finally {
      asked?.removeEventListener("abort", end);
      if (signingIn === mine) signingIn = null;
      over();
    }
  }

  async function signInOnce(
    otherAccount: boolean,
    leave: AbortSignal,
    forget: () => void,
  ): Promise<Secrets> {
    const { verifier, challenge } = await createPkce();
    const state = crypto.randomUUID();
    await files.write(PENDING, encode({ verifier, state }));
    let settle: { resolve: (kept: Secrets) => void; reject: (error: unknown) => void };
    const done = new Promise<Secrets>((resolve, reject) => {
      settle = { resolve, reject };
    });
    const page = device.signInPage({
      answered: async (params) => {
        try {
          const pending = decode(await files.read(PENDING));
          if (params.get("error") === "access_denied") {
            // What waits may be a later sign-in's.
            if (params.get("state") === pending?.state) await files.remove(PENDING);
            throw new SignInCancelled();
          }
          const code = params.get("code");
          if (!code || params.get("state") !== pending?.state) {
            throw new Error(params.get("error_description") ?? "Sign-in failed");
          }
          const tokens = await exchangeCode({
            clientId: APP_KEY,
            code,
            verifier: pending.verifier,
            redirectUri: page.redirectUri,
            fetch: device.fetch,
          });
          // What waits now may be a later sign-in's.
          if (leave.aborted) return;
          if (!tokens.refreshToken) throw new Error("Dropbox gave no refresh token");
          await files.remove(PENDING);
          log("signed in", tokens.accountId);
          settle.resolve({ refreshToken: tokens.refreshToken, accountId: tokens.accountId });
        } catch (error) {
          settle.reject(error);
        } finally {
          page.close();
        }
      },
      left: () => {
        forget();
        settle.reject(new SignInCancelled());
      },
    });
    done.catch(() => {}); // left, nobody waits for it
    try {
      if (leave.aborted) throw new SignInCancelled();
      await page.open(
        authorizeUrl({
          clientId: APP_KEY,
          redirectUri: page.redirectUri,
          challenge,
          state,
          otherAccount,
        }),
      );
      return await untilLeft(done, leave);
    } finally {
      if (leave.aborted) forget();
      await page.end();
    }
  }

  const retryIn = (ms: number | null) => {
    clearTimeout(retry);
    if (ms !== null && !stopped) retry = setTimeout(() => request(), ms);
  };
  const retryDelay = (meaning: FailureMeaning) => {
    if ("offline" in meaning) return meaning.retryAfterMs ?? RETRY_MS;
    const waitsForPerson = ["signed-out", "other-account"];
    if ("problem" in meaning && waitsForPerson.includes(meaning.problem.kind)) return null;
    return status.status().state === "problem" ? PROBLEM_RETRY_MS : RETRY_MS;
  };

  /**
   * Keeps what is newly known about `bound`: only words for Settings, so one
   * that can't be written fails nothing. Written while `bound` is still the
   * binding, so a disconnect never leaves one behind it.
   */
  function note(bound: Binding, news: Partial<Pick<About, "email" | "lastSynced">>) {
    noting = noting.then(async () => {
      if (binding !== bound || !bound.accountId) return;
      try {
        const { folder, accountId } = bound;
        const about: About = { folder, accountId, ...(await readAbout(files, bound)), ...news };
        await files.write(ABOUT, encode(about));
      } catch (error) {
        log("not noted:", message(error));
      }
    });
  }

  /**
   * Whether an account holds a file the record synced (Dropbox ids are one
   * account's own); any account does while nothing has synced.
   */
  async function holdsSyncedFiles(probe: ReturnType<typeof createDropboxRemote>) {
    const ids = Object.values((await loadRecord(local)).synced).map((s) => s.id);
    return ids.length === 0 || probe.holdsAnyOf(ids.slice(0, 10));
  }

  /**
   * Before a pass touches Dropbox's files: the sign-in's account must be the
   * binding's, else the pass stops with `other-account` and waits for the
   * person. A binding made before accounts were bound takes the account that
   * holds the record's files, and keeps its id from then on. Only an account
   * that passed gives its email: a wrong one never replaces the right one's.
   */
  async function verify(bound: Binding, through: ReturnType<typeof createDropboxRemote>) {
    if (!secrets) throw new SyncProblemError({ kind: "signed-out" });
    const signedIn = secrets.refreshToken;
    if (verified === signedIn) {
      if (!status.status().account) askEmail(bound, through);
      return;
    }
    const account = await through.account();
    if (bound.accountId) {
      if (account.id !== bound.accountId) throw new SyncProblemError({ kind: "other-account" });
    } else {
      if (!(await holdsSyncedFiles(through))) throw new SyncProblemError({ kind: "other-account" });
      bound.accountId = account.id;
      await files.write(BINDING, encode(bound));
      log("bound to", bound.accountId);
    }
    verified = signedIn;
    status.identified(account.email ?? false);
    note(bound, { email: account.email ?? false });
  }

  /**
   * A new account's email may be verified only after the connect, so while
   * there is none each pass asks again. Only a label: the pass neither waits
   * for it nor fails by it.
   */
  function askEmail(bound: Binding, through: ReturnType<typeof createDropboxRemote>) {
    through.account().then(
      ({ id, email }) => {
        if (!email || binding !== bound || id !== bound.accountId) return;
        status.identified(email);
        note(bound, { email });
      },
      (error) => log("email not asked:", message(error)),
    );
  }

  async function pass(): Promise<PassResult> {
    // Read once: a disconnect during the pass waits for it, against this folder.
    const bound = binding;
    const through = remote;
    if (!bound || !through) return nothingDone();
    const started = Date.now();
    const before = status.status().lastSynced;
    status.started();
    const given = answers;
    try {
      // The account is checked while the pass asks Dropbox what changed: the
      // pass keeps and does nothing until the check has passed. A binding made
      // before accounts were bound is settled first, as it writes the binding.
      const allowed = bound.accountId ? verify(bound, through) : undefined;
      if (!allowed) await verify(bound, through);
      const result = await syncPass({
        local,
        remote: through,
        device: device.name,
        onProgress: status.progress,
        onQuestions: status.questions,
        onKept: status.kept,
        ...given,
        allowed,
      });
      for (const line of result.log) log(line);
      if (result.attention.length) log("needs attention:", JSON.stringify(result.attention));
      log(`pass done in ${Date.now() - started} ms${result.again ? ", another to follow" : ""}`);
      status.finished(result);
      const { lastSynced } = status.status();
      if (lastSynced !== before) note(bound, { lastSynced });
      return result;
    } catch (error) {
      log("pass failed:", message(error));
      const meaning = status.failed(error);
      // One given while this pass ran goes too: the runner drops the pass it
      // asked for, and a later retry must not act on it.
      answers = {};
      if ("offline" in meaning && meaning.retryAfterMs !== null) {
        notBefore = Date.now() + meaning.retryAfterMs;
      }
      retryIn(retryDelay(meaning));
      throw error;
    } finally {
      // One given while this pass ran is the next pass's.
      if (answers === given) answers = {};
    }
  }

  /** Syncs `kept` from now, with `signIn` (null: signed out, said by the first pass). */
  function bind(
    kept: Binding,
    signIn: Secrets | null,
    about: Pick<About, "email" | "lastSynced">,
    { accountKnown = false } = {},
  ) {
    binding = kept;
    remote = createDropboxRemote({
      root: rootOf(kept),
      token: () => token(),
      fetch: device.fetch,
    });
    takeSecrets(signIn);
    verified = accountKnown && signIn ? signIn.refreshToken : null;
    notBefore = 0;
    answers = {};
    status.connected(kept.folder, { account: about.email, lastSynced: about.lastSynced });
    request();
  }

  /** Sets the one worker going, and syncs the bound folder if there is one. Once per app. */
  async function start() {
    if (begun) return;
    begun = true;
    // Each pass reports once, however many requests waited on it.
    const runner = createSyncRunner(() => {
      const running = pass();
      inFlight = running.catch(() => {});
      return running;
    });
    request = (byHand = false) => {
      if (!binding) return Promise.resolve();
      // A save, a return or a reconnect waits out Dropbox's wait: the retry
      // set for its end runs the pass.
      if (!byHand && Date.now() < notBefore) {
        retryIn(notBefore - Date.now());
        return Promise.resolve();
      }
      clearTimeout(retry);
      return runner
        .request()
        .then((result) => {
          // The runner stopped repeating with work still to do: come back to it.
          if (result.again) retryIn(RETRY_MS);
        })
        .catch(() => {}); // Reported, and its retry set, by the pass.
    };

    let active = true;
    device.watch({
      active: (isActive) => {
        active = isActive;
        if (isActive) request();
      },
      online: () => request(),
    });
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const cursorNow = async () => {
      const record = await local.loadRecord();
      return record ? JSON.parse(record).cursor : null;
    };

    // Dropbox answers a long-poll when the vault changes; each answer asks
    // for a pass. Only for a sign-in verified as the binding's account.
    (async () => {
      let unreachable = false;
      while (!stopped) {
        try {
          const through = remote;
          const ready = !!binding && !!secrets && verified === secrets.refreshToken;
          const cursor = ready ? await cursorNow() : null;
          if (!active || !through || !cursor) {
            await wait(5000);
            continue;
          }
          const { changes, backoff } = await through.longpoll(cursor);
          // Reachable again: what was saved meanwhile goes up now.
          const ask = changes || unreachable;
          unreachable = false;
          if (ask) await request();
          if (backoff) await wait(backoff * 1000);
          else if (changes && (await cursorNow()) === cursor) {
            // The pass could not move the cursor (signed out, the device full,
            // Dropbox's wait), so the next long-poll would answer at once:
            // wait as a retry would.
            const pause = status.status().state === "problem" ? PROBLEM_RETRY_MS : RETRY_MS;
            await wait(Math.max(notBefore - Date.now(), pause));
          }
        } catch (error) {
          if (error instanceof CursorResetError) {
            // Dropbox expired the cursor: a pass lists afresh and saves a new one.
            request();
            await wait(10_000);
            continue;
          }
          if (!unreachable) log("long-poll failed:", message(error));
          unreachable = true;
          await wait(10_000);
        }
      }
    })();

    const kept = await readBinding(files);
    if (kept) {
      const [signIn, about] = await Promise.all([readSecrets(files), readAbout(files, kept)]);
      bind(kept, signIn, about);
    } else {
      // Left by a disconnect cut short: nothing about an account stays after it.
      removeIfThere(ABOUT).catch((error) => log("left behind:", message(error)));
    }
  }

  /**
   * Whether a new sign-in is the account these notes sync with: the
   * binding's, or, for a binding made before accounts were bound, one that
   * holds the files the record synced.
   */
  async function belongs(bound: Binding, fresh: Secrets) {
    const probe = createDropboxRemote({
      root: rootOf(bound),
      token: refreshingToken({
        clientId: APP_KEY,
        refreshToken: fresh.refreshToken,
        fetch: device.fetch,
      }),
      fetch: device.fetch,
    });
    if (bound.accountId) {
      return (fresh.accountId ?? (await probe.account()).id) === bound.accountId;
    }
    return holdsSyncedFiles(probe);
  }

  /**
   * What the two folders of a connect hold, for its last word: only whether
   * there is a file, so nothing is read, hashed or kept. `leave` ends it early.
   */
  function look(folder: string, signedIn: () => Promise<string>) {
    let leave = () => {};
    let wanted = true;
    const left = new Promise<null>((resolve) => {
      leave = () => {
        wanted = false;
        resolve(null);
      };
    });
    const timer = setTimeout(leave, LOOK_MS);
    const known = (holds: Promise<boolean>) =>
      Promise.race([
        holds.catch((error) => {
          log("folder not looked at:", message(error));
          return null;
        }),
        left,
      ]);
    const there = createDropboxRemote({
      root: rootOf({ folder }),
      token: signedIn,
      fetch: device.fetch,
    });
    const contents: Promise<FolderContents> = Promise.all([
      known(local.holdsFiles()),
      known(there.holdsFiles(() => wanted)),
    ]).then(([here, dropbox]) => {
      clearTimeout(timer);
      return { here, dropbox };
    });
    return { contents, leave };
  }

  const removeIfThere = async (path: string) => {
    if (await files.exists(path)) await files.remove(path);
  };

  return {
    status,
    start,
    /**
     * With no Dropbox connected: signs in, settles the folder, has the person
     * confirm account and folder, then binds it from no record, so the first
     * pass merges. While Dropbox holds no folder in Apps/Boojy Notes there is
     * nothing to choose between: the notes sync with that folder itself, and
     * the confirmation is the one question. Another account starts over from
     * the sign-in. Nothing is kept until the person confirms, so leaving at
     * any point leaves nothing connected. A record left
     * by a connect or binding that didn't last is forgotten first: it must
     * never be read against this account. Throws when cancelled
     * (`SignInCancelled`) or failed; nothing is connected then. `leave` cancels
     * it while it waits for Dropbox; a question is left by its own answer.
     */
    async connect(ask: ConnectQuestions, leave?: AbortSignal) {
      if (binding) throw new Error("Dropbox is already connected");
      for (let otherAccount = false; ; otherAccount = true) {
        const fresh = await signIn({ otherAccount, leave });
        const signedIn = refreshingToken({
          clientId: APP_KEY,
          refreshToken: fresh.refreshToken,
          fetch: device.fetch,
        });
        const probe = createDropboxRemote({ root: "", token: signedIn, fetch: device.fetch });
        const [account, there] = await untilLeft(
          Promise.all([probe.account(), probe.folders()]),
          leave,
        );
        // The email shown must be the account bound: Dropbox says which twice, and they must agree.
        if (!fresh.accountId || account.id !== fresh.accountId) {
          throw new Error("Dropbox didn't say which account signed in");
        }
        // With another location syncing here, the app folder itself is not free to take unasked.
        const used = takenIn(account.id, await taken());
        const offered = there.filter(holdsNotes);
        const choice =
          offered.length || used.length ? await ask.folder(offered, used, account.email) : "";
        if (choice === null) throw new SignInCancelled();
        const folder = folderChosen(choice, there);
        if (folderClash(folder, used)) {
          throw new Error("Another storage location syncs with that Dropbox folder");
        }
        const { contents, leave: stopLooking } = look(folder, signedIn);
        const answer = await ask.confirm({ account: account.email, folder, contents });
        stopLooking();
        if (answer === "other-account") continue;
        if (answer !== "connect") throw new SignInCancelled();
        const kept: Binding = { folder, accountId: account.id };
        const about: About = {
          folder,
          accountId: account.id,
          email: account.email ?? false,
          lastSynced: null,
        };
        await local.forgetSync();
        await files.write(ABOUT, encode(about));
        await files.write(SECRETS, encode(fresh));
        await files.write(BINDING, encode(kept));
        log("connected", kept.folder, kept.accountId);
        // Its account is the binding's: the binding was made from it.
        bind(kept, fresh, about, { accountKnown: true });
        return;
      }
    },
    /**
     * From Home: the notes stay; what sync knew goes, the record first, then
     * the binding, then the account's email and the sign-in, so a crash part-way leaves either a
     * binding with no record (the next pass merges) or nothing connected.
     * Waits out a pass under way. One that fails part-way settles where a
     * restart would: still bound, or not (a sign-in left behind is ignored
     * without a binding, and replaced by the next connect).
     */
    async disconnect() {
      if (!binding) return;
      binding = null;
      clearTimeout(retry);
      clearTimeout(saveTimer);
      await inFlight;
      await noting;
      try {
        await local.forgetSync();
        await removeIfThere(BINDING);
      } catch (error) {
        const kept = await readBinding(files);
        if (kept) {
          bind(kept, await readSecrets(files), await readAbout(files, kept));
          throw error;
        }
      }
      await removeIfThere(ABOUT).catch((error) => log("left behind:", message(error)));
      await removeIfThere(SECRETS).catch((error) => log("sign-in left behind:", message(error)));
      takeSecrets(null);
      verified = null;
      notBefore = 0;
      answers = {};
      log("disconnected");
      status.disconnected();
    },
    /**
     * The device opens other notes: this worker does no more, and everything
     * it kept stays for the next one over them. Waits out the pass under way,
     * so two never work on one record.
     */
    async stop() {
      stopped = true;
      binding = null;
      clearTimeout(retry);
      clearTimeout(saveTimer);
      signingIn?.abort();
      await signInOver;
      await inFlight;
      await noting;
    },
    /**
     * From the sync menu, connected: the running worker takes the new token.
     * Another account is refused, since its folder would read as every note
     * deleted there. Throws when cancelled, failed or refused; the sign-in
     * kept before still stands then.
     */
    async signInAgain() {
      const bound = binding;
      if (!bound) throw new Error("Dropbox isn't connected");
      const fresh = await signIn();
      if (!(await belongs(bound, fresh))) {
        const problem = { kind: "other-account" } as const;
        status.refused(problem);
        throw new SyncProblemError(problem);
      }
      await files.write(SECRETS, encode(fresh));
      takeSecrets(fresh);
      // The next pass asks Dropbox itself, which also gives the account's email.
      verified = null;
      status.accepted();
      request(true);
    },
    /** Try again, from the sync menu. */
    syncNow() {
      if (!binding) return;
      status.asked();
      request(true);
    },
    /**
     * The answer to `all-deleted` or `all-missing`, from Settings: the next
     * pass copies the files back or lets them go.
     */
    answerHeld(answer: HeldAnswers) {
      if (!binding) return;
      answers = answer;
      status.asked([
        ...(answer.allDeleted ? (["all-deleted"] as const) : []),
        ...(answer.allMissing ? (["all-missing"] as const) : []),
      ]);
      request(true);
    },
    /** A save in the editor asks for a pass a moment later, while connected. */
    localChanged() {
      if (!binding) return;
      status.changed();
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => request(), SAVE_DELAY_MS);
    },
  };
}
