package gr.iliosdb.print;
import java.nio.file.*;
import java.util.*;

class Packets {
    public static void main(String[] args) throws Exception {
        for (String id:new String[]{"tsc","sato"}) {
            byte[] raw=Base64.getDecoder().decode(Files.readString(Path.of("output/"+id+"-final.txt")).trim());
            byte[] bytes=Wire.encode(id,raw);
            Files.write(Path.of("output/phone/"+id+".prn"),bytes);
            byte[] test=Files.readAllBytes(Path.of("output/phone/assets/"+id+".bin"));
            Files.write(Path.of("output/phone/"+id+"-sample.prn"),Wire.encode(id,test));
            System.out.println(id+" "+bytes.length+" bytes");
            try {Wire.encode(id,new byte[raw.length]);throw new AssertionError();}
            catch(IllegalArgumentException expected){}
        }
        for(int level:Wire.LEVELS) {
            byte[] raw=Files.readAllBytes(Path.of("output/phone/assets/tsc-d"+level+".bin"));
            byte[] plain=Wire.encode("tsc",raw), dark=Wire.encode("tsc",raw,level);
            byte[] head=("DENSITY "+level+"\r\n").getBytes("US-ASCII");
            if(!Arrays.equals(head,Arrays.copyOf(dark,head.length)) ||
                !Arrays.equals(plain,Arrays.copyOfRange(dark,head.length,dark.length)) ||
                !Arrays.equals(plain,Wire.encode("tsc",raw,0))) throw new AssertionError();
        }
        byte[] sato=Files.readAllBytes(Path.of("output/phone/assets/sato.bin"));
        if(!Arrays.equals(Wire.encode("sato",sato),Wire.encode("sato",sato,6))) throw new AssertionError();
        // The whole image must sit in the 10 mm in the middle of the 14 mm frame.
        String head=new String(Wire.encode("tsc",Files.readAllBytes(Path.of("output/phone/assets/tsc.bin"))),"ISO-8859-1");
        if(!head.startsWith("SIZE 72 mm, 14 mm\r\nGAP 2 mm, 0 mm\r\n")) throw new AssertionError();
        String[] place=head.substring(head.indexOf("BITMAP ")+7).split(",",5);
        int first=Integer.parseInt(place[1]), end=first+Integer.parseInt(place[3]);
        // On paper the printer adds 26 dots; the label lies at 16 to 96 of the frame.
        if(first+26<16+7 || end+26>96-7) throw new AssertionError();
        // The old roll keeps the positions of version 0.9: the page is the label itself.
        byte[] old=Files.readAllBytes(Path.of("output/phone/tsc-roll1.bin"));
        int last=0;
        for(int i=0;i<old.length;i++) if(old[i]!=0) last=i/72;
        head=new String(Wire.encode("tsc",old),"ISO-8859-1");
        if(!head.startsWith("SIZE 72 mm, 10 mm\r\nGAP 3 mm, 0 mm\r\n")) throw new AssertionError();
        place=head.substring(head.indexOf("BITMAP ")+7).split(",",5);
        if(Integer.parseInt(place[1])!=79-last) throw new AssertionError();
        int[] alts={1,2,3};
        if(Wire.choose(alts,0)!=1 || Wire.choose(alts,1)!=0 || Wire.choose(alts,2)!=0 ||
            Wire.choose(new int[]{1},0)!=0 || Wire.choose(new int[]{255},0)!=0) throw new AssertionError();
        if(Wire.model(0,0)!=null || !"sato".equals(Wire.model(0x557,0x2006)) ||
            !"tsc".equals(Wire.model(0x1203,0x113))) throw new AssertionError();
    }
}
