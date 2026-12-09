package org.divestudio.offline.test;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;
import org.json.JSONTokener;

public final class OfflineTest extends Instrumentation {
    private WebView web;

    @Override public void onCreate(Bundle args) { super.onCreate(args); start(); }

    private byte[] asset(String name) throws Exception {
        try (InputStream stream=getContext().getAssets().open(name);
             ByteArrayOutputStream bytes=new ByteArrayOutputStream()) {
            byte[] buffer=new byte[16384]; int count;
            while ((count=stream.read(buffer))!=-1) bytes.write(buffer,0,count);
            return bytes.toByteArray();
        }
    }

    private String js(String script) throws Exception {
        ArrayBlockingQueue<String> result = new ArrayBlockingQueue<>(1);
        runOnMainSync(() -> web.evaluateJavascript(script, value -> result.offer(value==null?"null":value)));
        String json=result.poll(15,TimeUnit.SECONDS);
        if(json==null)throw new AssertionError("WebView did not respond.");
        return String.valueOf(new JSONTokener(json).nextValue());
    }

    @Override public void onStart() {
        Bundle report=new Bundle();
        try {
            Intent launch=getTargetContext().getPackageManager().getLaunchIntentForPackage("org.divestudio.offline");
            Activity activity=startActivitySync(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            runOnMainSync(() -> web=(WebView)((android.view.ViewGroup)activity.findViewById(android.R.id.content)).getChildAt(0));
            int retries=0;
            while(!"Offline ready".equals(js("document.querySelector('#offline')?.textContent"))){
                if(++retries>120)throw new AssertionError("Offline launch failed: "+js("document.body?.innerText?.slice(0,250)"));
                Thread.sleep(500);
            }
            js("window.testClip="+JSONObject.quote(Base64.encodeToString(asset("synthetic-motion.mp4"),Base64.NO_WRAP)));
            js(new String(asset("smoke.js"),StandardCharsets.UTF_8));
            String stage="";
            long deadline=System.currentTimeMillis()+240000;
            while(System.currentTimeMillis()<deadline){
                stage=js("window.offlineTestResult");
                if(stage.equals("passed")||stage.startsWith("ERROR"))break;
                Thread.sleep(500);
            }
            if(!stage.equals("passed"))throw new AssertionError(stage);
            ContentResolver resolver=getTargetContext().getContentResolver();
            try (Cursor files=resolver.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    new String[]{"_display_name","_size","is_pending"}, "relative_path=?",
                    new String[]{"Download/Dive Studio/"}, null)){
                boolean jpeg=false,mp4=false;
                while(files!=null&&files.moveToNext()){
                    if(files.getLong(1)<=0||files.getInt(2)!=0)continue;
                    String name=files.getString(0);
                    jpeg|=name.startsWith("apk-qa-photo_")&&name.endsWith(".jpg");
                    mp4|=name.startsWith("apk-qa-clip_trimmed")&&name.endsWith(".mp4");
                }
                if(!jpeg||!mp4)throw new AssertionError("Expected completed JPEG and trimmed MP4 in Downloads.");
            }
            report.putString("result","OFFLINE_APK_PASS");
            finish(Activity.RESULT_OK,report);
        } catch(Throwable e){
            report.putString("result","OFFLINE_APK_FAIL: "+android.util.Log.getStackTraceString(e));
            finish(Activity.RESULT_CANCELED,report);
        }
    }
}
