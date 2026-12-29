using System;
using System.Runtime.InteropServices;

// MM_TEXT is the default DC mapping: one coordinate is one physical dot.
// No GDI+ image DPI, print preview transform or browser zoom enters this path.
internal sealed class DotPrinter : IDisposable {
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct DocInfo {
        public int size;
        public string title, output, datatype;
        public uint flags;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Header {
        public int size, width, height;
        public short planes, depth;
        public int compression, bytes, xppm, yppm, colors, important;
    }
    [DllImport("gdi32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CreateDC(string driver,string device,string output,byte[] mode);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern int GetDeviceCaps(IntPtr dc,int cap);
    [DllImport("gdi32.dll",CharSet=CharSet.Unicode)] static extern int StartDoc(IntPtr dc,ref DocInfo info);
    [DllImport("gdi32.dll")] static extern int StartPage(IntPtr dc);
    [DllImport("gdi32.dll")] static extern int EndPage(IntPtr dc);
    [DllImport("gdi32.dll")] static extern int EndDoc(IntPtr dc);
    [DllImport("gdi32.dll")] static extern int AbortDoc(IntPtr dc);
    [DllImport("gdi32.dll")] static extern int SetDIBitsToDevice(IntPtr dc,int x,int y,int w,int h,int sx,int sy,int start,int rows,byte[] pixels,ref Header header,int usage);
    IntPtr dc;
    bool started;
    int width,height;
    internal DotPrinter(string name,byte[] mode,int w,int h) {
        dc=CreateDC("WINSPOOL",name,null,mode);
        width=w;height=h;
        if(dc==IntPtr.Zero || GetDeviceCaps(dc,8)!=w || GetDeviceCaps(dc,10)!=h ||
           GetDeviceCaps(dc,88)!=203 || GetDeviceCaps(dc,90)!=203 ||
           GetDeviceCaps(dc,112)!=0 || GetDeviceCaps(dc,113)!=0) {
            Dispose();
            throw new Exception(name+" incompatible print area");
        }
    }
    internal static void Raster(IntPtr target,int w,int h,byte[] bits) {
        if(w*h!=bits.Length*8 || w%8!=0) throw new Exception("Invalid dot count");
        var rgb=new byte[w*h*3];
        for(int i=0;i<w*h;i++) {
            // Positive-height Windows DIBs store the bottom row first.
            int dest=((h-1-i/w)*w+i%w)*3;
            byte shade=(byte)((bits[i/8] & (128>>(i%8)))!=0 ? 0 : 255);
            rgb[dest]=rgb[dest+1]=rgb[dest+2]=shade;
        }
        var header=new Header { size=40,width=w,height=h,planes=1,depth=24,bytes=rgb.Length };
        if(SetDIBitsToDevice(target,0,0,w,h,0,0,0,h,rgb,ref header,0)!=h) throw new Exception("Incomplete page");
    }
    internal void Begin(string name) {
        var info=new DocInfo {size=Marshal.SizeOf(typeof(DocInfo)),title="IliosDB "+name};
        if(StartDoc(dc,ref info)<=0) throw new Exception("StartDoc");
        started=true;
    }
    internal void Page(byte[] bits) {
        if(StartPage(dc)<=0) throw new Exception("StartPage");
        Raster(dc,width,height,bits);
        if(EndPage(dc)<=0) throw new Exception("EndPage");
    }
    internal void Finish() {
        if(EndDoc(dc)<=0) throw new Exception("EndDoc");
        started=false;
    }
    public void Dispose() {
        if(started) AbortDoc(dc);
        if(dc!=IntPtr.Zero) DeleteDC(dc);
        dc=IntPtr.Zero;
    }
}
