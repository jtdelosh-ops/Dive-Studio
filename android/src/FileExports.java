package org.divestudio.offline;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;
import java.io.IOException;
import java.io.OutputStream;

/** Publishes each completed file atomically into Downloads/Dive Studio. */
public final class FileExports {
    private final StudioActivity activity;
    private final ContentResolver resolver;
    private Uri pending;
    private OutputStream stream;
    private String mime;
    private long length, expected;
    private boolean destroyed;

    FileExports(StudioActivity activity) {
        this.activity = activity;
        resolver = activity.getContentResolver();
    }

    @JavascriptInterface public synchronized boolean begin(String name, String type, long bytes) {
        if (destroyed || pending != null || bytes <= 0 || name.length() > 240 || name.isEmpty()
            || name.startsWith(".") || name.matches(".*[/\\\\\\p{Cntrl}].*")) return false;
        if (!(type.equals("image/jpeg") && name.endsWith(".jpg"))
            && !(type.equals("video/mp4") && name.endsWith(".mp4"))
            && !(type.equals("application/zip") && name.endsWith(".zip"))) return false;
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, type);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Dive Studio");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        try {
            pending = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (pending == null) return false;
            stream = resolver.openOutputStream(pending, "w");
            if (stream == null) throw new IOException();
            length = 0; expected = bytes; mime = type;
            return true;
        } catch (Exception e) { abort(); return false; }
    }

    @JavascriptInterface public synchronized boolean append(String encoded) {
        if (pending == null || encoded.length() > 131072) return false;
        try {
            byte[] bytes = Base64.decode(encoded, Base64.NO_WRAP);
            if (length + bytes.length > expected) throw new IOException();
            stream.write(bytes); length += bytes.length;
            return true;
        } catch (Exception e) { abort(); return false; }
    }

    @JavascriptInterface public synchronized boolean finish(boolean share) {
        if (pending == null || length != expected) { abort(); return false; }
        try {
            stream.close(); stream = null;
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.IS_PENDING, 0);
            if (resolver.update(pending, values, null, null) != 1) throw new IOException();
            Uri saved = pending; String type = mime;
            pending = null;
            activity.runOnUiThread(() -> {
                if (activity.isDestroyed() || activity.isFinishing()) return;
                Toast.makeText(activity, "Saved to Downloads/Dive Studio", Toast.LENGTH_LONG).show();
                if (share) {
                    Intent send = new Intent(Intent.ACTION_SEND).setType(type)
                        .putExtra(Intent.EXTRA_STREAM, saved).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    send.setClipData(ClipData.newRawUri("Dive Studio export", saved));
                    activity.startActivity(Intent.createChooser(send, "Share a copy"));
                }
            });
            return true;
        } catch (Exception e) { abort(); return false; }
    }

    @JavascriptInterface public synchronized void abort() {
        if (stream != null) try { stream.close(); } catch (IOException ignored) { }
        if (pending != null) try { resolver.delete(pending, null, null); } catch (RuntimeException ignored) { }
        pending = null; stream = null;
    }

    synchronized void close() { destroyed = true; abort(); }
}
