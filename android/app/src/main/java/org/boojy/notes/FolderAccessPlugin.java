package org.boojy.notes;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.provider.MediaStore;
import android.system.Os;
import android.system.StructStat;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * A folder the user picks with Android's folder picker, for the notes
 * (src/phone/folderFiles.ts). Each method is one call to Android and decides
 * nothing: a file is named by its document id inside the picked tree, and the
 * page keeps the path → id map, the safe save and every rule.
 *
 * One call per file is about 30 ms here, so the two calls a start makes for
 * every note (`walk`, `readMany`) run on several threads: 500 notes read in
 * about a second, not a quarter of a minute.
 */
@CapacitorPlugin(name = "FolderAccess")
public class FolderAccessPlugin extends Plugin {

    /** The phone's own storage (and its SD card); a cloud app's folders are refused. */
    private static final String DEVICE = "com.android.externalstorage.documents";
    private static final String MISSING = "MISSING";
    private static final int THREADS = 8;
    private static final String[] COLUMNS = {
        Document.COLUMN_DOCUMENT_ID,
        Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE,
        Document.COLUMN_LAST_MODIFIED,
        Document.COLUMN_SIZE
    };

    private ContentResolver resolver() {
        return getContext().getContentResolver();
    }

    private static Uri tree(PluginCall call) {
        return Uri.parse(call.getString("tree"));
    }

