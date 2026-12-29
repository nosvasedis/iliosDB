using System;
using System.IO;
using System.Drawing;
class RasterTest {
    static void Main(string[] files) {
        foreach(string file in files) {
            var bits=Convert.FromBase64String(File.ReadAllText(file));
            int width=bits.Length==3600 ? 240 : 576;
            int height=width==240 ? 120 : 80;
            using(var bmp=new Bitmap(width,height)) {
                using(var gfx=Graphics.FromImage(bmp)) {
                    var dc=gfx.GetHdc();
                    try {DotPrinter.Raster(dc,width,height,bits);}
                    finally {gfx.ReleaseHdc(dc);}
                }
                int ink=0;
                for(int i=0;i<width*height;i++) {
                    bool mark=(bits[i/8] & (128>>(i%8)))!=0;
                    if(mark) ink++;
                    if(bmp.GetPixel(i%width,i/width).R!=(mark?0:255)) throw new Exception("Pixel "+i);
                }
                if(ink==0) throw new Exception("Blank");
                Console.WriteLine("{0} x {1}: {2} black dots, all pixels verified",width,height,ink);
            }
        }
    }
}
