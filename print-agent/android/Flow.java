package gr.iliosdb.print;

/** When the station starts and how long it waits. Kept free of Android so it can be tested on a computer. */
final class Flow {
    static final int POLL=2500, IDLE=30000, PERMISSION=1000, RETRY=15000;
    /** Wait after consecutive failed calls: quick at first, never longer than the 12 s that keep a job alive. */
    static int backoff(int failures) {
        return failures<1 ? 0 : failures>3 ? 12000 : 1000<<failures;
    }
    static final int NOTHING=0, VERIFY=1, LAUNCH=2;
    /** The station starts alone once a printer is confirmed, unless the user stopped it. */
    static int next(boolean auto,boolean tested,boolean running,boolean busy,boolean paired) {
        if(!auto || !tested || running || busy) return NOTHING;
        return paired ? LAUNCH : VERIFY;
    }
    /** A code the server refuses will not be accepted by trying again; a lost connection may. */
    static boolean refused(int http) {return http>=400 && http<500 && http!=408 && http!=429;}
}
