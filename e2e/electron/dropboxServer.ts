import http from "node:http";
import type { AddressInfo } from "node:net";
import {
  CursorResetError,
  keyOf,
  type ListPage,
  RemoteConflictError,
  type RemoteEntry,
  RemoteNotFoundError,
} from "../../src/sync/types";
import { FakeDropbox } from "../../tests/sync/fakes";

/**
 * Dropbox's API over HTTP on this computer, in front of the unit tests' fake,
 * for the app under test (`BOOJY_TEST_DROPBOX`). Each of Dropbox's hosts is
 * the first part of the path.
 */
export async function dropboxServer() {
  const dropbox = new FakeDropbox();
  let reachable = true;
  let signedIn = true;
  let email = "tester@example.com";
  const rel = (path: string) => path.replace(/^\//, "");
  const meta = (e: RemoteEntry) => ({
    ".tag": e.kind,
    path_display: `/${e.path}`,
    path_lower: `/${keyOf(e.path)}`,
    ...(e.kind === "file"
      ? {
          id: e.id,
          rev: e.rev,
          content_hash: e.hash,
          client_modified: e.modified ? new Date(e.modified).toISOString() : undefined,
        }
      : {}),
  });
  // A cursor carries the folder it lists ("" for all), which the fake knows nothing of.
  const page = (p: ListPage, root: string) => ({
    entries: p.entries.filter((e) => !root || keyOf(e.path).startsWith(`${root}/`)).map(meta),
    cursor: `${root}|${p.cursor}`,
    has_more: p.hasMore,
  });
  const goOn = async (cursor: string) => {
    const at = cursor.lastIndexOf("|");
    return page(await dropbox.listContinue(cursor.slice(at + 1)), cursor.slice(0, at));
  };

  // biome-ignore lint/suspicious/noExplicitAny: each endpoint's own arguments
  const answers: Record<string, (args: any, body: Buffer) => Promise<unknown>> = {
    "users/get_current_account": async () => ({
      account_id: "dbid:tester",
      email,
      email_verified: true,
    }),
    "files/list_folder": async ({ path, recursive }) => {
      const found = page(await dropbox.list(), keyOf(rel(path)));
      if (!recursive) found.entries = found.entries.filter((e) => !rel(e.path_lower).includes("/"));
      return found;
    },
    "files/list_folder/continue": async ({ cursor }) => goOn(cursor),
    "files/list_folder/longpoll": async ({ cursor }) => {
      const until = Date.now() + 5000;
      while (Date.now() < until) {
        if (!reachable) return { changes: false };
        if ((await goOn(cursor)).entries.length > 0) return { changes: true };
        await new Promise((r) => setTimeout(r, 50));
      }
      return { changes: false };
    },
    "files/create_folder_v2": async ({ path }) => dropbox.createFolder(rel(path)),
    "files/delete_v2": async ({ path, parent_rev }) => dropbox.remove(rel(path), parent_rev),
    "files/move_v2": async ({ from_path, to_path }) => ({
      metadata: meta(await dropbox.move(from_path, rel(to_path))),
    }),
    "files/upload": async ({ path, mode, client_modified }, body) =>
      meta(
        await dropbox.upload(
          rel(path),
          new Uint8Array(body),
          mode === "add" ? { kind: "add" } : { kind: "update", rev: mode.update },
          client_modified ? Date.parse(client_modified) : undefined,
        ),
      ),
  };

  const server = http.createServer(async (request, response) => {
    if (!reachable) return request.socket.destroy();
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    const [, host, ...rest] = (request.url ?? "").split("/");
    const endpoint = rest.join("/").replace(/^2\//, "");
    const send = (status: number, value: unknown) =>
      response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    try {
      // A sign-in begins again by a code from the browser, which mends it.
      // The wait for changes carries no sign-in, so it notices nothing.
      const again = body.toString().includes("grant_type=authorization_code");
      if (again) signedIn = true;
      if (!signedIn && !endpoint.endsWith("/longpoll")) {
        if (endpoint === "oauth2/token") return send(400, { error: "invalid_grant" });
        return send(401, { error_summary: "expired_access_token/" });
      }
      if (endpoint === "oauth2/token") {
        return send(200, {
          access_token: "access",
          expires_in: 14400,
          refresh_token: "refresh-secret",
          account_id: "dbid:tester",
        });
      }
      const header = request.headers["dropbox-api-arg"];
      const args = JSON.parse(header ? String(header) : body.toString() || "null");
      if (endpoint === "files/download") {
        const got = await dropbox.download(rel(args.path));
        response.writeHead(200, {
          "Dropbox-API-Result": JSON.stringify(meta(got.file)).replace(
            /[\u007f-\uffff]/g,
            (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
          ),
        });
        return response.end(got.bytes);
      }
      send(200, (await answers[endpoint](args, body)) ?? {});
    } catch (error) {
      const summary =
        error instanceof RemoteNotFoundError
          ? "path/not_found/"
          : error instanceof RemoteConflictError
            ? "path/conflict/"
            : error instanceof CursorResetError
              ? "reset/"
              : null;
      if (!summary) console.error("stand-in Dropbox:", host, endpoint, error);
      if (!response.destroyed) send(summary ? 409 : 500, { error_summary: summary ?? "error" });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    dropbox,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    /** The network goes, or comes back. */
    online(on: boolean) {
      reachable = on;
      if (!on) server.closeAllConnections();
    },
    /** Dropbox forgets the sign-in, as when the app is disconnected on dropbox.com. */
    signOut() {
      signedIn = false;
      server.closeAllConnections();
    },
    signsInAs(address: string) {
      email = address;
    },
    close() {
      reachable = false;
      server.closeAllConnections();
      server.close();
    },
  };
}
