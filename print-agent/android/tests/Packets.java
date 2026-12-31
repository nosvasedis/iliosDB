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
        int[] alts={1,2,3};
        if(Wire.choose(alts,0)!=1 || Wire.choose(alts,1)!=0 || Wire.choose(alts,2)!=0 ||
            Wire.choose(new int[]{1},0)!=0 || Wire.choose(new int[]{255},0)!=0) throw new AssertionError();
        if(Wire.model(0,0)!=null || !"sato".equals(Wire.model(0x557,0x2006)) ||
            !"tsc".equals(Wire.model(0x1203,0x113))) throw new AssertionError();
    }
}
