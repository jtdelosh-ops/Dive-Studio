package org.divestudio.offline;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
import android.widget.Toast;
import java.io.IOException;
import java.util.ArrayList;

public class StudioActivity extends Activity {
    static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final int PICK_FILES = 7;
    WebView web;
    private FileExports exports;
    private ValueCallback<Uri[]> selection;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setTag("studio-editor");
        android.widget.FrameLayout frame = new android.widget.FrameLayout(this);
        frame.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        frame.addView(web);
        setContentView(frame);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        web.setKeepScreenOn(true);
        exports = new FileExports(this);
        web.addJavascriptInterface(exports, "DiveStudioFiles");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true; // The packaged editor uses one page.
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                if (!"https".equals(uri.getScheme()) || !"appassets.androidplatform.net".equals(uri.getAuthority())
                    || path == null || !path.matches("/[a-zA-Z0-9_-]+(?:\\.[a-zA-Z0-9_-]+)*\\.(html|m?js|css|png|txt|webmanifest)"))
                    return missing();
                String file = path.substring(1);
                String type = file.endsWith(".js") || file.endsWith(".mjs") ? "text/javascript"
                    : file.endsWith(".css") ? "text/css" : file.endsWith(".png") ? "image/png"
                    : file.endsWith(".html") ? "text/html" : file.endsWith(".webmanifest") ? "application/manifest+json" : "text/plain";
                try { return new WebResourceResponse(type, file.endsWith(".png") ? null : "UTF-8", getAssets().open(file)); }
                catch (IOException e) { return missing(); }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (selection != null) selection.onReceiveValue(null);
                selection = callback;
                boolean multiple = params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(multiple ? "*/*" : "video/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
                if (multiple) picker.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
                try { startActivityForResult(picker, PICK_FILES); }
                catch (android.content.ActivityNotFoundException e) {
                    selection.onReceiveValue(null); selection = null;
                    Toast.makeText(StudioActivity.this,"No file picker is available.",Toast.LENGTH_LONG).show();
                }
                return true;
            }
        });
        web.loadUrl(ORIGIN + "/index.html");
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", null, null);
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_FILES || selection == null) return;
        ArrayList<Uri> files = new ArrayList<>();
        if (result == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) addContent(files, clip.getItemAt(i).getUri());
            else addContent(files, data.getData());
        }
        selection.onReceiveValue(files.isEmpty() ? null : files.toArray(new Uri[0]));
        selection = null;
    }
    private static void addContent(ArrayList<Uri> files, Uri uri) {
        if (uri != null && "content".equals(uri.getScheme())) files.add(uri);
    }

    @Override protected void onDestroy() {
        if (selection != null) selection.onReceiveValue(null);
        web.removeJavascriptInterface("DiveStudioFiles");
        web.destroy();
        exports.close();
        super.onDestroy();
    }
}
