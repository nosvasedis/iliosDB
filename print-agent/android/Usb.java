package gr.iliosdb.print;

import android.hardware.usb.*;
import android.os.SystemClock;
import java.util.*;
import java.util.concurrent.locks.ReentrantLock;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

final class Usb {
    static String id(UsbDevice d) { return Wire.model(d.getVendorId(),d.getProductId()); }
    static UsbEndpoint output(UsbInterface face) {
        for(int i=0;i<face.getEndpointCount();i++) {
            UsbEndpoint ep=face.getEndpoint(i);
            if(ep.getType()==UsbConstants.USB_ENDPOINT_XFER_BULK && ep.getDirection()==UsbConstants.USB_DIR_OUT) return ep;
        }
        return null;
    }
    static UsbInterface port(UsbDevice d) {
        for(int i=0;i<d.getInterfaceCount();i++) {
            UsbInterface face=d.getInterface(i);
            if(face.getInterfaceClass()==UsbConstants.USB_CLASS_PRINTER && output(face)!=null) return face;
        }
        return null;
    }
    /** The TSC keeps its first port. The SATO adapter may expose several alternate settings. */
    static UsbInterface port(UsbDevice d,int mode) {
        UsbInterface first=port(d);
        if(first==null || !Wire.SATO.equals(id(d))) return first;
        List<UsbInterface> faces=new ArrayList<>();
        for(int i=0;i<d.getInterfaceCount();i++) {
            UsbInterface f=d.getInterface(i);
            if(f.getId()==first.getId() && f.getInterfaceClass()==UsbConstants.USB_CLASS_PRINTER && output(f)!=null) faces.add(f);
        }
        int[] protocols=new int[faces.size()];
        for(int i=0;i<protocols.length;i++) protocols[i]=faces.get(i).getInterfaceProtocol();
        return faces.get(Wire.choose(protocols,mode));
    }
    static volatile String report="";
    static String describe(UsbManager usb) {
        StringBuilder s=new StringBuilder();
        for(UsbDevice d:usb.getDeviceList().values()) {
            s.append(String.format(Locale.ROOT,"%04x:%04x",d.getVendorId(),d.getProductId()));
            s.append(usb.hasPermission(d)?" permitted\n":" no permission\n");
            for(int i=0;i<d.getInterfaceCount();i++) {
                UsbInterface f=d.getInterface(i);
                s.append("  if ").append(f.getId()).append(" alt ").append(f.getAlternateSetting()).append(" class ")
                    .append(f.getInterfaceClass()).append('/').append(f.getInterfaceSubclass()).append('/').append(f.getInterfaceProtocol());
                for(int j=0;j<f.getEndpointCount();j++) {
                    UsbEndpoint e=f.getEndpoint(j);
                    s.append(String.format(Locale.ROOT," ep %02x type %d max %d",e.getAddress(),e.getType(),e.getMaxPacketSize()));
                }
                s.append('\n');
            }
        }
        return s.length()==0?"No USB devices\n":s.toString();
    }
    static UsbDevice find(UsbManager usb,String model) {
        UsbDevice result=null;
        for(UsbDevice d:usb.getDeviceList().values()) if(model.equals(id(d))) {
            if(result!=null) return null;
            result=d;
        }
        return result;
    }
    static boolean ready(UsbManager usb,UsbDevice d) {
        return d!=null && port(d)!=null && usb.hasPermission(d);
    }
    /** One transfer at a time: a test print waits for the job that is being sent, and the other way round. */
    private static final ReentrantLock LINE=new ReentrantLock();
    static final class Link implements AutoCloseable {
        private final UsbDeviceConnection device;
        private final UsbInterface face;
        private final UsbEndpoint out;
        private final boolean adapter;
        private final StringBuilder log=new StringBuilder();
        private void note(String line) {log.append(line).append('\n');report=log.toString();}
        Link(UsbManager usb,UsbDevice d,int mode) throws IOException {
            LINE.lock();
            try {
                report="";
                if(!ready(usb,d)) throw new IOException("Λείπει η συσκευή ή η άδεια USB");
                face=port(d,mode); out=output(face); adapter=Wire.SATO.equals(id(d));
                device=usb.openDevice(d);
                if(device==null) throw new IOException("Αδυναμία σύνδεσης USB");
                if(!device.claimInterface(face,true)) {
                    device.close(); throw new IOException("Η θύρα USB είναι απασχολημένη");
                }
                if(adapter) try {prepare(mode);}
                catch(IOException | RuntimeException e) {device.releaseInterface(face);device.close();throw e;}
            } catch(IOException | RuntimeException e) {LINE.unlock();throw e;}
        }
        // The parallel adapter needs its alternate setting selected, as Linux usblp does.
        // The remaining requests only collect diagnostics and are allowed to fail.
        private void prepare(int mode) throws IOException {
            note("mode "+mode+" if "+face.getId()+" alt "+face.getAlternateSetting()+" protocol "+face.getInterfaceProtocol());
            boolean set=device.setInterface(face);
            note("setInterface "+set);
            if(!set && face.getAlternateSetting()!=0) throw new IOException("Ο αντάπτορας δεν δέχτηκε τη λειτουργία");
            if(mode==2) {
                int r=device.controlTransfer(0x21,2,0,face.getId(),null,0,1500);
                if(r<0) r=device.controlTransfer(0x23,2,0,face.getId(),null,0,1500);
                note("reset "+r);
                SystemClock.sleep(3000);
            }
            byte[] name=new byte[1023];
            int n=device.controlTransfer(0xa1,0,0,(face.getId()<<8)|face.getAlternateSetting(),name,name.length,1500);
            note("id "+n+(n>2?" "+new String(name,2,n-2,StandardCharsets.US_ASCII):""));
            status("before");
        }
        private void status(String when) {
            byte[] s=new byte[1];
            int n=device.controlTransfer(0xa1,1,0,face.getId(),s,1,1500);
            note("status "+when+(n==1?String.format(Locale.ROOT," %02x",s[0]&255)+((s[0]&32)!=0?" paper-empty":"")+
                ((s[0]&16)!=0?" selected":" not-selected")+((s[0]&8)!=0?" no-error":" error"):" unavailable "+n));
        }
        void write(byte[] packet) throws IOException {
            int offset=0;
            while(offset<packet.length) {
                int n=device.bulkTransfer(out,packet,offset,adapter?Math.min(1024,packet.length-offset):packet.length-offset,8000);
                if(n<=0 && adapter) {note("write stopped "+offset+"/"+packet.length);status("failed");}
                if(n<=0) throw new IOException("Διακοπή αποστολής USB");
                offset+=n;
            }
            if(adapter) note("sent "+offset+"/"+packet.length);
        }
        public void close() {
            // Releasing the interface returns it to alternate setting 0. Let the adapter empty its buffer first.
            try {
                if(adapter) {SystemClock.sleep(2000);status("after");}
                try { device.releaseInterface(face); } finally {device.close();}
            } finally {LINE.unlock();}
        }
    }
}
