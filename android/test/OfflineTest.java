package org.divestudio.offline.test;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.ContentValues;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.database.Cursor;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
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

    // Supply an actual content URI as the Android document picker's result.
    // The tap, chooser request, Activity result, WebView File and editor are real.
    private void choosePhoto() throws Exception {
        ContentResolver resolver=getTargetContext().getContentResolver();
        ContentValues row=new ContentValues();
        row.put(MediaStore.MediaColumns.DISPLAY_NAME,"apk-qa-photo.png");
        row.put(MediaStore.MediaColumns.MIME_TYPE,"image/png");
        Uri photo=resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,row);
        if(photo==null)throw new AssertionError("Could not prepare picker input.");
        Bitmap bitmap=Bitmap.createBitmap(160,120,Bitmap.Config.ARGB_8888);
        bitmap.eraseColor(0xff28758e);
        try(OutputStream stream=resolver.openOutputStream(photo)){
            bitmap.compress(Bitmap.CompressFormat.PNG,100,stream);
        }finally{bitmap.recycle();}
        IntentFilter filter=new IntentFilter(Intent.ACTION_OPEN_DOCUMENT);
        filter.addCategory(Intent.CATEGORY_OPENABLE);filter.addDataType("*/*");
        ActivityMonitor monitor=addMonitor(filter,new ActivityResult(Activity.RESULT_OK,new Intent().setData(photo)),true);
        try{
            js("document.querySelector('label.pick').scrollIntoView({block:'center'})");
            Thread.sleep(200);
            String coords=js("(()=>{const r=document.querySelector('label.pick').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2,devicePixelRatio].join(',')})()");
            String[] values=coords.split(",");
            float scale=Float.parseFloat(values[2]);
            float x=Float.parseFloat(values[0])*scale+web.getPaddingLeft();
            float y=Float.parseFloat(values[1])*scale+web.getPaddingTop();
            long t=SystemClock.uptimeMillis();
            for(int action:new int[]{MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP}){
                runOnMainSync(()->{
                    MotionEvent ev=MotionEvent.obtain(t,SystemClock.uptimeMillis(),action,x,y,0);
                    ev.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);
                    web.dispatchTouchEvent(ev); ev.recycle();
                });
                Thread.sleep(80);
            }
            for(int i=0;i<80;i++){
                if("true".equals(js("!document.querySelector('#process').disabled")))break;
                Thread.sleep(100);
            }
            if(monitor.getHits()==0||!"true".equals(js("!document.querySelector('#process').disabled")))
                throw new AssertionError("Document picker import failed: hits="+monitor.getHits()+" "+js("document.querySelector('#list').innerText"));
        }finally{removeMonitor(monitor);}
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
            choosePhoto();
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
