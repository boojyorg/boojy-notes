// Test entry for the real Electron main process. It points userData at a
// throwaway directory *before* the app's own main module runs (the config,
// settings and note-index files all hang off userData), then hands over to the
// built app unchanged. Launched by the Playwright harness, never by users.
import os from "node:os";
import path from "node:path";
import { app, shell } from "electron";

const userData = process.env.BOOJY_TEST_USERDATA;
if (!userData) throw new Error("BOOJY_TEST_USERDATA must point at a temp directory");
app.setPath("userData", userData);
// A first-run test lets the app make its default folder, which lives under
// Documents; pointed at a temp directory so no test touches the real one.
const documents = process.env.BOOJY_TEST_DOCUMENTS;
if (documents) app.setPath("documents", documents);

// Where Dropbox's own app says its folder is (electron/dropboxFolders.ts): a
// temp home always, so no test reads this computer's Dropbox.
const home = path.join(path.dirname(userData), "home");
os.homedir = () => home;
process.env.APPDATA = home;
process.env.LOCALAPPDATA = home;

// No test opens the browser of whoever runs it; one that looks for a page puts
// its own here.
shell.openExternal = async () => {};

await import("../../dist-electron/main.js");
