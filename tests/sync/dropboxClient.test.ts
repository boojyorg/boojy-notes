import { describe, expect, it } from "vitest";
import {
  authorizeUrl,
  createDropboxRemote,
  createPkce,
  DropboxHttpError,
  exchangeCode,
  headerJson,
  MAX_SINGLE_UPLOAD,
  refreshingToken,
} from "../../src/sync/dropboxClient";
import {
  CursorResetError,
  RemoteConflictError,
  RemoteFullError,
  RemoteNotFoundError,
  RemoteRefusedError,
  RemoteTooLargeError,
  RemoteUnavailableError,
} from "../../src/sync/types";

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** A fetch that records each request and answers from the queue. */
function fakeFetch(...answers: Response[]) {
  const sent: Sent[] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const body = init?.body;
    sent.push({
      url: String(url),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body:
        typeof body === "string"
          ? JSON.parse(body)
          : body instanceof URLSearchParams
            ? Object.fromEntries(body)
            : body,
    });
    const answer = answers.shift();
    if (!answer) throw new Error(`unexpected request to ${url}`);
    return answer;
  };
  return { fetch: fetch as typeof globalThis.fetch, sent };
}

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, ...init });
const error = (status: number, summary: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error_summary: summary }), { status, headers });

const fileMeta = (path: string, extra: object = {}) => ({
  ".tag": "file",
  path_display: path,
  path_lower: path.toLowerCase(),
  id: "id:abc",
  rev: "015f",
  content_hash: "hash",
  ...extra,
});

const remoteWith = (...answers: Response[]) => {
  const f = fakeFetch(...answers);
  return {
    ...f,
    remote: createDropboxRemote({ root: "/Test", token: async () => "T", fetch: f.fetch }),
  };
};

