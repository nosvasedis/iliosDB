package gr.iliosdb.print;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Encode the existing packed mono label pages. Never pass network strings to the USB endpoint. */
final class Wire {
    static final String TSC = "tsc", SATO = "sato";
    static String model(int vid, int pid) {
        if (vid == 0x1203 && pid == 0x0113) return TSC;
        if (vid == 0x0557 && pid == 0x2006) return SATO;
        return null;
    }
    static String title(String id) { return TSC.equals(id) ? "TSC TTP-244" : "SATO CX400"; }
    static final int MODES = 3;
    /**
     * Pick the alternate setting of the parallel adapter by USB printer protocol.
     * Mode 0 follows Linux usblp (bidirectional first). Modes 1 and 2 prefer unidirectional.
     */
    static int choose(int[] protocols,int mode) {
        int[] order = mode==0 ? new int[]{2,1,3} : new int[]{1,2,3};
        for (int p:order) for (int i=0;i<protocols.length;i++) if (protocols[i]==p) return i;
        return protocols.length==0 ? -1 : 0;
    }
    private static void ascii(ByteArrayOutputStream b, String s) {
        byte[] raw = s.getBytes(StandardCharsets.US_ASCII);
        b.write(raw,0,raw.length);
    }
    static byte[] encode(String id, byte[] bits) {
        if (TSC.equals(id) && bits.length == 5760) return tsc(bits);
        if (SATO.equals(id) && bits.length == 3600) return sato(bits);
        throw new IllegalArgumentException("Μη συμβατή σελίδα");
    }
    /** Darkness levels of the test print. 0 leaves the printer's own setting alone. TSPL accepts 0 to 15. */
    static final int[] LEVELS={4,5,6};
    /** Chosen from the paper test on the TTP-244: between 4 and 6. */
    static final int DENSITY=5;
    static byte[] encode(String id,byte[] bits,int density) {
        byte[] label=encode(id,bits);
        if(!TSC.equals(id) || density==0) return label;
        if(density<1 || density>15) throw new IllegalArgumentException("Μη έγκυρη ένταση");
        ByteArrayOutputStream b=new ByteArrayOutputStream();
        ascii(b,"DENSITY "+density+"\r\n");
        b.write(label,0,label.length);
        return b.toByteArray();
    }
    static boolean dot(byte[] bits,int width,int x,int y) {
        return (bits[(y*width+x)/8] & (128 >> (x%8))) != 0;
    }
    /**
     * The iliosDB draws each roll differently, so the label itself says which one is in the printer. Roll 2 has its
     * panes on the left of the page and roll 1 (tail on the left, plain 10 mm labels 3 mm apart) from dot 288 on.
     */
    private static final int ROLL_2_BEFORE=200;
    /** On roll 2 each 10 mm label is cut inside a white frame of 14 mm, and the frames are 2 mm apart. */
    private static final int INSET=(14*8-80)/2;
    /**
     * With this page size the TTP-244 prints its first line 26 dots into the frame: six labels on paper
     * measured 23 to 31. The value belongs to the SIZE and GAP below; measure again if they change.
     */
    private static final int START=26;
    // The Windows TSC driver emits a 180 degree rotated negative bitmap with DIRECTION 0.
    // The printer finds each frame by its gap; the image starts where the label starts inside the frame.
    private static byte[] tsc(byte[] bits) {
        int left=576,top=80,right=-1,bottom=-1;
        for(int y=0;y<80;y++) for(int x=0;x<576;x++) if(dot(bits,576,x,y)) {
            left=Math.min(left,x); right=Math.max(right,x);
            top=Math.min(top,y); bottom=Math.max(bottom,y);
        }
        if(right<0) throw new IllegalArgumentException("Κενή ετικέτα");
        int bytes=(right-left+8)/8;
        boolean second=left<ROLL_2_BEFORE;
        ByteArrayOutputStream b=new ByteArrayOutputStream();
        ascii(b,(second ? "SIZE 72 mm, 14 mm\r\nGAP 2 mm, 0 mm" : "SIZE 72 mm, 10 mm\r\nGAP 3 mm, 0 mm")+"\r\nDIRECTION 0,0\r\nREFERENCE 0,0\r\nOFFSET 0 mm\r\nSET PEEL OFF\r\nSET CUTTER OFF\r\nSET TEAR ON\r\nCLS\r\n");
        ascii(b,"BITMAP "+(575-right)+","+Math.max(0,(second ? INSET-START : 0)+79-bottom)+","+bytes+","+(bottom-top+1)+",1,");
        for(int y=bottom;y>=top;y--) for(int col=0;col<bytes;col++) {
            int value=255;
            for(int j=0;j<8;j++){
                int x=right-col*8-j;
                if(x>=left && dot(bits,576,x,y)) value ^= 128>>j;
            }
            b.write(value);
        }
        ascii(b,"\r\nPRINT 1,1\r\n");
        return b.toByteArray();
    }
    private static byte[] sato(byte[] bits) {
        int first=120,last=-1;
        for(int i=0;i<bits.length;i++) if(bits[i]!=0) {
            first=Math.min(first,i/30); last=i/30;
        }
        if(last<0) throw new IllegalArgumentException("Κενή ετικέτα");
        // CX400's GP payload is a single-plane PCX with 32 bytes per scanline.
        ByteArrayOutputStream pcx=new ByteArrayOutputStream();
        byte[] h=new byte[128];
        h[0]=10; h[1]=5; h[2]=1; h[3]=1; h[8]=(byte)255; h[10]=(byte)(last-first);
        h[12]=75; h[14]=75;
        java.util.Arrays.fill(h,19,64,(byte)255);
        h[65]=1; h[66]=32; h[68]=18; h[70]=120;
        pcx.write(h,0,h.length);
        for(int y=first;y<=last;y++) {
            byte[] row=new byte[32];
            for(int j=0;j<32;j++) row[j]=j<30 ? (byte)~bits[y*30+j] : (byte)255;
            for(int i=0;i<32;) {
                int n=1;
                while(i+n<32 && row[i+n]==row[i]) n++;
                if(n>1 || (row[i]&255)>=192) pcx.write(192+n);
                pcx.write(row[i]); i+=n;
            }
        }
        ByteArrayOutputStream b=new ByteArrayOutputStream();
        ascii(b,"\002\033A\033CB+19\033Z\003\002\033A\033EX0\033AR\033A3H001V001\033CE0\033A101200240\033CS2\033#E3\033Z\003");
        ascii(b,"\002\033A\033PS\033%0\033H0001\033V"+String.format(Locale.ROOT,"%04d",first+1));
        ascii(b,"\033GP"+String.format(Locale.ROOT,"%05d",pcx.size())+",");
        b.write(pcx.toByteArray(),0,pcx.size());
        ascii(b,"\033CK0\033Q1\033CL0\033Z\003");
        return b.toByteArray();
    }
}
