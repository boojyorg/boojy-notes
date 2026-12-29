package org.boojy.notes;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Random;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** The copy from the journal to the picked folder (FolderAccessPlugin.write). */
public class JournalCopyTest {

    private static final int HEAD = 40;

    @Rule
    public TemporaryFolder folder = new TemporaryFolder();

    private File files;

    @Before
    public void storage() throws IOException {
        files = folder.newFolder("files");
    }

    /** An entry at `path`: a first line of HEAD bytes, then `size` more. */
    private byte[] entry(String path, int size) throws IOException {
        byte[] bytes = new byte[HEAD + size];
        new Random(size).nextBytes(bytes);
        Arrays.fill(bytes, 0, HEAD, (byte) 'x');
        bytes[HEAD - 1] = '\n';
        File file = new File(folder.getRoot(), path);
        file.getParentFile().mkdirs();
        Files.write(file.toPath(), bytes);
        return bytes;
    }

    private void refused(String from, long skip) {
        assertThrows(from + " at " + skip, IOException.class, () -> FolderAccessPlugin.openEntry(files, from, skip).close());
    }

    @Test
    public void copiesEveryByteAfterTheFirstLine() throws IOException {
        for (String from : new String[] { "journal/a", "locations/two/journal/a" }) {
            for (int size : new int[] { 0, 1, 65536, 3 * 1024 * 1024 + 7 }) {
                byte[] bytes = entry("files/" + from, size);
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                try (FileInputStream in = FolderAccessPlugin.openEntry(files, from, HEAD)) {
                    assertEquals(size, FolderAccessPlugin.copyRest(in, out));
                }
                assertArrayEquals(Arrays.copyOfRange(bytes, HEAD, HEAD + size), out.toByteArray());
            }
        }
    }

    @Test
    public void refusesAPlaceThatIsNotTheFirstLinesEnd() throws IOException {
        entry("files/journal/a", 10);
        for (long skip : new long[] { -1, 0, HEAD - 1, HEAD + 11 }) refused("journal/a", skip);
    }

    @Test
    public void refusesAnythingButAJournalEntryOfTheAppsOwn() throws IOException {
        entry("files/state/secrets.json", 10);
        entry("journal/outside", 10);
        entry("files-other/journal/a", 10);
        Files.createDirectories(new File(files, "journal/folder").toPath());
        Files.createSymbolicLink(new File(files, "journal/link").toPath(), new File(files, "state/secrets.json").toPath());
        for (String from : new String[] {
            null,
            "",
            "state/secrets.json",
            "journal/../state/secrets.json",
            "../journal/outside",
            "../files-other/journal/a",
            "journal",
            "journal/folder",
            "journal/link",
            "journal/missing"
        }) refused(from, HEAD);
    }
}
