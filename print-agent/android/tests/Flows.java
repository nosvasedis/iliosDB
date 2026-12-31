package gr.iliosdb.print;

import java.nio.file.*;

class Flows {
    static void check(boolean ok) {if(!ok) throw new AssertionError();}
    public static void main(String[] args) throws Exception {
        check(Flow.next(true,true,false,false,true)==Flow.LAUNCH);
        check(Flow.next(true,true,false,false,false)==Flow.VERIFY);
        check(Flow.next(false,true,false,false,true)==Flow.NOTHING);
        check(Flow.next(true,false,false,false,true)==Flow.NOTHING);
        check(Flow.next(true,true,true,false,true)==Flow.NOTHING);
        check(Flow.next(true,true,false,true,true)==Flow.NOTHING);
        int previous=0;
        for(int i=0;i<100;i++) {int wait=Flow.backoff(i);check(wait>=previous && wait<=12000);previous=wait;}
        check(Flow.backoff(0)==0 && Flow.backoff(1)==2000 && Flow.backoff(3)==8000 && Flow.backoff(4)==12000);
        check(Flow.refused(400) && Flow.refused(404) && !Flow.refused(408) && !Flow.refused(429) && !Flow.refused(503));
        // iliosDB forgets a station after 25 seconds of silence.
        check(Flow.POLL+12000<25000);
        // Android must open the app for exactly the printers the app can drive.
        String xml=new String(Files.readAllBytes(Path.of("print-agent/android/res/xml/printers.xml")),"UTF-8");
        java.util.regex.Matcher m=java.util.regex.Pattern.compile("vendor-id=\"(\\d+)\" product-id=\"(\\d+)\"").matcher(xml);
        java.util.Set<String> found=new java.util.TreeSet<>();
        while(m.find()) found.add(String.valueOf(Wire.model(Integer.parseInt(m.group(1)),Integer.parseInt(m.group(2)))));
        check(found.toString().equals("[sato, tsc]"));
        System.out.println("flows ok");
    }
}
