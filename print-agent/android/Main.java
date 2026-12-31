package gr.iliosdb.print;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.hardware.usb.*;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.widget.*;
import org.json.JSONObject;
import java.io.InputStream;
import java.util.Map;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Set;

public final class Main extends Activity {
    private static final int INK=0xff103a3d, MUTED=0xff496564, GOLD=0xffffc65e;
    private static final String PERMIT="gr.iliosdb.print.USB";
    private final Handler timer=new Handler(Looper.getMainLooper());
    private final Map<String,TextView> info=new HashMap<>();
    private final Map<String,Button> actions=new HashMap<>();
    private UsbManager usb;
    private TextView state,power,pair;
    private Button start,check,darkness,battery,otg;
    private boolean busy,verifying;
    private long attachedAt,nextTry;
    private final Set<String> asked=new HashSet<>();
    private final BroadcastReceiver plugs=new BroadcastReceiver() {
        @Override public void onReceive(Context c,Intent i) {
            UsbDevice d=i.getParcelableExtra(UsbManager.EXTRA_DEVICE);
            if(UsbManager.ACTION_USB_DEVICE_ATTACHED.equals(i.getAction())) attachedAt=SystemClock.elapsedRealtime();
            if(UsbManager.ACTION_USB_DEVICE_DETACHED.equals(i.getAction()) && d!=null) asked.remove(d.getDeviceName());
            changed();
        }
    };
    private int dp(int px){return Math.round(px*getResources().getDisplayMetrics().density);}
    private GradientDrawable shape(int color,int radius) {
        GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(radius));return d;
    }
    private LinearLayout box(LinearLayout parent,int bg,int pad) {
        LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.VERTICAL);
        l.setBackground(shape(bg,18));l.setPadding(dp(pad),dp(pad),dp(pad),dp(pad));
        if(parent!=null){
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.bottomMargin=dp(12);parent.addView(l,lp);
        }
        return l;
    }
    private TextView text(LinearLayout parent,String value,int size,int color,boolean bold) {
        TextView t=new TextView(this);t.setText(value);t.setTextSize(size);t.setTextColor(color);
        t.setPadding(0,0,0,dp(8));if(bold)t.setTypeface(Typeface.DEFAULT_BOLD);
        parent.addView(t,new LinearLayout.LayoutParams(-1,-2));return t;
    }
    private Button button(LinearLayout parent,String title,View.OnClickListener action) {
        Button b=new Button(this);b.setText(title);b.setAllCaps(false);b.setTextColor(INK);b.setTextSize(15);
        b.setBackground(shape(0xffe6f2ef,12));b.setOnClickListener(action);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=dp(5);parent.addView(b,lp);return b;
    }
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        usb=getSystemService(UsbManager.class);
        ScrollView scroll=new ScrollView(this);scroll.setBackgroundColor(0xfff0f4f3);
        LinearLayout root=box(null,0xfff0f4f3,16);scroll.addView(root);
        if(Build.VERSION.SDK_INT>=30) scroll.setOnApplyWindowInsetsListener((v,i)->{
            android.graphics.Insets bars=i.getInsets(WindowInsets.Type.systemBars());
            v.setPadding(bars.left,bars.top,bars.right,bars.bottom);return i;
        });
        LinearLayout header=box(root,INK,20);
        text(header,"ILIOS   /   ΣΤΑΘΜΟΣ USB",13,GOLD,true);
        text(header,"Ilios Print",30,Color.WHITE,true);
        state=text(header,"",16,Color.WHITE,false);
        power=text(header,"",13,0xffbcdfd8,false);
        start=button(header,"Έναρξη σταθμού",v->toggle());start.setBackground(shape(GOLD,12));
        battery=button(header,"Να μη σταματά στο παρασκήνιο",v->{
            try {startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,Uri.parse("package:"+getPackageName())));}
            catch(ActivityNotFoundException e) {startActivity(new Intent(Settings.ACTION_SETTINGS));}
        });
        otg=button(header,"Δεν βλέπει εκτυπωτή; Άνοιξε ρυθμίσεις OTG",v->startActivity(new Intent(Settings.ACTION_SETTINGS)));
        text(root,"1   Σύνδεση και δοκιμή",18,INK,true);
        text(root,"Ενεργοποίησε OTG στις Ρυθμίσεις και σύνδεσε USB. Κάθε δοκιμή χρησιμοποιεί ένα καρτελάκι.",14,MUTED,false);
        for(String id:Bridge.models) {
            LinearLayout card=box(root,Color.WHITE,16);
            text(card,Wire.title(id),18,INK,true);
            info.put(id,text(card,"",14,MUTED,false));
            actions.put(id,button(card,"Έλεγχος USB",v->deviceAction(id)));
            if(Wire.TSC.equals(id)) darkness=button(card,"Ένταση εκτύπωσης",v->darkness());
        }
        button(root,"Αντιγραφή διαγνωστικών USB",v->{
            String all=diagnostics();
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Ilios Print USB",all));
            new AlertDialog.Builder(this).setTitle("Διαγνωστικά · Αντιγράφηκαν").setMessage(all).setPositiveButton("OK",null).show();
        });
        text(root,"2   Σύζευξη με iliosDB",18,INK,true);
        LinearLayout panel=box(root,Color.WHITE,16);
        text(panel,"Στο iliosDB άνοιξε Ρυθμίσεις → Ετικέτες → Σταθμοί εκτύπωσης. Πρόσθεσε το Realme με τον παρακάτω κωδικό.",14,MUTED,false);
        String code=Bridge.fingerprint(this);
        TextView key=text(panel,code,14,INK,true);key.setTypeface(Typeface.MONOSPACE);key.setTextIsSelectable(true);
        button(panel,"Αντιγραφή κωδικού",v->{
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Ilios Print",code));
            Toast.makeText(this,"Αντιγράφηκε",Toast.LENGTH_SHORT).show();
        });
        check=button(panel,"Έλεγχος σύζευξης",v->verify(false,true));
        pair=text(panel,"",14,MUTED,false);
        text(root,"3   Αυτόματη λειτουργία",18,INK,true);
        text(root,"Άφησε ενεργά Wi-Fi και OTG. Μόλις συνδέσεις εκτυπωτή που έχεις επιβεβαιώσει, ο σταθμός ξεκινά μόνος του. Αν το Android ρωτήσει, διάλεξε να ανοίγει πάντα το Ilios Print. Αν πατήσεις Διακοπή, μένει κλειστός μέχρι να πατήσεις Έναρξη.",14,MUTED,false);
        setContentView(scroll);
        IntentFilter filter=new IntentFilter(PERMIT);
        filter.addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED);filter.addAction(UsbManager.ACTION_USB_DEVICE_DETACHED);
        if(Build.VERSION.SDK_INT>=33) registerReceiver(plugs,filter,Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(plugs,filter);
        if(Build.VERSION.SDK_INT>=33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=0)
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},5);
    }
    @Override protected void onDestroy() {unregisterReceiver(plugs);super.onDestroy();}
    @Override protected void onNewIntent(Intent i) {super.onNewIntent(i);setIntent(i);changed();}
    @Override public void onWindowFocusChanged(boolean focus) {super.onWindowFocusChanged(focus);if(focus) changed();}
    private void changed() {Bridge.poke();refresh();advance();}
    /** Does the next step alone: asks for USB access, then starts the station. */
    private void advance() {
        if(!hasWindowFocus() || busy) return;
        long now=SystemClock.elapsedRealtime();
        // Android may be showing its own question for a printer that was just plugged in.
        if(now-attachedAt>1200 || attachedAt==0) for(String id:Bridge.models) {
            UsbDevice d=Usb.find(usb,id);
            if(d!=null && Usb.port(d)!=null && !usb.hasPermission(d) && asked.add(d.getDeviceName())) {permit(d);return;}
        }
        if(verifying || now<nextTry) return;
        int step=Flow.next(Bridge.auto(this),Bridge.anyTested(this),Bridge.running,false,Bridge.paired(this));
        if(step==Flow.NOTHING) return;
        nextTry=now+Flow.RETRY;
        if(step==Flow.LAUNCH) launch(); else verify(true,false);
    }
    private void permit(UsbDevice d) {
        Intent i=new Intent(PERMIT).setPackage(getPackageName());
        usb.requestPermission(d,PendingIntent.getBroadcast(this,d.getDeviceId(),i,PendingIntent.FLAG_IMMUTABLE));
    }
    private void launch() {
        try {startForegroundService(new Intent(this,Bridge.class));}
        catch(RuntimeException e) {Bridge.status="Άνοιξε ξανά την εφαρμογή και έλεγξε τις άδειες USB";}
    }
    private void refresh() {
        boolean seen=false;
        for(String id:Bridge.models) {
            UsbDevice d=Usb.find(usb,id);
            boolean valid=d!=null && Usb.port(d)!=null;
            boolean permit=valid && usb.hasPermission(d);
            boolean tested=Bridge.testPassed(this,id);
            boolean paused=Bridge.running && Bridge.paused.contains(id);
            seen|=d!=null;
            info.get(id).setText(d==null?"Δεν ανιχνεύθηκε":!valid?"Δεν βρέθηκε θύρα εκτυπωτή":!permit?"Απαιτείται άδεια USB":
                paused?"Σταμάτησε μετά από σφάλμα · Έλεγξε χαρτί και ιστορικό":
                tested?"Έτοιμος · Επιβεβαιωμένη δοκιμή":"Συνδεδεμένος · Χρειάζεται δοκιμή");
            Button b=actions.get(id);
            b.setText(!permit?"Άδεια USB":paused?"Συνέχεια εκτυπώσεων":tested?"Απενεργοποίηση εκτυπωτή":"Δοκιμή ενός καρτελακίου");
            enable(b,valid && !busy);
        }
        UsbDevice tsc=Usb.find(usb,Wire.TSC);
        int level=Bridge.density(this);
        darkness.setText("Ένταση εκτύπωσης · "+level);
        enable(darkness,Usb.ready(usb,tsc) && !busy);
        otg.setVisibility(seen?View.GONE:View.VISIBLE);
        battery.setVisibility(getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())?View.GONE:View.VISIBLE);
        state.setText(Bridge.status);
        Intent charge=registerReceiver(null,new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if(charge!=null) {
            int s=charge.getIntExtra(BatteryManager.EXTRA_STATUS,0);
            power.setText("Μπαταρία "+charge.getIntExtra(BatteryManager.EXTRA_LEVEL,0)+"% · "+
                (s==BatteryManager.BATTERY_STATUS_CHARGING?"Φορτίζει":s==BatteryManager.BATTERY_STATUS_FULL?"Πλήρης":"Δεν φορτίζει"));
        }
        start.setText(Bridge.running?"Διακοπή σταθμού":"Έναρξη σταθμού");
        enable(start,!busy && !verifying && (Bridge.running || Bridge.anyTested(this)));enable(check,!busy && !verifying);
    }
    private void enable(Button b,boolean on) {b.setEnabled(on);b.setAlpha(on?1f:0.5f);}
    private final Runnable tick=new Runnable(){ public void run(){refresh();advance();timer.postDelayed(this,1000);} };
    @Override public void onResume(){super.onResume();tick.run();}
    @Override public void onPause(){timer.removeCallbacks(tick);super.onPause();}
    private void toggle() {
        boolean on=!Bridge.running;
        Bridge.auto(this,on);
        if(!on) {stopService(new Intent(this,Bridge.class));return;}
        nextTry=SystemClock.elapsedRealtime()+Flow.RETRY;
        if(Bridge.paired(this)) launch(); else verify(true,true);
    }
    private void verify(boolean launch,boolean aloud) {
        if(verifying) return;
        verifying=true;if(aloud) pair.setText("Σύνδεση…");refresh();
        new Thread(()->{
            String problem=null;
            try {
                JSONObject profiles=Bridge.rpc(this,"profiles",new JSONObject());
                if(!profiles.has(Wire.TSC) || !profiles.has(Wire.SATO)) problem="Μη αναμενόμενη απάντηση από το iliosDB";
                Bridge.paired(this,problem==null);
            } catch(Bridge.Refused e) {problem="Δεν έχει γίνει σύζευξη · Πρόσθεσε τον κωδικό στο iliosDB";Bridge.paired(this,false);}
            catch(Exception e) {problem="Χωρίς σύνδεση · Έλεγξε το Wi-Fi";}
            final String failed=problem;
            runOnUiThread(()->{
                verifying=false;if(isDestroyed() || isFinishing())return;
                pair.setText(failed==null?"Επιβεβαιωμένη σύζευξη":failed);
                if(launch && !Bridge.running) {
                    if(failed!=null) Bridge.status=failed;
                    else if(Bridge.auto(this)) launch();
                }
                refresh();
            });
        }).start();
    }
    private void deviceAction(String id) {
        UsbDevice d=Usb.find(usb,id);
        if(d==null || busy)return;
        if(!usb.hasPermission(d)){permit(d);return;}
        if(Bridge.running && Bridge.paused.contains(id)) {Bridge.resume(id);refresh();return;}
        if(Bridge.testPassed(this,id)) {Bridge.prefs(this).edit().remove("tested."+id).apply();changed();return;}
        new AlertDialog.Builder(this).setTitle(Wire.title(id)).setMessage(
            (Wire.SATO.equals(id)?"Έλεγξε ότι στον αντάπτορα είναι συνδεδεμένος ο SATO CX400. ":"")+
            "Να τυπωθεί μία ετικέτα TEST01 χωρίς σύνδεση με το DB;")
            .setNegativeButton("Άκυρο",null).setPositiveButton("Εκτύπωση",(dialog,which)->sample(id,d)).show();
    }
    private String diagnostics() {
        return "Ilios Print 0.12 · "+Build.MODEL+" · Android "+Build.VERSION.RELEASE+"\n"+Usb.describe(usb)+
            "Auto "+Bridge.auto(this)+" · running "+Bridge.running+" · paired "+Bridge.paired(this)+" · paused "+Bridge.paused+"\nTSC density "+Bridge.density(this)+"\nSATO next mode "+Bridge.mode(this,Wire.SATO)+"\nLast SATO attempt:\n"+(Usb.report.isEmpty()?"none":Usb.report);
    }
    private void nextMode() {
        int next=(Bridge.mode(this,Wire.SATO)+1)%Wire.MODES;
        Bridge.prefs(this).edit().putInt("mode."+Wire.SATO,next).apply();
        if(isDestroyed() || isFinishing())return;
        new AlertDialog.Builder(this).setTitle("Δεν τύπωσε ο SATO")
            .setMessage("Έλεγξε ότι είναι αναμμένος, ONLINE και με χαρτί. Η επόμενη δοκιμή θα χρησιμοποιήσει τον τρόπο αποστολής "+(next+1)+" από "+Wire.MODES+".\n\n"+diagnostics())
            .setPositiveButton("OK",null).show();
    }
    private void darkness() {
        if(busy)return;
        new AlertDialog.Builder(this).setTitle("Ένταση TSC")
            .setMessage("Θα τυπωθούν 3 καρτελάκια: D4, D5 και D6, από το πιο αχνό στο πιο έντονο. Σκάναρέ τα και κράτα αυτό που διαβάζεται αμέσως.")
            .setNegativeButton("Άκυρο",null).setNeutralButton("Επιλογή χωρίς εκτύπωση",(dialog,which)->chooseDarkness())
            .setPositiveButton("Εκτύπωση 3",(dialog,which)->darknessTest()).show();
    }
    private void chooseDarkness() {
        if(isDestroyed() || isFinishing())return;
        String[] names=new String[8];
        for(int i=0;i<names.length;i++) names[i]="D"+(i+1);
        new AlertDialog.Builder(this).setTitle("Ποιο σκανάρεται καλύτερα;").setItems(names,(dialog,which)->{
            Bridge.prefs(this).edit().putInt("density",which+1).apply();refresh();
        }).setNegativeButton("Καμία αλλαγή",null).show();
    }
    private void darknessTest() {
        UsbDevice d=Usb.find(usb,Wire.TSC);
        if(d==null || busy)return;
        busy=true;refresh();
        new Thread(()->{
            String error=null;
            try(Usb.Link link=new Usb.Link(usb,d,0)) {
                for(int level:Wire.LEVELS) {
                    byte[] data=new byte[5760];
                    try(InputStream in=getAssets().open("tsc-d"+level+".bin")) {new java.io.DataInputStream(in).readFully(data);}
                    link.write(Wire.encode(Wire.TSC,data,level));
                }
            } catch(Exception e) {error=e.getMessage();}
            final String failed=error;
            runOnUiThread(()->{
                busy=false;
                if(failed!=null) Bridge.status="Αποτυχία δοκιμής έντασης · "+failed;
                refresh();
                if(failed==null) chooseDarkness();
            });
        }).start();
    }
    private void sample(String id,UsbDevice d) {
        busy=true;refresh();
        new Thread(()->{
            try(InputStream in=getAssets().open(id+".bin");Usb.Link link=new Usb.Link(usb,d,Bridge.mode(this,id))){
                byte[] data=new byte[Wire.SATO.equals(id)?3600:5760];
                new java.io.DataInputStream(in).readFully(data);
                link.write(Wire.encode(id,data,Bridge.density(this)));
            } catch(Exception err) {
                runOnUiThread(()->{busy=false;Bridge.status="Αποτυχία δοκιμής USB · "+err.getMessage();refresh();if(Wire.SATO.equals(id))nextMode();});return;
            }
            runOnUiThread(()->{
                busy=false;if(isDestroyed() || isFinishing())return;
                AlertDialog.Builder ask=new AlertDialog.Builder(this).setTitle("Βγήκε σωστά το TEST01;")
                    .setMessage("Έλεγξε θέση, QR και τροφοδοσία. Ενεργοποίηση μόνο αν το καρτελάκι βγήκε σωστά.")
                    .setNegativeButton("Όχι, βγήκε λάθος",null).setPositiveButton("Ναι, ενεργοποίηση",(dialog,which)->{
                        Bridge.prefs(this).edit().putBoolean("tested."+id,true).apply();nextTry=0;changed();
                    });
                if(Wire.SATO.equals(id)) ask.setNeutralButton("Δεν βγήκε τίποτα",(dialog,which)->nextMode());
                ask.show();
            });
        }).start();
    }
}