    private static Uri doc(Uri tree, String id) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, id);
    }

    /** A file or folder that is not there is its own answer; anything else is an error. */
    private static void fail(PluginCall call, Exception e) {
        Throwable cause = e instanceof ExecutionException && e.getCause() != null ? e.getCause() : e;
        boolean missing =
            cause instanceof FileNotFoundException ||
            (cause instanceof IllegalArgumentException && String.valueOf(cause.getMessage()).contains("Missing file"));
        if (missing) call.reject(String.valueOf(cause), MISSING);
        else call.reject(String.valueOf(cause));
    }

    /**
     * Makes Documents/<name> through MediaStore, which needs no permission,
     * so the picker can open inside it. Answers the folder's document id.
     */
    @PluginMethod
    public void ensureDefault(PluginCall call) {
        String name = call.getString("name");
        JSObject out = new JSObject();
        out.put("initial", "primary:Documents/" + name);
        boolean made = false;
        if (Build.VERSION.SDK_INT >= 29) {
            try {
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, "boojy-notes-folder.txt");
                values.put(MediaStore.MediaColumns.MIME_TYPE, "text/plain");
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, "Documents/" + name);
                Uri probe = resolver().insert(MediaStore.Files.getContentUri("external"), values);
                if (probe != null) resolver().delete(probe, null, null);
                made = probe != null;
            } catch (Exception e) {
                made = false;
            }
        }
        out.put("made", made);
        call.resolve(out);
    }

    /** Opens the picker, at `initial` (a document id on the phone's storage) when given. */
    @PluginMethod
    public void pick(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION |
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        );
        String initial = call.getString("initial");
        if (initial != null && Build.VERSION.SDK_INT >= 26) {
            intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(DEVICE, initial));
        }
        startActivityForResult(call, intent, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        Intent data = result.getData();
        JSObject out = new JSObject();
        if (data == null || data.getData() == null) {
            out.put("picked", false);
            call.resolve(out);
            return;
        }
        Uri tree = data.getData();
        if (!DEVICE.equals(tree.getAuthority())) {
            out.put("picked", false);
            out.put("refused", "not-on-device");
            call.resolve(out);
            return;
        }
        resolver()
            .takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        out.put("picked", true);
        out.put("tree", tree.toString());
        out.put("root", DocumentsContract.getTreeDocumentId(tree));
        call.resolve(out);
    }

    /** The folders this install holds a read and write grant for. */
    @PluginMethod
    public void persisted(PluginCall call) {
        JSArray trees = new JSArray();
        for (UriPermission p : resolver().getPersistedUriPermissions()) {
            if (!p.isReadPermission() || !p.isWritePermission()) continue;
            if (!DEVICE.equals(p.getUri().getAuthority())) continue;
            JSObject o = new JSObject();
            o.put("tree", p.getUri().toString());
            o.put("root", DocumentsContract.getTreeDocumentId(p.getUri()));
            trees.put(o);
        }
        JSObject out = new JSObject();
        out.put("trees", trees);
        call.resolve(out);
    }

    /** Gives a folder's grant back: one that is gone, once another was chosen in its place. */
    @PluginMethod
    public void release(PluginCall call) {
        try {
            resolver()
                .releasePersistableUriPermission(tree(call), Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException e) {
            // Not held any more: the answer asked for.
        }
        call.resolve();
    }

    private List<JSONObject> children(Uri tree, String parent) throws Exception {
        List<JSONObject> entries = new ArrayList<>();
        Uri uri = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parent);
        try (Cursor c = resolver().query(uri, COLUMNS, null, null, null)) {
            if (c == null) throw new FileNotFoundException("no listing for " + parent);
            while (c.moveToNext()) {
                JSONObject e = new JSONObject();
                e.put("id", c.getString(0));
                e.put("name", c.getString(1));
                e.put("dir", Document.MIME_TYPE_DIR.equals(c.getString(2)));
                e.put("mtime", c.getLong(3));
                e.put("size", c.getLong(4));
                entries.add(e);
            }
        }
        return entries;
    }

    /** One folder's entries. */
    @PluginMethod
    public void list(PluginCall call) {
        try {
            JSArray entries = new JSArray();
            for (JSONObject e : children(tree(call), call.getString("id"))) entries.put(e);
            JSObject out = new JSObject();
            out.put("entries", entries);
            call.resolve(out);
        } catch (Exception e) {
            fail(call, e);
        }
    }

    /**
     * Everything under a folder in one call, a level at a time, each level's
     * folders asked together. An entry carries `path`, relative to the folder.
     * A folder whose name starts with a dot is listed and not entered.
     */
    @PluginMethod
    public void walk(PluginCall call) {
        ExecutorService pool = Executors.newFixedThreadPool(THREADS);
        try {
            Uri tree = tree(call);
            JSArray all = new JSArray();
            List<String[]> level = new ArrayList<>();
            level.add(new String[] { call.getString("id"), "" });
            while (!level.isEmpty()) {
                List<Future<List<JSONObject>>> asked = new ArrayList<>();
                for (String[] dir : level) asked.add(pool.submit(() -> children(tree, dir[0])));
                List<String[]> next = new ArrayList<>();
                for (int d = 0; d < level.size(); d++) {
                    String path = level.get(d)[1];
                    for (JSONObject e : asked.get(d).get()) {
                        String name = e.getString("name");
                        String at = path.isEmpty() ? name : path + "/" + name;
                        e.put("path", at);
                        all.put(e);
                        if (e.getBoolean("dir") && !name.startsWith(".")) next.add(new String[] { e.getString("id"), at });
                    }
                }
                level = next;
            }
            JSObject out = new JSObject();
            out.put("entries", all);
            call.resolve(out);
        } catch (Exception e) {
            fail(call, e);
        } finally {
            pool.shutdown();
        }
    }

    /** Which file is open, at what size and modified time: another answer means other bytes. */
    private static String stamp(ParcelFileDescriptor pfd) throws Exception {
        StructStat s = Os.fstat(pfd.getFileDescriptor());
        long nanos = Build.VERSION.SDK_INT >= 27 ? s.st_mtim.tv_nsec : 0;
        return s.st_ino + ":" + s.st_size + ":" + s.st_mtime + "." + nanos;
    }

    /**
     * A file's bytes from an offset, to its end or until `room`, shared with
     * the files read beside it, is used up. Asked before the file is opened,
     * so one with no room costs nothing.
     */
    private JSONObject readPart(Uri uri, long from, AtomicInteger room) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        boolean end = false;
        String stamp = "";
        if (room.get() > 0) {
            try (ParcelFileDescriptor pfd = resolver().openFileDescriptor(uri, "r")) {
                if (pfd == null) throw new IOException("no answer for " + uri);
                stamp = stamp(pfd);
                try (FileInputStream in = new FileInputStream(pfd.getFileDescriptor())) {
                    in.getChannel().position(from);
                    byte[] buffer = new byte[16384];
                    while (!end) {
                        int mine = Math.min(buffer.length, room.getAndAdd(-buffer.length));
                        int n = mine > 0 ? in.read(buffer, 0, mine) : 0;
                        room.addAndGet(buffer.length - Math.max(n, 0));
                        if (mine <= 0) break;
                        if (n < 0) end = true;
                        else bytes.write(buffer, 0, n);
                    }
                }
            }
        }
        JSONObject part = new JSONObject();
        part.put("data", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
        part.put("end", end);
        part.put("stamp", stamp);
        return part;
    }

    /**
     * Android's own word that this file is not there. Any other failure to
     * open it (too many files open, no permission, the picked folder itself
     * gone) can arrive as the same exception and must not read as a deletion.
     */
    private static boolean gone(Exception e, String id) {
        return String.valueOf(e.getMessage()).contains("Missing file for " + id + " ");
    }

    /**
     * Many files in one call, `limit` bytes of them in all, whatever sizes
     * they were listed at: the answer is built in this app's memory, several
     * times over. A file that did not fit is answered as far as it got
     * (`end` false) and asked for again from there; null for one that is gone.
     */
    @PluginMethod
    public void readMany(PluginCall call) {
        ExecutorService pool = Executors.newFixedThreadPool(THREADS);
        try {
            Uri tree = tree(call);
            JSONArray files = call.getArray("files");
            AtomicInteger room = new AtomicInteger(call.getInt("limit"));
            List<Future<JSONObject>> asked = new ArrayList<>();
            for (int i = 0; i < files.length(); i++) {
                String id = files.getJSONObject(i).getString("id");
                long from = files.getJSONObject(i).getLong("from");
                asked.add(
                    pool.submit(() -> {
                        try {
                            return readPart(doc(tree, id), from, room);
                        } catch (FileNotFoundException | IllegalArgumentException e) {
                            if (gone(e, id)) return null;
                            throw e;
                        }
                    })
                );
            }
            JSArray parts = new JSArray();
            for (Future<JSONObject> f : asked) {
                JSONObject one = f.get();
                parts.put(one == null ? JSONObject.NULL : one);
            }
            JSObject out = new JSObject();
            out.put("parts", parts);
            call.resolve(out);
        } catch (Exception e) {
            fail(call, e);
        } finally {
            pool.shutdown();
        }
    }

    /**
     * A journal entry open at its bytes, `skip` into it. Everything that can be
     * wrong with it is found here, before the file it is for is emptied: it is
     * a file of a `journal` folder in the app's private storage (`files`), and
     * `skip` is the end of its first line, which says what the bytes are.
     */
    static FileInputStream openEntry(File files, String from, long skip) throws IOException {
        if (from == null) throw new IOException("no journal entry named");
        File root = files.getCanonicalFile();
        File entry = new File(root, from).getCanonicalFile();
        File folder = entry.getParentFile();
        if (
            !entry.getPath().startsWith(root.getPath() + File.separator) ||
            folder == null ||
            !folder.getName().equals("journal") ||
            !entry.isFile()
        ) throw new IOException("not a journal entry: " + from);
        FileInputStream in = new FileInputStream(entry);
        try {
            if (skip < 1 || skip > in.getChannel().size()) throw new IOException(from + " has no byte " + skip);
            in.getChannel().position(skip - 1);
            if (in.read() != '\n') throw new IOException(from + " has no line that ends at " + skip);
            return in;
        } catch (IOException e) {
            in.close();
            throw e;
        }
    }

    /**
     * What is left of `in`, a buffer at a time, however large it is. Fewer
     * bytes than it held, or more, is an error: never a file cut short.
     */
    static long copyRest(FileInputStream in, OutputStream out) throws IOException {
        long size = in.getChannel().size() - in.getChannel().position();
        byte[] buffer = new byte[65536];
        long copied = 0;
        for (int n; (n = in.read(buffer)) >= 0; copied += n) out.write(buffer, 0, n);
        if (copied != size) throw new IOException(copied + " bytes copied of " + size);
        return size;
    }

    private JSObject described(Uri made) {
        JSObject out = new JSObject();
        out.put("id", DocumentsContract.getDocumentId(made));
        try (Cursor c = resolver().query(made, new String[] { Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) out.put("name", c.getString(0));
        }
        return out;
    }

    /**
     * A new empty file, or a folder (`dir`), under `parent`. Android
     * picks another name when this one is taken, so the answer carries the
     * name it got.
     */
    @PluginMethod
    public void create(PluginCall call) {
        Uri made = null;
        try {
            Uri tree = tree(call);
            boolean dir = Boolean.TRUE.equals(call.getBoolean("dir", false));
            made = DocumentsContract.createDocument(
                resolver(),
                doc(tree, call.getString("parent")),
                dir ? Document.MIME_TYPE_DIR : "application/octet-stream",
                call.getString("name")
            );
            if (made == null) {
                call.reject("createDocument answered nothing");
                return;
            }
            call.resolve(described(made));
        } catch (Exception e) {
            // Made, but the page will never know it: an empty file nobody asked for.
            try {
                if (made != null) DocumentsContract.deleteDocument(resolver(), made);
            } catch (Exception left) {
                // The failure said is the first one.
            }
            fail(call, e);
        }
    }

    /**
     * A file's bytes replaced where it is, flushed to the disk, by those of
     * `from`, in the app's private storage, after its first `skip`: the page
     * put them there a part at a time (the journal). Not whole-or-nothing on
     * its own. `from` is open, and checked, before the file is emptied.
     */
    @PluginMethod
    public void write(PluginCall call) {
        JSObject answer = new JSObject();
        try (FileInputStream in = openEntry(getContext().getFilesDir(), call.getString("from"), call.getInt("skip", 0))) {
            try (
                ParcelFileDescriptor pfd = resolver().openFileDescriptor(doc(tree(call), call.getString("id")), "wt");
                FileOutputStream out = new FileOutputStream(pfd.getFileDescriptor())
            ) {
                answer.put("size", copyRest(in, out));
                out.getFD().sync();
            }
        } catch (Exception e) {
            fail(call, e);
            return;
        }
        call.resolve(answer);
    }

    /** Within its folder. Android picks another name when this one is taken: see the answer's. */
    @PluginMethod
    public void rename(PluginCall call) {
        try {
            Uri renamed = DocumentsContract.renameDocument(resolver(), doc(tree(call), call.getString("id")), call.getString("name"));
            if (renamed == null) {
                call.reject("renameDocument answered nothing");
                return;
            }
            call.resolve(described(renamed));
        } catch (Exception e) {
            fail(call, e);
        }
    }

    /** To another folder of the same tree, its name kept. */
    @PluginMethod
    public void move(PluginCall call) {
        try {
            Uri tree = tree(call);
            Uri moved = DocumentsContract.moveDocument(
                resolver(),
                doc(tree, call.getString("id")),
                doc(tree, call.getString("from")),
                doc(tree, call.getString("to"))
            );
            if (moved == null) {
                call.reject("moveDocument answered nothing");
                return;
            }
            call.resolve(described(moved));
        } catch (Exception e) {
            fail(call, e);
        }
    }

    /** A file, or a folder with everything in it: the page checks a folder is empty first. */
    @PluginMethod
    public void remove(PluginCall call) {
        try {
            if (!DocumentsContract.deleteDocument(resolver(), doc(tree(call), call.getString("id")))) {
                call.reject("deleteDocument answered false");
                return;
            }
            call.resolve();
        } catch (Exception e) {
            fail(call, e);
        }
    }
}
