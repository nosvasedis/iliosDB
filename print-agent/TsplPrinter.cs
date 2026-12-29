using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Map = System.Collections.Generic.Dictionary<string, object>;

internal sealed class TsplConfig {
    public string Engine = "driver";
    public double GapMm = 2.5;
    public double PitchMm = 12.5;
    public double Speed = 2.0;
    public int Density = 10;
    public int ShiftX = 0;
    public int ShiftY = 0;
    public int Direction = 1;

    public bool IsTspl {
        get { return Engine == "tspl_gap" || Engine == "tspl_pitch"; }
    }

    public static TsplConfig From(Map map) {
        var cfg = new TsplConfig();
        if (map == null) return cfg;
        if (map.ContainsKey("engine") && map["engine"] != null) cfg.Engine = Convert.ToString(map["engine"], CultureInfo.InvariantCulture);
        if (map.ContainsKey("gapMm") && map["gapMm"] != null) cfg.GapMm = Clamp(Convert.ToDouble(map["gapMm"], CultureInfo.InvariantCulture), 0.5, 10.0);
        if (map.ContainsKey("pitchMm") && map["pitchMm"] != null) cfg.PitchMm = Clamp(Convert.ToDouble(map["pitchMm"], CultureInfo.InvariantCulture), 8.0, 25.0);
        if (map.ContainsKey("speed") && map["speed"] != null) cfg.Speed = Clamp(Convert.ToDouble(map["speed"], CultureInfo.InvariantCulture), 1.5, 5.0);
        if (map.ContainsKey("density") && map["density"] != null) cfg.Density = ClampInt(Convert.ToInt32(map["density"], CultureInfo.InvariantCulture), 1, 15);
        if (map.ContainsKey("shiftX") && map["shiftX"] != null) cfg.ShiftX = ClampInt(Convert.ToInt32(map["shiftX"], CultureInfo.InvariantCulture), -80, 80);
        if (map.ContainsKey("shiftY") && map["shiftY"] != null) cfg.ShiftY = ClampInt(Convert.ToInt32(map["shiftY"], CultureInfo.InvariantCulture), -40, 40);
        if (map.ContainsKey("direction") && map["direction"] != null) cfg.Direction = Convert.ToInt32(map["direction"], CultureInfo.InvariantCulture) == 0 ? 0 : 1;
        return cfg;
    }

    static double Clamp(double v, double min, double max) { return v < min ? min : (v > max ? max : v); }
    static int ClampInt(int v, int min, int max) { return v < min ? min : (v > max ? max : v); }
}

// Sends raw TSPL2 directly to the Windows print queue (RAW datatype), bypassing GDI DEVMODE scaling/sensor defaults.
internal static class TsplPrinter {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct DocInfo1 {
        public string DocName;
        public string OutputFile;
        public string DataType;
    }

    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool OpenPrinter(string name, out IntPtr printer, IntPtr defaults);
    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern int StartDocPrinter(IntPtr printer, int level, ref DocInfo1 info);
    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool StartPagePrinter(IntPtr printer);
    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool WritePrinter(IntPtr printer, byte[] data, int count, out int written);
    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool EndPagePrinter(IntPtr printer);
    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool EndDocPrinter(IntPtr printer);
    [DllImport("winspool.drv", SetLastError = true)]
    static extern bool ClosePrinter(IntPtr printer);

    static string Fmt(double v) { return v.ToString("0.##", CultureInfo.InvariantCulture); }

    // Converts iliosDB packed 1-bit pixels (1=ink, 0=white) into TSPL BITMAP bytes (0=ink, 1=white) with optional shift.
    internal static byte[] ToTsplBitmap(byte[] bits, int width, int srcHeight, int dstHeight, int shiftX, int shiftY) {
        if (width % 8 != 0 || bits.Length * 8 != width * srcHeight) throw new Exception("Invalid dot count");
        int rowBytes = width / 8;
        var output = new byte[rowBytes * dstHeight];
        for (int i = 0; i < output.Length; i++) output[i] = 0xFF;

        for (int y = 0; y < srcHeight; y++) {
            int dstY = y + shiftY;
            if (dstY < 0 || dstY >= dstHeight) continue;
            int srcRow = y * rowBytes;
            int dstRow = dstY * rowBytes;
            for (int x = 0; x < width; x++) {
                if ((bits[srcRow + (x >> 3)] & (128 >> (x & 7))) == 0) continue;
                int dstX = x + shiftX;
                if (dstX < 0 || dstX >= width) continue;
                output[dstRow + (dstX >> 3)] &= (byte)~(128 >> (dstX & 7));
            }
        }
        return output;
    }

