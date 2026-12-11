package de.sport.spiele;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

/** Gibt der Kamera-App eine Datei, in die sie das Foto schreibt (ohne Kamera-Berechtigung der App). */
public class CamProvider extends ContentProvider {
    static final String AUTH = "de.sport.spiele.cam";

    static File file(android.content.Context c, String name) {
        File d = new File(c.getCacheDir(), "cam"); d.mkdirs();
        return new File(d, name.replaceAll("[^A-Za-z0-9._-]", "_"));
    }
    @Override public boolean onCreate() { return true; }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = file(getContext(), uri.getLastPathSegment());
        int m = mode.contains("w")
            ? ParcelFileDescriptor.MODE_READ_WRITE | ParcelFileDescriptor.MODE_CREATE | (mode.contains("t") ? ParcelFileDescriptor.MODE_TRUNCATE : 0)
            : ParcelFileDescriptor.MODE_READ_ONLY;
        return ParcelFileDescriptor.open(f, m);
    }
    @Override public Cursor query(Uri uri, String[] p, String s, String[] a, String o) {
        File f = file(getContext(), uri.getLastPathSegment());
        MatrixCursor c = new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
        c.addRow(new Object[]{f.getName(), f.length()});
        return c;
    }
    @Override public String getType(Uri uri) { return "image/jpeg"; }
    @Override public Uri insert(Uri uri, ContentValues v) { return null; }
    @Override public int delete(Uri uri, String s, String[] a) { return 0; }
    @Override public int update(Uri uri, ContentValues v, String s, String[] a) { return 0; }
}
