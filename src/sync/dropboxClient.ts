import {
  CursorResetError,
  type ListPage,
  type Remote,
  RemoteConflictError,
  type RemoteEntry,
  type RemoteFile,
  RemoteFullError,
  RemoteNotFoundError,
  RemoteRefusedError,
  RemoteTooLargeError,
  RemoteUnavailableError,
  type WriteMode,
} from "./types";

/**
 * Dropbox's HTTP API as the sync engine's Remote, with app-folder access:
 * every path is inside `Apps/Boojy Notes/`, which Dropbox calls the root.
 * `root` is the vault's folder there (`/Personal`), or "" for the app folder
 * itself. Plain `fetch`, no SDK.
 * https://www.dropbox.com/developers/documentation/http/documentation
 */

const API = "https://api.dropboxapi.com/2/";
const CONTENT = "https://content.dropboxapi.com/2/";
const NOTIFY = "https://notify.dropboxapi.com/2/";
const AUTHORIZE = "https://www.dropbox.com/oauth2/authorize";
const TOKEN = "https://api.dropboxapi.com/oauth2/token";

/** `files/upload` takes at most 150 MB; larger files need an upload session (not built yet). */
export const MAX_SINGLE_UPLOAD = 150 * 1024 * 1024;

type Fetch = typeof fetch;

/** A failure that is not one of the engine's conditions: the pass stops and is retried later. */
export class DropboxHttpError extends Error {
  name = "DropboxHttpError";
  constructor(
    readonly status: number,
    readonly summary: string,
    /** Seconds to wait, from `Retry-After` on 429 and 503. */
    readonly retryAfter: number | null,
  ) {
    super(`Dropbox ${status}: ${summary}`);
  }
}

