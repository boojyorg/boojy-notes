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
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** The copy from the journal to the picked folder (FolderAccessPlugin.write). */
public class CopyAfterTest {

    @Rule
    public TemporaryFolder folder = new TemporaryFolder();

    private File entry(int size) throws IOException {
        byte[] bytes = new byte[size];
        new Random(size).nextBytes(bytes);
        File file = folder.newFile();
        Files.write(file.toPath(), bytes);
        return file;
    }

    @Test
    public void copiesEveryByteAfterTheFirstLine() throws IOException {
        for (int size : new int[] { 40, 41, 65536 + 40, 3 * 1024 * 1024 + 7 }) {
            File file = entry(size);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (FileInputStream in = new FileInputStream(file)) {
                assertEquals(size - 40, FolderAccessPlugin.copyAfter(in, 40, out));
            }
            assertArrayEquals(Arrays.copyOfRange(Files.readAllBytes(file.toPath()), 40, size), out.toByteArray());
        }
    }

    @Test
    public void refusesAnEntryCutShort() throws IOException {
        try (FileInputStream in = new FileInputStream(entry(10))) {
            assertThrows(IOException.class, () -> FolderAccessPlugin.copyAfter(in, 40, new ByteArrayOutputStream()));
        }
    }
}
