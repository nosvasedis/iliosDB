package gr.iliosdb.print;

import android.app.*;
import android.content.*;
import android.hardware.usb.*;
import android.os.*;
import android.util.Base64;
import org.json.*;
import java.util.*;
import java.io.*;
import java.net.*;
import java.security.*;
import java.nio.charset.StandardCharsets;

public final class Bridge extends Service {
    static final String[] models={Wire.TSC,Wire.SATO};
    static volatile boolean running;
    static volatile String status="Σε αναμονή";
    private static final String endpoint="https://mtwkkzwveuskdcjkaiag.supabase.co/rest/v1/rpc/ilios_station";
    private static final String publishable="sb_publishable_wCP1B81ATC-jjMx99mq14A_3J18p_dO";
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("print",MODE_PRIVATE); }
    private static synchronized String token(Context c) {
        String t=prefs(c).getString("identity",null);
        if(t==null) {
            byte[] random=new byte[32]; new SecureRandom().nextBytes(random);
            t=Base64.encodeToString(random,Base64.NO_WRAP);
            if(!prefs(c).edit().putString("identity",t).commit()) throw new IllegalStateException();
        }
        return t;
    }
    static String fingerprint(Context c) {
        try {
            byte[] bytes=MessageDigest.getInstance("SHA-256").digest(token(c).getBytes(StandardCharsets.UTF_8));
            StringBuilder s=new StringBuilder();
            for(byte b:bytes) s.append(String.format(Locale.ROOT,"%02x",b&255));
            return s.toString();
        } catch(NoSuchAlgorithmException e){throw new AssertionError(e);}
    }
    static JSONObject rpc(Context c,String action,JSONObject args) throws Exception {
        HttpURLConnection conn=(HttpURLConnection)new URL(endpoint).openConnection();
        try {
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(6000);conn.setReadTimeout(12000);
            conn.setRequestMethod("POST");conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type","application/json");
            conn.setRequestProperty("apikey",publishable);
            JSONObject body=new JSONObject().put("token",token(c)).put("action",action).put("args",args);
            try(OutputStream out=conn.getOutputStream()) {out.write(body.toString().getBytes(StandardCharsets.UTF_8));}
            int rc=conn.getResponseCode();
            if(rc<200 || rc>=300) throw new IOException("HTTP "+rc);
            try(InputStream in=conn.getInputStream(); ByteArrayOutputStream data=new ByteArrayOutputStream()){
                byte[] buffer=new byte[8192]; int n;
                while((n=in.read(buffer))!=-1) {
                    if(data.size()+n>6500000) throw new IOException("Response too large");
                    data.write(buffer,0,n);
                }
                return new JSONObject(data.toString("UTF-8"));
            }
        } finally {conn.disconnect();}
    }
    static boolean testPassed(Context c,String id) {return prefs(c).getBoolean("tested."+id,false);}
    static int mode(Context c,String id) {return prefs(c).getInt("mode."+id,0);}
    static int density(Context c) {return prefs(c).getInt("density",Wire.DENSITY);}
    private UsbManager usb;
    private PowerManager.WakeLock wake;
    private Thread worker;
    private volatile boolean closing;
    private String last="";
    @Override public int onStartCommand(Intent intent,int flags,int startId) {
        if(worker!=null) return START_NOT_STICKY;
        usb=getSystemService(UsbManager.class);
        NotificationManager manager=getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("usb","Σταθμός USB",NotificationManager.IMPORTANCE_LOW));
        PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,Main.class),PendingIntent.FLAG_IMMUTABLE);
        startForeground(1,new Notification.Builder(this,"usb").setContentTitle("Ilios Print")
            .setContentText("Σταθμός USB · Άνοιγμα για διακοπή").setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentIntent(open).setOngoing(true).build());
        wake=getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"IliosPrint:USB");
        wake.acquire();
        running=true;status="Σύνδεση με iliosDB…";
        worker=new Thread(this::loop,"IliosUSB");
        worker.start();
        return START_NOT_STICKY;
    }
    private void print(JSONObject job,Map<String,UsbDevice> ready) throws Exception {
        String model=job.getString("model");
        UsbDevice d=ready.get(model);
        if(d==null || !d.equals(Usb.find(usb,model))) throw new IOException();
        JSONArray pages=job.getJSONArray("pages");
        int total=0;
        List<byte[]> packets=new ArrayList<>();
        for(int i=0;i<pages.length();i++) {
            JSONObject page=pages.getJSONObject(i);
            int count=page.getInt("count");
            if(count<1 || count>500-total) throw new IOException();
            byte[] packet=Wire.encode(model,Base64.decode(page.getString("bits"),Base64.DEFAULT),density(this));
            total+=count;
            for(int j=0;j<count;j++) packets.add(packet);
        }
        if(total==0) throw new IOException();
        try(Usb.Link link=new Usb.Link(usb,d,mode(this,model))){
            int index=0;
            for(byte[] packet:packets) {
                if(closing) throw new IOException();
                status=Wire.title(model)+" · "+(++index)+" / "+total;
                link.write(packet);
            }
        }
        last=" · USB παρέλαβε "+total+" ("+Wire.title(model)+")";
    }
    private void loop() {
        try {
            while(!closing) {
                Map<String,UsbDevice> ready=new HashMap<>();
                for(String m:models) {
                    UsbDevice d=Usb.find(usb,m);
                    if(testPassed(this,m) && Usb.ready(usb,d)) ready.put(m,d);
                }
                if(ready.isEmpty()) {status="Δεν υπάρχει διαθέσιμη δοκιμασμένη συσκευή USB";break;}
                JSONObject job;
                try {
                    job=rpc(this,"poll",new JSONObject().put("devices",new JSONArray(ready.keySet())));
                } catch(Exception e) {
                    status="Έλεγξε Wi-Fi και σύζευξη · Νέα προσπάθεια σε 12 δευτ.";
                    Thread.sleep(12000);continue;
                }
                if(job.has("id")) {
                    boolean ok=false;
                    try {print(job,ready);ok=true;}
                    catch(Exception failure) {status="Σφάλμα USB · Έλεγξε το χαρτί και το ιστορικό πριν ξαναστείλεις";}
                    try {
                        rpc(this,"finish",new JSONObject().put("id",job.getString("id")).put("state",ok?"spooled":"error"));
                    } catch(Exception error) {status="Χάθηκε η επιβεβαίωση · Έλεγξε το χαρτί πριν ξαναστείλεις";break;}
                    if(!ok) break;
                }
                status="Συνδεδεμένο · "+ready.size()+" USB"+last;
                Thread.sleep(4000);
            }
        } catch(InterruptedException stopped) {status="Ο σταθμός σταμάτησε";}
        catch(Exception e){status="Διακοπή σταθμού · Έλεγξε USB και ιστορικό";}
        finally {stopSelf();}
    }
    @Override public void onDestroy() {
        closing=true;
        if(worker!=null) worker.interrupt();
        if(wake!=null && wake.isHeld()) wake.release();
        running=false;
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) {return null;}
}