describe("createDropboxRemote", () => {
  it("lists the vault recursively, with paths relative to it and the vault itself left out", async () => {
    const { remote, sent } = remoteWith(
      json({
        entries: [
          { ".tag": "folder", path_display: "/Test", path_lower: "/test" },
          { ".tag": "folder", path_display: "/Test/Ideas", path_lower: "/test/ideas" },
          fileMeta("/Test/Ideas/Plan.md"),
          { ".tag": "deleted", path_display: "/Test/Gone.md", path_lower: "/test/gone.md" },
        ],
        cursor: "C1",
        has_more: true,
      }),
    );
    const page = await remote.list();
    expect(sent[0].url).toBe("https://api.dropboxapi.com/2/files/list_folder");
    expect(sent[0].headers.Authorization).toBe("Bearer T");
    expect(sent[0].body).toEqual({ path: "/Test", recursive: true, include_deleted: false });
    expect(page).toEqual({
      entries: [
        { kind: "folder", path: "Ideas" },
        { kind: "file", path: "Ideas/Plan.md", id: "id:abc", rev: "015f", hash: "hash" },
        { kind: "deleted", path: "Gone.md" },
      ],
      cursor: "C1",
      hasMore: true,
    });
  });

  it("works at the app folder's own root", async () => {
    const f = fakeFetch(json({ entries: [fileMeta("/A.md")], cursor: "C", has_more: false }));
    const remote = createDropboxRemote({ root: "", token: async () => "T", fetch: f.fetch });
    const page = await remote.list();
    expect(f.sent[0].body).toMatchObject({ path: "" });
    expect(page.entries[0]).toMatchObject({ path: "A.md" });
  });

  it("turns an expired cursor into CursorResetError", async () => {
    const { remote } = remoteWith(error(409, "reset/..."));
    await expect(remote.listContinue("old")).rejects.toBeInstanceOf(CursorResetError);
  });

  it("turns a full Dropbox into RemoteFullError", async () => {
    const { remote } = remoteWith(error(409, "path/insufficient_space/.."));
    await expect(remote.upload("A.md", new Uint8Array(), { kind: "add" })).rejects.toBeInstanceOf(
      RemoteFullError,
    );
  });

  it("turns a name or path Dropbox won't take into RemoteRefusedError", async () => {
    for (const summary of ["path/disallowed_name/..", "path/malformed_path/.."]) {
      const { remote } = remoteWith(error(409, summary));
      await expect(remote.upload("A.md", new Uint8Array(), { kind: "add" })).rejects.toBeInstanceOf(
        RemoteRefusedError,
      );
    }
  });

  it("turns a download refused for the file itself into RemoteUnavailableError", async () => {
    for (const summary of [
      "path/restricted_content/..",
      "path/unsupported_content_type/.",
      "path/locked/",
      "unsupported_file/...",
    ]) {
      const { remote } = remoteWith(error(409, summary));
      await expect(remote.download("A.md")).rejects.toBeInstanceOf(RemoteUnavailableError);
    }
  });

  it("leaves every other failed download a failure of the pass", async () => {
    for (const [status, summary] of [
      [400, "Error in call to API function: path/locked/"],
      [401, "expired_access_token/"],
      [403, "path/restricted_content/"],
      [409, "path/other/.."],
      [409, "path/restricted_content_new/.."],
      [409, "something_new/.."],
      [429, "too_many_requests/"],
      [500, "path/locked/"],
    ] as const) {
      const { remote } = remoteWith(error(status, summary));
      await expect(remote.download("A.md")).rejects.toBeInstanceOf(DropboxHttpError);
    }
  });

  it("reads the same words as no such thing anywhere but in a download", async () => {
    const { remote } = remoteWith(error(409, "path/restricted_content/.."));
    await expect(remote.list()).rejects.toBeInstanceOf(DropboxHttpError);
  });

  it("downloads with the path in an ASCII-only header and reads the metadata back", async () => {
    const { remote, sent } = remoteWith(
      new Response(new Uint8Array([1, 2, 3]), {
        headers: { "Dropbox-API-Result": JSON.stringify(fileMeta("/Test/Café.md")) },
      }),
    );
    const got = await remote.download("Café.md");
    expect(sent[0].url).toBe("https://content.dropboxapi.com/2/files/download");
    expect(sent[0].headers["Dropbox-API-Arg"]).toBe('{"path":"/Test/Caf\\u00e9.md"}');
    expect(got.file.path).toBe("Café.md");
    expect(got.bytes).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("uploads only over the named revision, strictly, never renaming", async () => {
    const { remote, sent } = remoteWith(json(fileMeta("/Test/A.md", { rev: "0160" })));
    const file = await remote.upload("A.md", new Uint8Array([9]), { kind: "update", rev: "015f" });
    expect(JSON.parse(sent[0].headers["Dropbox-API-Arg"])).toEqual({
      path: "/Test/A.md",
      mode: { ".tag": "update", update: "015f" },
      autorename: false,
      mute: true,
      strict_conflict: true,
    });
    expect(file.rev).toBe("0160");
  });

  it("adds a new file only where nothing is", async () => {
    const { remote, sent } = remoteWith(error(409, "path/conflict/file/.."));
    await expect(remote.upload("A.md", new Uint8Array(), { kind: "add" })).rejects.toBeInstanceOf(
      RemoteConflictError,
    );
    expect(JSON.parse(sent[0].headers["Dropbox-API-Arg"]).mode).toBe("add");
  });

  it("says when a file was edited: the device's word, never later than its arrival", async () => {
    const times = async (client_modified?: string, server_modified?: string) => {
      const meta = fileMeta("/Test/A.md", { client_modified, server_modified });
      const { remote } = remoteWith(json({ entries: [meta], cursor: "C", has_more: false }));
      const [file] = (await remote.list()).entries;
      return "modified" in file ? file.modified : undefined;
    };
    const [early, late] = ["2026-12-01T09:00:00Z", "2026-12-05T09:00:00Z"];
    // Moved since (which only Dropbox's own time notes), then a device whose clock is fast.
    expect(await times(early, late)).toBe(Date.parse(early));
    expect(await times(late, early)).toBe(Date.parse(early));
    // A file with no date of its own.
    expect(await times("1970-01-01T00:00:00Z", late)).toBe(Date.parse(late));
    expect(await times()).toBeUndefined();
  });

  it("sends when a note was edited, in the whole seconds Dropbox takes", async () => {
    const { remote, sent } = remoteWith(json(fileMeta("/Test/A.md")));
    const at = Date.UTC(2026, 11, 1, 9, 30, 5, 900);
    await remote.upload("A.md", new Uint8Array([9]), { kind: "add" }, at);
    expect(JSON.parse(sent[0].headers["Dropbox-API-Arg"]).client_modified).toBe(
      "2026-12-01T09:30:05Z",
    );
  });

  it("refuses a file over the single-upload limit before sending it", async () => {
    const { remote, sent } = remoteWith();
    const big = { length: MAX_SINGLE_UPLOAD + 1 } as Uint8Array;
    await expect(remote.upload("Big.mov", big, { kind: "add" })).rejects.toBeInstanceOf(
      RemoteTooLargeError,
    );
    expect(sent).toHaveLength(0);
  });

  it("moves a file by its id, without renaming, and reports a missing source", async () => {
    const { remote, sent } = remoteWith(
      json({ metadata: fileMeta("/Test/B.md") }),
      error(409, "from_lookup/not_found/.."),
    );
    expect((await remote.move("id:a1", "B.md")).path).toBe("B.md");
    expect(sent[0].body).toEqual({
      from_path: "id:a1",
      to_path: "/Test/B.md",
      autorename: false,
    });
    await expect(remote.move("id:a1", "B.md")).rejects.toBeInstanceOf(RemoteNotFoundError);
  });

  it("deletes only the revision it saw", async () => {
    const { remote, sent } = remoteWith(json({ metadata: fileMeta("/Test/A.md") }));
    await remote.remove("A.md", "015f");
    expect(sent[0].body).toEqual({ path: "/Test/A.md", parent_rev: "015f" });
  });

  it("treats a folder that already exists as made", async () => {
    const { remote } = remoteWith(error(409, "path/conflict/folder/.."));
    await expect(remote.createFolder("Ideas")).resolves.toBeUndefined();
  });

  it("makes the vault's own folder", async () => {
    const { remote, sent } = remoteWith(json({ metadata: {} }));
    await remote.createFolder("");
    expect(sent[0].body).toEqual({ path: "/Test", autorename: false });
  });

  it("passes on rate limits with how long to wait", async () => {
    const { remote } = remoteWith(error(429, "too_many_requests/..", { "Retry-After": "7" }));
    const failure = await remote.list().catch((e) => e);
    expect(failure).toBeInstanceOf(DropboxHttpError);
    expect(failure.retryAfter).toBe(7);
  });

  it("long-polls the notify host without a token", async () => {
    const { remote, sent } = remoteWith(json({ changes: true, backoff: 5 }));
    expect(await remote.longpoll("C1")).toEqual({ changes: true, backoff: 5 });
    expect(sent[0].url).toBe("https://notify.dropboxapi.com/2/files/list_folder/longpoll");
    expect(sent[0].headers.Authorization).toBeUndefined();
    expect(sent[0].body).toEqual({ cursor: "C1", timeout: 30 });
  });

  it("finds whether any of some ids names a file here", async () => {
    const { remote, sent } = remoteWith(error(409, "path/not_found/"), json(fileMeta("A.md")));
    expect(await remote.holdsAnyOf(["id:gone", "id:abc"])).toBe(true);
    expect(sent.map((s) => s.body)).toEqual([{ path: "id:gone" }, { path: "id:abc" }]);
    const none = remoteWith(error(409, "path/not_found/"));
    expect(await none.remote.holdsAnyOf(["id:gone"])).toBe(false);
  });

  it("names the folders directly in the app folder, A to Z, across pages", async () => {
    const f = fakeFetch(
      json({
        entries: [
          { ".tag": "folder", path_display: "/work", path_lower: "/work" },
          fileMeta("/Loose.md"),
        ],
        cursor: "C1",
        has_more: true,
      }),
      json({
        entries: [{ ".tag": "folder", path_display: "/Personal", path_lower: "/personal" }],
        cursor: "C2",
        has_more: false,
      }),
    );
    const remote = createDropboxRemote({ root: "", token: async () => "T", fetch: f.fetch });
    expect(await remote.folders()).toEqual(["Personal", "work"]);
    expect(f.sent.map((s) => s.body)).toEqual([{ path: "", recursive: false }, { cursor: "C1" }]);
  });

  describe("whether a folder holds files", () => {
    const page = (entries: unknown[], cursor: string | null = null) =>
      json({ entries, cursor: cursor ?? "end", has_more: cursor !== null });
    const folder = { ".tag": "folder", path_display: "/Personal/a", path_lower: "/personal/a" };
    const at = (...answers: Response[]) => {
      const f = fakeFetch(...answers);
      const remote = createDropboxRemote({
        root: "/Personal",
        token: async () => "T",
        fetch: f.fetch,
      });
      return { remote, sent: f.sent };
    };

    it("lists that folder and those in it, and stops at the first file", async () => {
      const { remote, sent } = at(
        page([folder], "C1"),
        page([fileMeta("/Personal/a/b/Note.md")], "C2"),
      );
      expect(await remote.holdsFiles()).toBe(true);
      expect(sent.map((s) => s.body)).toEqual([
        { path: "/Personal", recursive: true, include_deleted: false },
        { cursor: "C1" },
      ]);
    });

    it("counts no folder and nothing hidden, and a folder not made yet as empty", async () => {
      const hidden = ["/Personal/.DS_Store", "/Personal/.boojy/pinned.json"].map((p) =>
        fileMeta(p),
      );
      expect(await at(page([folder, ...hidden])).remote.holdsFiles()).toBe(false);
      expect(await at(error(409, "path/not_found/")).remote.holdsFiles()).toBe(false);
    });

    it("fails rather than guess, and asks no further once unwanted", async () => {
      await expect(at(error(500, "oops")).remote.holdsFiles()).rejects.toThrow();
      const { remote, sent } = at(page([folder], "C1"));
      await remote.holdsFiles(() => false);
      expect(sent).toHaveLength(1);
    });
  });

  it("names the signed-in account, with its email", async () => {
    const { remote, sent } = remoteWith(
      json({ account_id: "dbid:A", email: "alex@example.com", email_verified: true }),
    );
    expect(await remote.account()).toEqual({ id: "dbid:A", email: "alex@example.com" });
    expect(sent[0].url).toBe("https://api.dropboxapi.com/2/users/get_current_account");
    expect(sent[0].body).toBeNull();
  });

  // Anyone can type someone else's address into a new account: unverified, it says nothing.
  it("gives no email that Dropbox hasn't verified", async () => {
    for (const over of [{ email_verified: false }, {}]) {
      const { remote } = remoteWith(
        json({ account_id: "dbid:A", email: "alex@example.com", ...over }),
      );
      expect(await remote.account()).toEqual({ id: "dbid:A", email: null });
    }
  });
});

describe("signing in", () => {
  // The browser may be signed in already: the page would answer with that account again.
  it("has Dropbox ask who it is only when another account is wanted", () => {
    const opts = { clientId: "c", redirectUri: "r", challenge: "x", state: "s" };
    const asked = (url: string) => new URL(url).searchParams.get("force_reauthentication");
    expect(asked(authorizeUrl(opts))).toBeNull();
    expect(asked(authorizeUrl({ ...opts, otherAccount: true }))).toBe("true");
  });

  it("makes a verifier and its S256 challenge", async () => {
    const { verifier, challenge } = await createPkce();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{64}$/);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const expected = btoa(String.fromCharCode(...new Uint8Array(digest)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(challenge).toBe(expected);
  });

  it("asks for an offline (refresh) token with PKCE", () => {
    const url = new URL(
      authorizeUrl({
        clientId: "KEY",
        redirectUri: "http://localhost:53682/callback",
        challenge: "CH",
        state: "S",
      }),
    );
    expect(url.origin + url.pathname).toBe("https://www.dropbox.com/oauth2/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "KEY",
      response_type: "code",
      code_challenge: "CH",
      code_challenge_method: "S256",
      token_access_type: "offline",
      redirect_uri: "http://localhost:53682/callback",
      state: "S",
    });
  });

  it("exchanges the code with the verifier and no secret", async () => {
    const f = fakeFetch(
      json({ access_token: "A", expires_in: 14400, refresh_token: "R", account_id: "dbid:1" }),
    );
    const tokens = await exchangeCode({
      clientId: "KEY",
      code: "CODE",
      verifier: "V",
      redirectUri: "http://localhost:53682/callback",
      fetch: f.fetch,
      now: () => 1000,
    });
    expect(f.sent[0].body).toEqual({
      grant_type: "authorization_code",
      code: "CODE",
      client_id: "KEY",
      code_verifier: "V",
      redirect_uri: "http://localhost:53682/callback",
    });
    expect(tokens).toEqual({
      accessToken: "A",
      expiresAt: 1000 + 14400 * 1000,
      refreshToken: "R",
      accountId: "dbid:1",
    });
  });

  it("refreshes the access token only near its expiry", async () => {
    let clock = 0;
    const f = fakeFetch(
      json({ access_token: "A1", expires_in: 3600 }),
      json({ access_token: "A2", expires_in: 3600 }),
    );
    const token = refreshingToken({
      clientId: "KEY",
      refreshToken: "R",
      fetch: f.fetch,
      now: () => clock,
    });
    expect(await token()).toBe("A1");
    clock = 3_000_000;
    expect(await token()).toBe("A1");
    clock = 3_550_000;
    expect(await token()).toBe("A2");
    expect(f.sent).toHaveLength(2);
    expect(f.sent[1].body).toEqual({
      grant_type: "refresh_token",
      refresh_token: "R",
      client_id: "KEY",
    });
  });

  it("asks for one access token when two calls need it at once", async () => {
    const f = fakeFetch(json({ access_token: "A1", expires_in: 3600 }));
    const token = refreshingToken({ clientId: "KEY", refreshToken: "R", fetch: f.fetch });
    expect(await Promise.all([token(), token()])).toEqual(["A1", "A1"]);
    expect(f.sent).toHaveLength(1);
  });

  it("asks again after a refresh that failed", async () => {
    const f = fakeFetch(
      json({ error: "temporarily_unavailable" }, { status: 503 }),
      json({ access_token: "A1", expires_in: 3600 }),
    );
    const token = refreshingToken({ clientId: "KEY", refreshToken: "R", fetch: f.fetch });
    await expect(Promise.all([token(), token()])).rejects.toThrow();
    expect(await token()).toBe("A1");
  });

  it("escapes every non-ASCII character in header JSON", () => {
    expect(headerJson({ path: "/日記 😀.md" })).toBe(
      '{"path":"/\\u65e5\\u8a18 \\ud83d\\ude00.md"}',
    );
  });
});
