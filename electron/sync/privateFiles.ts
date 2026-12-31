import fs from "node:fs";
import path from "node:path";
import type { SyncFiles } from "../../src/sync/syncWorker";
import { writeFileAtomic } from "../atomicWrite.js";

/** Electron's `safeStorage`, as much as is used of it. */
export interface Sealer {
  available(): boolean;
  seal(text: string): Buffer;
  open(bytes: Buffer): string;
}

/** The sign-in: sealed with the system's own key store, or kept only while the app runs. */
const SEALED = "state/dropbox.json";
/** Of use only to the sign-in under way, whose answer comes to this very run of the app. */
const PASSING = "state/sign-in.json";

/**
 * One storage location's private files, under `dir` (in userData, never in
 * the vault). The Dropbox sign-in is never written as it is: where the system
 * has no key store (some Linux desktops) it lasts until the app quits, and
 * the person signs in again.
 */
export function createPrivateFiles(
  dir: string,
  sealer: Sealer,
  /** Outlives this: the location may be closed and opened again before the app quits. */
  memory = new Map<string, Uint8Array>(),
): SyncFiles {
  const at = (rel: string) => path.join(dir, ...rel.split("/"));
  const inMemory = (rel: string) => rel === PASSING || (rel === SEALED && !sealer.available());

  return {
    async read(rel) {
      if (inMemory(rel)) return memory.get(rel) ?? null;
      let bytes: Buffer;
      try {
        bytes = await fs.promises.readFile(at(rel));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
      return rel === SEALED ? new TextEncoder().encode(sealer.open(bytes)) : new Uint8Array(bytes);
    },
    async write(rel, bytes) {
      if (inMemory(rel)) {
        memory.set(rel, bytes);
        return;
      }
      fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
      writeFileAtomic(
        at(rel),
        rel === SEALED ? sealer.seal(new TextDecoder().decode(bytes)) : bytes,
      );
    },
    async remove(rel) {
      memory.delete(rel);
      // One sealed while the key store worked goes too.
      await fs.promises.rm(at(rel), { force: true });
    },
    async exists(rel) {
      return memory.has(rel) || fs.existsSync(at(rel));
    },
  };
}
