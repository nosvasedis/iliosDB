package gr.iliosdb.print;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.hardware.usb.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import org.json.JSONObject;
import java.io.InputStream;
import java.util.Map;
import java.util.HashMap;

public final class Main extends Activity {
    private static final int INK=0xff103a3d, MUTED=0xff496564, GOLD=0xffffc65e;
    private static final String PERMIT="gr.iliosdb.print.USB";
    private final Handler timer=new Handler(Looper.getMainLooper());
    private final Map<String,TextView> info=new HashMap<>();
    private final Map<String,Button> actions=new HashMap<>();
    private UsbManager usb;
    private TextView state,power,pair;
    private Button start,check,darkness;
    private boolean busy;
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
        check=button(panel,"Έλεγχος σύζευξης",v->verify(false));
        pair=text(panel,"",14,MUTED,false);
        text(root,"3   Πάτησε Έναρξη σταθμού",18,INK,true);
        text(root,"Άφησε ενεργά Wi-Fi και OTG. Ο σταθμός παραλαμβάνει μόνο εργασίες των εκτυπωτών που επιβεβαίωσες. Αν αποσυνδεθούν όλοι, ξεκίνησέ τον ξανά.",14,MUTED,false);
        setContentView(scroll);
        if(Build.VERSION.SDK_INT>=33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=0)
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},5);
    }
    private void refresh() {
        boolean any=false;
        for(String id:Bridge.models) {
            UsbDevice d=Usb.find(usb,id);
            boolean valid=d!=null && Usb.port(d)!=null;
            boolean permit=valid && usb.hasPermission(d);
            boolean tested=Bridge.testPassed(this,id);
            any|=permit && tested;
            info.get(id).setText(d==null?"Δεν ανιχνεύθηκε":!valid?"Δεν βρέθηκε θύρα εκτυπωτή":!permit?"Απαιτείται άδεια USB":
                tested?"Έτοιμος · Επιβεβαιωμένη δοκιμή":"Συνδεδεμένος · Χρειάζεται δοκιμή");
            Button b=actions.get(id);
            b.setText(!permit?"Άδεια USB":tested?"Απενεργοποίηση εκτυπωτή":"Δοκιμή ενός καρτελακίου");
            enable(b,valid && !Bridge.running && !busy);
        }
        UsbDevice tsc=Usb.find(usb,Wire.TSC);
        int level=Bridge.density(this);
        darkness.setText("Ένταση εκτύπωσης · "+level);
        enable(darkness,Usb.ready(usb,tsc) && !Bridge.running && !busy);
        state.setText(Bridge.status);
        Intent battery=registerReceiver(null,new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if(battery!=null) {
            int s=battery.getIntExtra(BatteryManager.EXTRA_STATUS,0);
            power.setText("Μπαταρία "+battery.getIntExtra(BatteryManager.EXTRA_LEVEL,0)+"% · "+
                (s==BatteryManager.BATTERY_STATUS_CHARGING?"Φορτίζει":s==BatteryManager.BATTERY_STATUS_FULL?"Πλήρης":"Δεν φορτίζει"));
        }
        start.setText(Bridge.running?"Διακοπή σταθμού":"Έναρξη σταθμού");
        enable(start,!busy && (Bridge.running || any));enable(check,!busy && !Bridge.running);
    }
    private void enable(Button b,boolean on) {b.setEnabled(on);b.setAlpha(on?1f:0.5f);}
    private final Runnable tick=new Runnable(){ public void run(){refresh();timer.postDelayed(this,1500);} };
    @Override public void onResume(){super.onResume();tick.run();}
    @Override public void onPause(){timer.removeCallbacks(tick);super.onPause();}
    private void toggle() {
        if(Bridge.running) stopService(new Intent(this,Bridge.class));
        else verify(true);
    }
    private void verify(boolean launch) {
        busy=true;pair.setText("Σύνδεση…");refresh();
        new Thread(()->{
            boolean ok=false;
            try {
                JSONObject profiles=Bridge.rpc(this,"profiles",new JSONObject());
                ok=profiles.has(Wire.TSC)&&profiles.has(Wire.SATO);
            } catch(Exception ignored){}
            final boolean paired=ok;
            runOnUiThread(()->{
                busy=false;if(isDestroyed() || isFinishing())return;
                pair.setText(paired?"Επιβεβαιωμένη σύζευξη":"Έλεγξε Wi-Fi και κωδικό σταθμού");
                if(!paired && launch) Bridge.status="Δεν επιβεβαιώθηκε η σύζευξη";
                if(paired && launch && !Bridge.running) {
                    try {startForegroundService(new Intent(this,Bridge.class));}
                    catch(RuntimeException e) {Bridge.status="Άνοιξε ξανά την εφαρμογή και έλεγξε τις άδειες USB";}
                }
                refresh();
            });
        }).start();
    }
    private void deviceAction(String id) {
        UsbDevice d=Usb.find(usb,id);
        if(d==null || busy || Bridge.running)return;
        if(!usb.hasPermission(d)){
            Intent i=new Intent(PERMIT).setPackage(getPackageName());
            usb.requestPermission(d,PendingIntent.getBroadcast(this,d.getDeviceId(),i,PendingIntent.FLAG_IMMUTABLE));return;
        }
        if(Bridge.testPassed(this,id)) {Bridge.prefs(this).edit().remove("tested."+id).apply();refresh();return;}
        new AlertDialog.Builder(this).setTitle(Wire.title(id)).setMessage(
            (Wire.SATO.equals(id)?"Έλεγξε ότι στον αντάπτορα είναι συνδεδεμένος ο SATO CX400. ":"")+
            "Να τυπωθεί μία ετικέτα TEST01 χωρίς σύνδεση με το DB;")
            .setNegativeButton("Άκυρο",null).setPositiveButton("Εκτύπωση",(dialog,which)->sample(id,d)).show();
    }
    private String diagnostics() {
        return "Ilios Print 0.8 · "+Build.MODEL+" · Android "+Build.VERSION.RELEASE+"\n"+Usb.describe(usb)+
            "TSC density "+Bridge.density(this)+"\nSATO next mode "+Bridge.mode(this,Wire.SATO)+"\nLast SATO attempt:\n"+(Usb.report.isEmpty()?"none":Usb.report);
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
        if(busy || Bridge.running)return;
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
        if(d==null || busy || Bridge.running)return;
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
                        Bridge.prefs(this).edit().putBoolean("tested."+id,true).apply();refresh();
                    });
                if(Wire.SATO.equals(id)) ask.setNeutralButton("Δεν βγήκε τίποτα",(dialog,which)->nextMode());
                ask.show();
            });
        }).start();
    }
}
