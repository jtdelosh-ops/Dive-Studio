package org.divestudio.offline.test;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.ContentResolver;
import android.content.Intent;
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

    private void tap(float x,float y) {
        long start=SystemClock.uptimeMillis();
        for(int action:new int[]{MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP}){
            MotionEvent event=MotionEvent.obtain(start,SystemClock.uptimeMillis(),action,x,y,0);
            event.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);
            getUiAutomation().injectInputEvent(event,true);
            event.recycle();
            SystemClock.sleep(75);
        }
    }
    private void choosePhoto() throws Exception {
        ContentResolver resolver=getTargetContext().getContentResolver();
        ContentValues row=new ContentValues();
        row.put(MediaStore.MediaColumns.DISPLAY_NAME,"apk-picker-input.png");
        row.put(MediaStore.MediaColumns.MIME_TYPE,"image/png");
        row.put(MediaStore.MediaColumns.IS_PENDING,1);
        Uri photo=resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,row);
        if(photo==null)throw new AssertionError("Could not prepare picker input.");
        Bitmap bitmap=Bitmap.createBitmap(160,120,Bitmap.Config.ARGB_8888);
        bitmap.eraseColor(0xff28758e);
        try(OutputStream stream=resolver.openOutputStream(photo)){
            bitmap.compress(Bitmap.CompressFormat.PNG,100,stream);
        }finally{bitmap.recycle();}
        ContentValues ready=new ContentValues();ready.put(MediaStore.MediaColumns.IS_PENDING,0);
        resolver.update(photo,ready,null,null);
        // Supply the system picker's result through Instrumentation. DocumentsUI's labels,
        // thumbnail preview actions and layout vary between Android system images.
        final java.util.concurrent.atomic.AtomicBoolean requested=new java.util.concurrent.atomic.AtomicBoolean();
        ActivityMonitor picker=new ActivityMonitor(){
            @Override public ActivityResult onStartActivity(Intent intent){
                if(!Intent.ACTION_OPEN_DOCUMENT.equals(intent.getAction()))return null;
                if(!intent.hasCategory(Intent.CATEGORY_OPENABLE)||!intent.getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE,false))
                    throw new AssertionError("Unexpected picker settings.");
                requested.set(true);
                Intent result=new Intent().setData(photo).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                return new ActivityResult(Activity.RESULT_OK,result);
            }
        };
        addMonitor(picker);
        try {
            js("document.getElementById('photoTab').click();document.querySelector('#files').scrollIntoView({block:'center',behavior:'instant'})");
            Thread.sleep(400);
            String point=js("(()=>{const r=document.querySelector('#files').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2,devicePixelRatio].join(',')})()");
            String[] values=point.split(",");
            float scale=Float.parseFloat(values[2]);
            int[] origin=new int[2];runOnMainSync(()->web.getLocationOnScreen(origin));
            tap(origin[0]+Float.parseFloat(values[0])*scale,origin[1]+Float.parseFloat(values[1])*scale);
            String detail="";
            for(int i=0;i<80;i++){
                Thread.sleep(250);
                detail=js("(()=>{const item=[...document.querySelectorAll('#list .item')].find(row=>row.innerText.includes('apk-picker-input'));return item?.querySelector('img')?item.innerText:item?.querySelector('small')?.innerText||''})()");
                if(requested.get()&&detail.contains("160 × 120"))return;
                if(detail.contains("Skipped"))break;
            }
            throw new AssertionError("Storage photo import failed: document picker requested="+requested.get()+" decoded="+detail);
        } finally { removeMonitor(picker); }
    }

    @Override public void onStart() {
        Bundle report=new Bundle();
        try {
            Intent launch=getTargetContext().getPackageManager().getLaunchIntentForPackage("org.divestudio.offline");
            Activity activity=startActivitySync(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            runOnMainSync(() -> web=(WebView)activity.findViewById(android.R.id.content).findViewWithTag("studio-editor"));
            int retries=0;
            while(!"Offline ready".equals(js("document.querySelector('#offline')?.textContent"))){
                if(++retries>120)throw new AssertionError("Offline launch failed: "+js("document.body?.innerText?.slice(0,250)"));
                Thread.sleep(500);
            }
            android.util.Log.i("DiveStudioQA","Offline editor opened.");
            js("window.testClip="+JSONObject.quote(Base64.encodeToString(asset("synthetic-motion.mp4"),Base64.NO_WRAP))+";void 0");
            js(new String(asset("smoke.js"),StandardCharsets.UTF_8));
            String stage="";
            long deadline=System.currentTimeMillis()+240000;
            while(System.currentTimeMillis()<deadline){
                String observed=js("window.offlineTestResult");
                if(!stage.equals(observed))android.util.Log.i("DiveStudioQA",observed);
                stage=observed;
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
            android.util.Log.i("DiveStudioQA","Offline JPEG and trimmed MP4 saved to Downloads.");
            choosePhoto();
            report.putString("result","OFFLINE_APK_PASS");
            finish(Activity.RESULT_OK,report);
        } catch(Throwable e){
            report.putString("result","OFFLINE_APK_FAIL: "+android.util.Log.getStackTraceString(e));
            finish(Activity.RESULT_CANCELED,report);
        }
    }
}
