package gr.iliosdb.print;

import android.content.*;

/** Brings the station back after a restart of the phone or an update of the app. */
public final class Boot extends BroadcastReceiver {
    @Override public void onReceive(Context c,Intent intent) {
        String action=intent.getAction();
        if(!Intent.ACTION_BOOT_COMPLETED.equals(action) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) return;
        if(Flow.next(Bridge.auto(c),Bridge.anyTested(c),Bridge.running,false,Bridge.paired(c))!=Flow.LAUNCH) return;
        try {c.startForegroundService(new Intent(c,Bridge.class));}
        catch(RuntimeException refused) {Bridge.status="Άνοιξε την εφαρμογή για να ξεκινήσει ο σταθμός";}
    }
}
