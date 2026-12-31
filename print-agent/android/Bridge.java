package gr.iliosdb.print;

import android.app.*;
import android.content.*;
import android.hardware.usb.*;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.*;
import android.util.Base64;
import org.json.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantLock;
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
    /** The server answered and said no: this phone is not paired, or the request is not valid. */
    static final class Refused extends IOException {Refused(String m) {super(m);}}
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
            if(rc<200 || rc>=300) {if(Flow.refused(rc)) throw new Refused("HTTP "+rc);throw new IOException("HTTP "+rc);}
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
    static boolean anyTested(Context c) {for(String m:models) if(testPassed(c,m)) return true;return false;}
    static boolean auto(Context c) {return prefs(c).getBoolean("auto",true);}
    static void auto(Context c,boolean on) {prefs(c).edit().putBoolean("auto",on).apply();}
    static boolean paired(Context c) {return prefs(c).getBoolean("paired",false);}
    static void paired(Context c,boolean on) {if(paired(c)!=on) prefs(c).edit().putBoolean("paired",on).apply();}
    /** Printers that failed. They take no more jobs until replugged or released by the user. */
    static final Set<String> paused=ConcurrentHashMap.newKeySet();
    private static final Semaphore signal=new Semaphore(0);
    /** Something changed: look at once instead of at the end of the current wait. */
    static void poke() {signal.release();}
    static void resume(String model) {paused.remove(model);poke();}
    /** A station that is still finishing its last label keeps the next one waiting. */
    private static final ReentrantLock TURN=new ReentrantLock();
    private UsbManager usb;
    private PowerManager.WakeLock wake;
    private Thread worker;
    private volatile boolean closing;
    private volatile int failures;
    private String last="",shown="";
    private final BroadcastReceiver plugs=new BroadcastReceiver() {
        @Override public void onReceive(Context c,Intent i) {
            UsbDevice d=i.getParcelableExtra(UsbManager.EXTRA_DEVICE);
            String model=d==null?null:Usb.id(d);
            if(model!=null) resume(model);
        }
    };
    private final ConnectivityManager.NetworkCallback net=new ConnectivityManager.NetworkCallback() {
        @Override public void onAvailable(Network n) {failures=0;poke();}
    };
    private boolean listening;
    private Notification note(String text) {
        PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,Main.class),PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this,"usb").setContentTitle("Ilios Print").setContentText(text)
            .setSmallIcon(android.R.drawable.stat_notify_sync).setContentIntent(open)
            .setOngoing(true).setOnlyAlertOnce(true).build();
    }
    private void say(String text) {
        if(closing) return;
        status=text;
        if(text.equals(shown)) return;
        shown=text;
        getSystemService(NotificationManager.class).notify(1,note(text));
    }
    /** The processor may sleep while there is nothing to print on; plugging in a printer wakes it. */
    private synchronized void awake(boolean on) {
        if(on && !closing && !wake.isHeld()) wake.acquire();
        if(!on && wake.isHeld()) wake.release();
    }
    private void pause(int ms) throws InterruptedException {
        if(ms>0) signal.tryAcquire(ms,TimeUnit.MILLISECONDS);
        signal.drainPermits();
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId) {
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel("usb","Σταθμός USB",NotificationManager.IMPORTANCE_LOW));
        try {startForeground(1,note(worker==null?"Σύνδεση με iliosDB…":status));}
        catch(RuntimeException refused) {
            status="Άνοιξε την εφαρμογή για να ξεκινήσει ο σταθμός";stopSelf();return START_NOT_STICKY;
        }
        if(worker!=null) {poke();return START_STICKY;}
        if(!auto(this)) {stopSelf();return START_NOT_STICKY;}
        usb=getSystemService(UsbManager.class);
        wake=getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"IliosPrint:USB");
        wake.setReferenceCounted(false);
        IntentFilter filter=new IntentFilter(UsbManager.ACTION_USB_DEVICE_ATTACHED);
        filter.addAction(UsbManager.ACTION_USB_DEVICE_DETACHED);
        registerReceiver(plugs,filter);
        getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(net);
        listening=true;
        paused.clear();
        running=true;status="Σύνδεση με iliosDB…";
        worker=new Thread(this::loop,"IliosUSB");
        worker.start();
        return START_STICKY;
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
    /**
     * The outcome of a job is stored before anything is sent to the printer, so that it reaches the
     * server even if the network or the app stops in between. A job is never printed a second time.
     */
    private void receipt(String id,String state) throws IOException {
        String value;
        try {value=new JSONObject().put("id",id).put("state",state).toString();}
        catch(JSONException e) {throw new IOException(e);}
        if(!prefs(this).edit().putString("receipt",value).commit()) throw new IOException();
    }
    private void deliver() throws Exception {
        String value=prefs(this).getString("receipt",null);
        if(value==null) return;
        try {rpc(this,"finish",new JSONObject(value));}
        catch(Refused unpaired) {/* The server no longer accepts it; asking again cannot help. */}
        prefs(this).edit().remove("receipt").commit();
    }
    private void work(JSONObject job,Map<String,UsbDevice> ready) throws Exception {
        String model=job.getString("model"),id=job.getString("id");
        receipt(id,"error");
        try {print(job,ready);receipt(id,"spooled");}
        catch(Exception failure) {paused.add(model);}
        deliver();
    }
    private void loop() {
        boolean announced=false;
        try {
            TURN.lockInterruptibly();
            try {
                while(!closing) {
                    Map<String,UsbDevice> ready=new HashMap<>();
                    boolean locked=false;
                    for(String m:models) {
                        UsbDevice d=Usb.find(usb,m);
                        if(d==null) {paused.remove(m);continue;}
                        if(!testPassed(this,m) || paused.contains(m)) continue;
                        if(Usb.ready(usb,d)) ready.put(m,d);
                        else locked=true;
                    }
                    String trouble=paused.isEmpty()?"":" · Σταμάτησε: "+Wire.title(paused.iterator().next());
                    if(ready.isEmpty()) {
                        // Tell iliosDB right away, so that nobody sends labels to a printer that has gone.
                        if(announced) try {rpc(this,"poll",new JSONObject().put("devices",new JSONArray()));} catch(Exception ignored) {}
                        announced=false;
                        say(!paused.isEmpty()?"Σφάλμα εκτύπωσης · Έλεγξε χαρτί και ιστορικό":
                            locked?"Βρέθηκε εκτυπωτής · Δώσε την άδεια USB":"Αναμονή για εκτυπωτή · Ξεκινά μόνος του");
                        awake(false);
                        pause(locked?Flow.PERMISSION:Flow.IDLE);
                        continue;
                    }
                    awake(true);
                    JSONObject job;
                    try {
                        deliver();
                        job=rpc(this,"poll",new JSONObject().put("devices",new JSONArray(ready.keySet())));
                        failures=0;announced=true;paired(this,true);
                        if(job.has("id")) {work(job,ready);continue;}
                    } catch(Refused e) {
                        paired(this,false);
                        say("Το κινητό δεν είναι συζευγμένο με το iliosDB");
                        pause(Flow.RETRY);continue;
                    } catch(InterruptedException stopped) {throw stopped;}
                    catch(Exception e) {
                        say("Χωρίς σύνδεση · Συνεχίζει μόλις επιστρέψει το Internet");
                        pause(Flow.backoff(++failures));continue;
                    }
                    say("Έτοιμος · "+(ready.size()==1?Wire.title(ready.keySet().iterator().next()):ready.size()+" εκτυπωτές")+last+trouble);
                    pause(Flow.POLL);
                }
            } finally {TURN.unlock();}
        } catch(InterruptedException stopped) {/* Stopped by the user. */}
        catch(Exception e) {say("Διακοπή σταθμού · Έλεγξε USB και ιστορικό");}
        finally {if(!closing) stopSelf();}
    }
    @Override public void onDestroy() {
        closing=true;
        if(worker!=null) worker.interrupt();
        if(wake!=null) awake(false);
        if(listening) {
            unregisterReceiver(plugs);
            getSystemService(ConnectivityManager.class).unregisterNetworkCallback(net);
            status="Ο σταθμός σταμάτησε";
        }
        running=false;
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) {return null;}
}