/** JSON for a header. Dropbox wants ASCII there, so other characters travel as `\uXXXX`. */
export const headerJson = (value: unknown) =>
  JSON.stringify(value).replace(
    /[\u007f-￿]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

interface Metadata {
  ".tag": "file" | "folder" | "deleted";
  path_display: string;
  path_lower: string;
  id?: string;
  rev?: string;
  content_hash?: string;
  /** What the device that uploaded it said; Dropbox checks nothing. */
  client_modified?: string;
  server_modified?: string;
}

/**
 * When a file's contents were edited (ms). The uploading device's word, but
 * never later than the moment Dropbox got them: its clock may be fast. That
 * moment alone won't do, as a move changes it too.
 */
function editedAt({ client_modified, server_modified }: Metadata): number | undefined {
  const known = [client_modified, server_modified]
    .map((time) => Date.parse(time ?? ""))
    .filter((time) => time > 0);
  return known.length ? Math.min(...known) : undefined;
}

/** A time as Dropbox takes it: UTC, in whole seconds. */
const dropboxTime = (at: number) => `${new Date(at).toISOString().slice(0, 19)}Z`;

/** Turns a failed response into the engine's errors where one fits. */
async function failure(res: Response): Promise<Error> {
  const body = await res.text();
  let summary = body;
  try {
    summary = JSON.parse(body).error_summary ?? body;
  } catch {
    // Not JSON: keep the text.
  }
  if (res.status === 409) {
    if (summary.startsWith("reset/")) return new CursorResetError(summary);
    if (/malformed_path|disallowed_name/.test(summary)) return new RemoteRefusedError(summary);
    if (summary.includes("insufficient_space")) return new RemoteFullError(summary);
    if (summary.includes("not_found")) return new RemoteNotFoundError(summary);
    if (summary.includes("conflict")) return new RemoteConflictError(summary);
  }
  const retry = res.headers.get("Retry-After");
  return new DropboxHttpError(res.status, summary, retry ? Number(retry) : null);
}

/**
 * The answers to a download that are about that one file, by Dropbox's own
 * list (`DownloadError`, `LookupError`). Anything else, one it adds later
 * included, may be about the account or the service, and stops the pass.
 */
const FILE_UNAVAILABLE =
  /^(unsupported_file|path\/(restricted_content|unsupported_content_type|locked))(\/|$)/;

export interface DropboxRemote extends Remote {
  /** Waits up to `timeout` seconds for a change after `cursor`. Needs no token. */
  longpoll(cursor: string, timeout?: number): Promise<{ changes: boolean; backoff: number }>;
  /** Who is signed in. */
  account(): Promise<DropboxAccount>;
  /** Whether any of these Dropbox ids names a file here: ids are one account's own. */
  holdsAnyOf(ids: string[]): Promise<boolean>;
  /** The names of the folders directly in the root, A to Z. */
  folders(): Promise<string[]>;
  /**
   * Whether the root, or any folder in it, holds a file that isn't hidden;
   * false when it isn't there yet. It only lists, and stops at the first file,
   * or once `wanted` says no.
   */
  holdsFiles(wanted?: () => boolean): Promise<boolean>;
}

export interface DropboxAccount {
  /** Never changes for that account: what says one account is another. */
  id: string;
  /** For people to read, and it can change. Null when Dropbox hasn't verified it is theirs. */
  email: string | null;
}

export function createDropboxRemote({
  root,
  token,
  fetch: fetchImpl = fetch,
}: {
  root: string;
  token: () => Promise<string>;
  fetch?: Fetch;
}): DropboxRemote {
  const rootLower = root.toLowerCase();
  const full = (path: string) => (path ? `${root}/${path}` : root);
  const relative = (meta: Metadata) =>
    meta.path_lower === rootLower ? "" : meta.path_display.slice(root.length + 1);

  const toEntry = (meta: Metadata): RemoteEntry | null => {
    const path = relative(meta);
    if (!path) return null;
    if (meta[".tag"] === "folder") return { kind: "folder", path };
    if (meta[".tag"] === "deleted") return { kind: "deleted", path };
    return toFile(meta);
  };

  const toFile = (meta: Metadata): RemoteFile => ({
    kind: "file",
    path: relative(meta),
    id: meta.id ?? "",
    rev: meta.rev ?? "",
    hash: meta.content_hash ?? "",
    modified: editedAt(meta),
  });

  async function send(url: string, init: RequestInit): Promise<Response> {
    const res = await fetchImpl(url, init);
    if (!res.ok) throw await failure(res);
    return res;
  }

  async function rpc<T>(endpoint: string, args: unknown): Promise<T> {
    const res = await send(API + endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await token()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
    });
    return res.json() as Promise<T>;
  }

  interface ListResult {
    entries: Metadata[];
    cursor: string;
    has_more: boolean;
  }

  const toPage = (result: ListResult): ListPage => ({
    entries: result.entries.map(toEntry).filter((e): e is RemoteEntry => e !== null),
    cursor: result.cursor,
    hasMore: result.has_more,
  });

  const list = async () =>
    toPage(
      await rpc<ListResult>("files/list_folder", {
        path: root,
        recursive: true,
        include_deleted: false,
      }),
    );
  const listContinue = async (cursor: string) =>
    toPage(await rpc<ListResult>("files/list_folder/continue", { cursor }));

  return {
    list,
    listContinue,

    async download(path) {
      const res = await send(`${CONTENT}files/download`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await token()}`,
          "Dropbox-API-Arg": headerJson({ path: full(path) }),
        },
      }).catch((error) => {
        const own =
          error instanceof DropboxHttpError &&
          error.status === 409 &&
          FILE_UNAVAILABLE.test(error.summary);
        throw own ? new RemoteUnavailableError(error.summary) : error;
      });
      const meta = JSON.parse(res.headers.get("Dropbox-API-Result") ?? "{}") as Metadata;
      return { file: toFile(meta), bytes: new Uint8Array(await res.arrayBuffer()) };
    },

    async upload(path, bytes, mode: WriteMode, modified?: number) {
      if (bytes.length > MAX_SINGLE_UPLOAD) {
        throw new RemoteTooLargeError(path);
      }
      const res = await send(`${CONTENT}files/upload`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await token()}`,
          "Content-Type": "application/octet-stream",
          "Dropbox-API-Arg": headerJson({
            path: full(path),
            mode: mode.kind === "add" ? "add" : { ".tag": "update", update: mode.rev },
            autorename: false,
            mute: true,
            ...(modified ? { client_modified: dropboxTime(modified) } : {}),
            // A conflict even when the file named by `rev` has since been deleted.
            strict_conflict: true,
          }),
        },
        body: bytes as Uint8Array<ArrayBuffer>,
      });
      return toFile((await res.json()) as Metadata);
    },

    async move(id, to) {
      // Dropbox takes an `id:` wherever it takes a path.
      const result = await rpc<{ metadata: Metadata }>("files/move_v2", {
        from_path: id,
        to_path: full(to),
        autorename: false,
      });
      return toFile(result.metadata);
    },

    async remove(path, rev) {
      await rpc("files/delete_v2", { path: full(path), parent_rev: rev });
    },

    async createFolder(path) {
      try {
        await rpc("files/create_folder_v2", { path: full(path), autorename: false });
      } catch (error) {
        if (!(error instanceof RemoteConflictError)) throw error;
      }
    },

    async longpoll(cursor, timeout = 30) {
      const res = await send(`${NOTIFY}files/list_folder/longpoll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cursor, timeout }),
      });
      const result = (await res.json()) as { changes: boolean; backoff?: number };
      return { changes: result.changes, backoff: result.backoff ?? 0 };
    },

    async account() {
      const { account_id, email, email_verified } = await rpc<{
        account_id: string;
        email?: string;
        email_verified?: boolean;
      }>("users/get_current_account", null);
      return { id: account_id, email: email_verified === true && email ? email : null };
    },

    async holdsAnyOf(ids) {
      for (const id of ids) {
        try {
          await rpc("files/get_metadata", { path: id });
          return true;
        } catch (error) {
          if (!(error instanceof RemoteNotFoundError)) throw error;
        }
      }
      return false;
    },

    async folders() {
      const names: string[] = [];
      let page = await rpc<ListResult>("files/list_folder", { path: root, recursive: false });
      for (;;) {
        for (const meta of page.entries) {
          if (meta[".tag"] === "folder") names.push(relative(meta));
        }
        if (!page.has_more) break;
        page = await rpc<ListResult>("files/list_folder/continue", { cursor: page.cursor });
      }
      return names.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    },

    async holdsFiles(wanted = () => true) {
      const shown = (e: RemoteEntry) =>
        e.kind === "file" && !e.path.split("/").some((part) => part.startsWith("."));
      try {
        let page = await list();
        while (!page.entries.some(shown)) {
          if (!page.hasMore || !wanted()) return false;
          page = await listContinue(page.cursor);
        }
        return true;
      } catch (error) {
        if (error instanceof RemoteNotFoundError) return false;
        throw error;
      }
    },
  };
}

// ─── Signing in: OAuth with PKCE, no client secret (Boojy's code is public) ───

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** A one-off verifier and its challenge: proof that the app finishing sign-in is the one that began it. */
export async function createPkce() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

/** The page the person signs in on. `offline` asks for a refresh token, so the app stays signed in. */
export function authorizeUrl(opts: {
  clientId: string;
  redirectUri: string;
  challenge: string;
  state: string;
  /** Asks who is signing in, even in a browser already signed in to an account: that one was wrong. */
  otherAccount?: boolean;
}) {
  const params = new URLSearchParams({
    client_id: opts.clientId,
    response_type: "code",
    code_challenge: opts.challenge,
    code_challenge_method: "S256",
    token_access_type: "offline",
    redirect_uri: opts.redirectUri,
    state: opts.state,
    ...(opts.otherAccount ? { force_reauthentication: "true" } : {}),
  });
  return `${AUTHORIZE}?${params}`;
}

export interface Tokens {
  accessToken: string;
  expiresAt: number;
  refreshToken?: string;
  accountId?: string;
}

async function tokenRequest(fetchImpl: Fetch, form: Record<string, string>, now: number) {
  const res = await fetchImpl(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
  });
  if (!res.ok) throw await failure(res);
  const body = (await res.json()) as {
    access_token: string;
    expires_in: number;
    refresh_token?: string;
    account_id?: string;
  };
  return {
    accessToken: body.access_token,
    expiresAt: now + body.expires_in * 1000,
    refreshToken: body.refresh_token,
    accountId: body.account_id,
  } satisfies Tokens;
}

export function exchangeCode(opts: {
  clientId: string;
  code: string;
  verifier: string;
  redirectUri: string;
  fetch?: Fetch;
  now?: () => number;
}) {
  return tokenRequest(
    opts.fetch ?? fetch,
    {
      grant_type: "authorization_code",
      code: opts.code,
      client_id: opts.clientId,
      code_verifier: opts.verifier,
      redirect_uri: opts.redirectUri,
    },
    (opts.now ?? Date.now)(),
  );
}

/** An access token on demand, refreshed a minute before it expires. */
export function refreshingToken(opts: {
  clientId: string;
  refreshToken: string;
  fetch?: Fetch;
  now?: () => number;
}): () => Promise<string> {
  const now = opts.now ?? Date.now;
  let current: Tokens | null = null;
  /** The refresh under way: calls made together wait on the one request. */
  let refreshing: Promise<Tokens> | null = null;
  return async () => {
    if (!current || current.expiresAt - now() < 60_000) {
      refreshing ??= tokenRequest(
        opts.fetch ?? fetch,
        { grant_type: "refresh_token", refresh_token: opts.refreshToken, client_id: opts.clientId },
        now(),
      ).finally(() => {
        refreshing = null;
      });
      current = await refreshing;
    }
    return current.accessToken;
  };
}