    internal static void Print(string printerName, object[] pages, int width, int height, TsplConfig cfg) {
        int rowBytes = width / 8;
        bool pitchMode = cfg.Engine == "tspl_pitch";
        int dstHeight = pitchMode ? Math.Max(height, Math.Min(200, (int)Math.Round(cfg.PitchMm * 8.0))) : height;
        int bitmapShiftY = pitchMode ? cfg.ShiftY : 0;

        using (var ms = new MemoryStream()) {
            Action<string> writeAscii = s => {
                var b = Encoding.ASCII.GetBytes(s);
                ms.Write(b, 0, b.Length);
            };

            if (pitchMode) {
                writeAscii("SIZE 72 mm," + Fmt(cfg.PitchMm) + " mm\r\n");
                writeAscii("GAP 0,0\r\n");
                writeAscii("SHIFT 0\r\n");
                writeAscii("SET TEAR OFF\r\n");
            } else {
                writeAscii("SIZE 72 mm,10 mm\r\n");
                writeAscii("GAP " + Fmt(cfg.GapMm) + " mm,0 mm\r\n");
                writeAscii("SHIFT " + cfg.ShiftY.ToString(CultureInfo.InvariantCulture) + "\r\n");
                writeAscii("SET TEAR ON\r\n");
            }
            writeAscii("SPEED " + Fmt(cfg.Speed) + "\r\n");
            writeAscii("DENSITY " + cfg.Density.ToString(CultureInfo.InvariantCulture) + "\r\n");
            writeAscii("DIRECTION " + cfg.Direction.ToString(CultureInfo.InvariantCulture) + "\r\n");
            writeAscii("REFERENCE 0,0\r\n");
            writeAscii("SET PEEL OFF\r\n");
            writeAscii("SET CUTTER OFF\r\n");

            foreach (Map page in pages) {
                var bits = Convert.FromBase64String((string)page["bits"]);
                int count = Convert.ToInt32(page["count"], CultureInfo.InvariantCulture);
                if (count < 1) continue;
                var bitmap = ToTsplBitmap(bits, width, height, dstHeight, cfg.ShiftX, bitmapShiftY);
                writeAscii("CLS\r\n");
                writeAscii("BITMAP 0,0," + rowBytes.ToString(CultureInfo.InvariantCulture) + "," + dstHeight.ToString(CultureInfo.InvariantCulture) + ",0,");
                ms.Write(bitmap, 0, bitmap.Length);
                writeAscii("\r\n");
                writeAscii("PRINT 1," + count.ToString(CultureInfo.InvariantCulture) + "\r\n");
            }

            SendRaw(printerName, "IliosDB TSPL " + printerName, ms.ToArray());
        }
    }

    internal static void Calibrate(string printerName, TsplConfig cfg) {
        int gapDots = Math.Max(8, (int)Math.Round(cfg.GapMm * 8.0));
        var sb = new StringBuilder();
        sb.Append("SIZE 72 mm,10 mm\r\n");
        sb.Append("GAP ").Append(Fmt(cfg.GapMm)).Append(" mm,0 mm\r\n");
        sb.Append("SPEED ").Append(Fmt(cfg.Speed)).Append("\r\n");
        sb.Append("DENSITY ").Append(cfg.Density.ToString(CultureInfo.InvariantCulture)).Append("\r\n");
        sb.Append("DIRECTION ").Append(cfg.Direction.ToString(CultureInfo.InvariantCulture)).Append("\r\n");
        sb.Append("SET TEAR ON\r\n");
        sb.Append("GAPDETECT 80,").Append(gapDots.ToString(CultureInfo.InvariantCulture)).Append("\r\n");
        SendRaw(printerName, "IliosDB Calibrate " + printerName, Encoding.ASCII.GetBytes(sb.ToString()));
    }

    static void SendRaw(string printerName, string docTitle, byte[] payload) {
        IntPtr handle;
        if (!OpenPrinter(printerName, out handle, IntPtr.Zero))
            throw new Exception("OpenPrinter " + printerName + " " + Marshal.GetLastWin32Error());
        bool docStarted = false;
        bool pageStarted = false;
        try {
            var info = new DocInfo1 { DocName = docTitle, OutputFile = null, DataType = "RAW" };
            if (StartDocPrinter(handle, 1, ref info) <= 0)
                throw new Exception("StartDocPrinter " + Marshal.GetLastWin32Error());
            docStarted = true;
            if (!StartPagePrinter(handle))
                throw new Exception("StartPagePrinter " + Marshal.GetLastWin32Error());
            pageStarted = true;
            int written;
            if (!WritePrinter(handle, payload, payload.Length, out written) || written != payload.Length)
                throw new Exception("WritePrinter " + Marshal.GetLastWin32Error());
        } finally {
            if (pageStarted) EndPagePrinter(handle);
            if (docStarted) EndDocPrinter(handle);
            ClosePrinter(handle);
        }
    }
}
