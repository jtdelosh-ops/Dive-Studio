package org.divestudio.offline.test;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.ContentResolver;
import android.content.Intent;
import android.graphics.Rect;
import android.view.accessibility.AccessibilityNodeInfo;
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
    private boolean activate(AccessibilityNodeInfo node){
        if(!node.isVisibleToUser()||!node.isEnabled())return false;
        for(AccessibilityNodeInfo parent=node;parent!=null;parent=parent.getParent()){
            if(parent.isClickable()&&parent.performAction(AccessibilityNodeInfo.ACTION_CLICK))return true;
        }
        Rect rect=new Rect();node.getBoundsInScreen(rect);
        if(rect.isEmpty())return false;
        tap(rect.exactCenterX(),rect.exactCenterY());return true;
    }
    private boolean tapText(AccessibilityNodeInfo root,String label){
        for(AccessibilityNodeInfo node:root.findAccessibilityNodeInfosByText(label)){
            String text=String.valueOf(node.getText()),desc=String.valueOf(node.getContentDescription());
            if((label.equalsIgnoreCase(text)||label.equalsIgnoreCase(desc))&&activate(node))return true;
        }
        return false;
    }
    private boolean confirmSelection(AccessibilityNodeInfo root){
        for(AccessibilityNodeInfo node:root.findAccessibilityNodeInfosByViewId(root.getPackageName()+":id/action_menu_select"))
            if(activate(node))return true;
        return tapText(root,"Select")||tapText(root,"Open")||tapText(root,"Done")||tapText(root,"Use this file");
    }
    private void logControls(AccessibilityNodeInfo node){
        if(node==null)return;
        if(node.isVisibleToUser()&&(node.getText()!=null||node.getContentDescription()!=null))
            android.util.Log.i("DiveStudioQA","Picker: "+node.getViewIdResourceName()+" "+node.getText()+" / "+node.getContentDescription());
        for(int i=0;i<node.getChildCount();i++)logControls(node.getChild(i));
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
        js("document.getElementById('photoTab').click();document.querySelector('#files').scrollIntoView({block:'center',behavior:'instant'});" +
            "window.taps=[];for (const e of ['pointerdown','click','change']) document.addEventListener(e, t=>taps.push([e,t.target.id||t.target.className,t.clientX,t.clientY]),true)");
        Thread.sleep(400);
        String point=js("(()=>{const r=document.querySelector('#files').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2,devicePixelRatio].join(',')})()");
        String[] values=point.split(",");
        float scale=Float.parseFloat(values[2]);
        int[] origin=new int[2];runOnMainSync(()->web.getLocationOnScreen(origin));
        float x=origin[0]+Float.parseFloat(values[0])*scale;
        float y=origin[1]+Float.parseFloat(values[1])*scale;
        tap(x,y);
        String pkg="", seen="";boolean picked=false;
        for(int i=0;i<60;i++){
            Thread.sleep(400);
            AccessibilityNodeInfo root=getUiAutomation().getRootInActiveWindow();
            if(root==null)continue;
            pkg=String.valueOf(root.getPackageName());
            if(pkg.equals("org.divestudio.offline")){
                String detail=js("(()=>{const item=[...document.querySelectorAll('#list .item')].find(row=>row.innerText.includes('apk-picker-input'));return item?.querySelector('img')?item.innerText:item?.querySelector('small')?.innerText||''})()");
                if(detail.contains("160 × 120"))return;
                if(detail.contains("Skipped"))throw new AssertionError("File picker returned unreadable media: "+detail);
                if(i==9&&!picked)tapText(root,"Select media");
                if(i==16&&!picked)tap(x,y);
            }else if(pkg.contains("documentsui")){
                if(!seen.contains(pkg))seen+=pkg;
                if(i==6||i==24)logControls(root);
                if(picked&&confirmSelection(root))continue;
                if(!picked||i%12==0){
                    for(AccessibilityNodeInfo node:root.findAccessibilityNodeInfosByText("apk-picker-input")){
                        if(activate(node)){picked=true;break;}
                    }
                }
            }else if(!seen.contains(pkg))seen+=pkg+";";
        }
        throw new AssertionError("File picker failed: foreground="+pkg+" visited="+seen+" selected="+picked+
            " point="+point+" at "+x+","+y+" events="+js("JSON.stringify(window.taps)")+
            " items="+js("document.querySelector('#list').innerText"));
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
