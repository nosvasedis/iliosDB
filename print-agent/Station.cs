using System;
using System.IO;
using System.Collections.Generic;
using System.Linq;
using System.Management;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32;
using Map = System.Collections.Generic.Dictionary<string,object>;

class Station {
    const string url = "https://mtwkkzwveuskdcjkaiag.supabase.co/rest/v1/rpc/ilios_station";
    const string key = "sb_publishable_wCP1B81ATC-jjMx99mq14A_3J18p_dO";
    static string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"IliosPrint");
    static string token;
    static JavaScriptSerializer json = new JavaScriptSerializer {MaxJsonLength=8000000};
    static string Hash(byte[] bytes) {
        using(var s=SHA256.Create()) return BitConverter.ToString(s.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
    }
    static void Identity() {
        Directory.CreateDirectory(folder);
        string file=Path.Combine(folder,"station.bin");
        if(!File.Exists(file)) {
            var bytes=new byte[32];
            using(var g=RandomNumberGenerator.Create()) g.GetBytes(bytes);
            File.WriteAllBytes(file,ProtectedData.Protect(bytes,null,DataProtectionScope.CurrentUser));
        }
        token=Convert.ToBase64String(ProtectedData.Unprotect(File.ReadAllBytes(file),null,DataProtectionScope.CurrentUser));
        File.WriteAllText(Path.Combine(folder,"pair.txt"),Hash(Encoding.UTF8.GetBytes(token)));
    }
    static Map Rpc(string action,object args) {
        using(var web=new WebClient()) {
            web.Encoding=Encoding.UTF8;
            web.Headers["apikey"]=key;
            web.Headers["Content-Type"]="application/json";
            return json.Deserialize<Map>(web.UploadString(url,json.Serialize(new {token,action,args})));
        }
    }
    [DllImport("winspool.drv",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern bool OpenPrinter(string name,out IntPtr printer,IntPtr defaults);
    [DllImport("winspool.drv",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern bool SetPrinter(IntPtr printer,int level,ref IntPtr info,int command);
    [DllImport("winspool.drv")] static extern bool ClosePrinter(IntPtr printer);

    class Device {
        public string id,name,vid,driver,hash,modeHash;
        public int width,height;
        public byte[] mode;
        public string port;
        public bool Connected(HashSet<string> ids) {
            var root=@"HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\Print\";
            port=Registry.GetValue(root+"Printers\\"+name,"Port","") as string;
            if(port==null || !port.StartsWith("USB")) return false;
            var instance=Registry.GetValue(root+@"Monitors\USB Monitor\Ports\"+port,"Device Id","") as string;
            return instance!=null && instance.StartsWith(@"USB\"+vid+@"\",StringComparison.OrdinalIgnoreCase) && ids.Contains(instance);
        }
        public void Validate() {
            if(Hash(mode)!=modeHash) throw new Exception(name+" profile mismatch");
            var path=Path.Combine(Environment.SystemDirectory,@"spool\drivers\x64\3",driver);
            var installed=Registry.GetValue(@"HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\Print\Printers\"+name,"Printer Driver",null);
            if(!name.Equals(installed) || Hash(File.ReadAllBytes(path))!=hash) throw new Exception(name+" driver mismatch");
        }
        public void Sync(bool dry) {
            Validate();
            var current=Registry.GetValue(@"HKEY_CURRENT_USER\Printers\DevModes2",name,null) as byte[];
            var perUser=Registry.GetValue(@"HKEY_CURRENT_USER\Printers\DevModePerUser",name,null) as byte[];
            if(current!=null && current.SequenceEqual(mode) && (perUser==null || perUser.SequenceEqual(mode))) return;
            if(dry) throw new Exception(name+" needs synchronization");
            IntPtr h;
            if(!OpenPrinter(name,out h,IntPtr.Zero)) throw new Exception("OpenPrinter "+name);
            var ptr=Marshal.AllocHGlobal(mode.Length);
            try {
                Marshal.Copy(mode,0,ptr,mode.Length);
                if(!SetPrinter(h,9,ref ptr,0)) throw new Exception("SetPrinter "+name+" "+Marshal.GetLastWin32Error());
            } finally { Marshal.FreeHGlobal(ptr);ClosePrinter(h); }
        }
        public void Send(object[] pages, Map config) {
            if(!Connected(Usb())) throw new Exception("Disconnected");
            var tspl=id=="tsc" ? TsplConfig.From(config) : null;
            if(tspl!=null && tspl.IsTspl) {
                TsplPrinter.Print(name,pages,width,height,tspl);
                return;
            }
            Validate();
            using(var printer=new DotPrinter(name,mode,width,height)) {
                printer.Begin(name);
                foreach(Map page in pages) {
                    var bits=Convert.FromBase64String((string)page["bits"]);
                    for(int i=0;i<(int)page["count"];i++) printer.Page(bits);
                }
                printer.Finish();
            }
        }
        public void Calibrate(Map config) {
            if(id!="tsc") throw new Exception("Calibration only supported on TSC");
            if(!Connected(Usb())) throw new Exception("Disconnected");
            TsplPrinter.Calibrate(name,TsplConfig.From(config));
        }
    }
    static Device[] devices={
        new Device{id="sato",name="SATO CX400",vid="VID_0557&PID_2006",width=240,height=120,driver="BSIdrv56.dll",
            hash="f296fca335e662f6d3276206f6ebaccb84a40f54b2b6d70df9ed6e31c75d9e27",
            modeHash="b09445f84f2fa8e40acc471ac7de6eb3b6da1e4e78ce1c00f59efc51a58791c8"},
        new Device{id="tsc",name="TSC TTP-244",vid="VID_1203&PID_0113",width=576,height=80,driver="ss#tsc-e.d64",
            hash="0a7da80c26bb6d4b9e82db92418ee35b87964a247a4eb5ad6ec8070a96c4be99",
            modeHash="97702738ff6e9bcba554cc382d9a217539cf31d42e1d217e934021b66bbedd67"}
    };
    static HashSet<string> Usb() {
        var ids=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        using(var q=new ManagementObjectSearcher("SELECT DeviceID FROM Win32_PnPEntity WHERE ConfigManagerErrorCode=0 AND DeviceID LIKE 'USB%'"))
        using(var rows=q.Get()) foreach(ManagementObject row in rows) ids.Add((string)row["DeviceID"]);
        return ids;
    }
    static void Log(string message) {
        File.WriteAllText(Path.Combine(folder,"status.txt"),DateTime.Now+" "+message);
    }
    static void Run(bool check) {
        var next=DateTime.MinValue;
        var active=new HashSet<string>();
        do {
            try {
                var ids=Usb();
                if(DateTime.UtcNow>=next) {
                    var profiles=Rpc("profiles",new {});
                    foreach(var d in devices) d.mode=Convert.FromBase64String((string)profiles[d.id]);
                    next=DateTime.UtcNow.AddMinutes(5);
                    active.Clear();
                }
                var ready=new List<string>();
                var status=new List<string>();
                foreach(var d in devices) {
                    try {
                        var present=d.Connected(ids);
                        if(check || (present && !active.Contains(d.id))) d.Sync(check);
                        if(present && (check || !active.Contains(d.id))) using(new DotPrinter(d.name,d.mode,d.width,d.height)) {}
                        if(present) ready.Add(d.id);
                        status.Add(d.name+" "+(present?"USB OK":"offline"));
                    } catch(Exception ex){status.Add(ex.Message);if(check) throw;}
                }
                active=new HashSet<string>(ready);
                Log(String.Join(", ",status));
                if(check) return;
                var job=Rpc("poll",new {devices=ready,tspl=true});
                if(job.ContainsKey("id")) {
                    string state="error";
                    try {
                        var device=devices.Single(d=>d.id==(string)job["model"]);
                        var kind=job.ContainsKey("kind") && job["kind"]!=null ? (string)job["kind"] : "print";
                        var cfg=job.ContainsKey("config") ? job["config"] as Map : null;
                        if(kind=="calibrate") {
                            device.Calibrate(cfg);
                        } else {
                            var pages=((System.Collections.IEnumerable)job["pages"]).Cast<object>().ToArray();
                            device.Send(pages,cfg);
                        }
                        state="spooled";
                    } finally { Rpc("finish",new {id=job["id"],state}); }
                }
                Thread.Sleep(4000);
            } catch(Exception ex) {
                Log(ex.Message);
                if(check) throw;
                Thread.Sleep(15000);
            }
        }while(true);
    }
    [STAThread] static int Main(string[] args) {
        try {
            ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
            Identity();
            if(args.Contains("/pair")) return 0;
            if(args.Contains("/check")) {Run(true);return 0;}
            bool first;
            using(var mutex=new Mutex(true,@"Local\IliosPrintStation",out first)) {
                if(first) Run(false);
            }
            return 0;
        }catch(Exception ex){Log(ex.Message);return 1;}
    }
}
