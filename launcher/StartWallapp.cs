using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyFileVersion(StartWallapp.Version + ".0")]
[assembly: System.Reflection.AssemblyProduct("Wallapp")]

// Windows' built-in .NET Framework runs this launcher without a separate install.
partial class StartWallapp {
    internal const string Version = "0.3.1";
    const string Instance = "Wallapp-local-" + Version;
    static int Port = 48721;
    static string Origin { get { return "http://127.0.0.1:"+Port+"/"; } }
    static string root;
    static void Serve(object item) {
        using(var client=(TcpClient)item) try {
            client.ReceiveTimeout=2500; client.SendTimeout=5000;
            using(var stream=client.GetStream()) {
                var header=new StringBuilder();
                int v;
                while(header.Length<8192&&(v=stream.ReadByte())>=0) {
                    header.Append((char)v);
                    int n=header.Length;
                    if(n>=4&&header[n-4]=='\r'&&header[n-3]=='\n'&&header[n-2]=='\r'&&header[n-1]=='\n') break;
                }
                string[] lines=header.ToString().Split(new[]{"\r\n"},StringSplitOptions.None);
                string[] parts=lines[0].Split(' '); bool host=false;
                foreach(var line in lines) if(line.Equals("Host: 127.0.0.1:"+Port,StringComparison.OrdinalIgnoreCase)) host=true;
                if(!host||parts.Length!=3||parts[0]!="GET") return;
                string path=parts[1]=="/"?"index.html":parts[1].TrimStart('/');
                byte[] body;string type;string status="200 OK";
                if(path=="wallapp-instance") { type="text/plain";body=Encoding.ASCII.GetBytes(Instance); }
                else if(Files.TryGetValue(path,out type)&&File.Exists(Path.Combine(root,path))) body=File.ReadAllBytes(Path.Combine(root,path));
                else {status="404 Not Found";type="text/plain";body=Encoding.ASCII.GetBytes("File not found.");}
                string headers="HTTP/1.1 "+status+"\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'\r\nContent-Type: "+type+"\r\nContent-Length: "+body.Length+"\r\n\r\n";
                byte[] h=Encoding.ASCII.GetBytes(headers);stream.Write(h,0,h.Length);stream.Write(body,0,body.Length);
            }
        } catch(IOException) {} catch(SocketException) {} catch(UnauthorizedAccessException e) { Log("Read app file",e); }
    }
    static readonly string LogPath=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Wallapp","launcher.log");

    static void Log(string stage,Exception error=null) {
        try {
            Directory.CreateDirectory(Path.GetDirectoryName(LogPath));
            File.AppendAllText(LogPath,DateTimeOffset.Now.ToString("o")+" "+Version+" "+stage+
                (error==null?"":" "+error.GetType().Name+": "+error.Message)+Environment.NewLine);
        } catch(Exception) { }
    }

    static string Probe() {
        try {
            var request=(HttpWebRequest)WebRequest.Create(Origin+"wallapp-instance");
            request.Proxy=null;
            request.Timeout=600;
            request.ReadWriteTimeout=600;
            request.AllowAutoRedirect=false;
            request.KeepAlive=false;
            using(var response=request.GetResponse())
            using(var stream=response.GetResponseStream())
            using(var reader=new StreamReader(stream)) {
                var chars=new char[80];
                return new string(chars,0,reader.ReadBlock(chars,0,chars.Length));
            }
        } catch(WebException) { return ""; }
        catch(IOException) { return ""; }
    }

    // A recently closed exclusive socket can retain its port while accepted connections finish.
    static bool Bind(TcpListener server,bool test) {
        const int attempts=12;
        for(int attempt=0;attempt<attempts;attempt++) {
            try { server.ExclusiveAddressUse=true;server.Start();return true; }
            catch(SocketException e) {
                if(test||e.SocketErrorCode!=SocketError.AddressAlreadyInUse&&e.SocketErrorCode!=SocketError.AccessDenied) throw;
                var running=Probe();
                if(running==Instance) return false;
                if(running.StartsWith("Wallapp-local-",StringComparison.Ordinal))
                    throw new IOException("An earlier Wallapp launcher is still open. Exit it from the Windows notification area, then start this copy.",e);
                if(attempt==attempts-1)
                    throw new IOException("Wallapp could not open "+Origin+" Exit any earlier Wallapp launcher, wait a minute, and try again. If another application is using port 48721, close it first.",e);
                Thread.Sleep(300);
            }
        }
        return false;
    }

    static bool OpenBrowser() {
        try {
            using(var process=Process.Start(new ProcessStartInfo(Origin){UseShellExecute=true})) { }
            return true;
        } catch(Exception e) { Log("Open browser",e);return false; }
    }

    static Form AddressWindow(Action exit) {
        var window=new Form {Text="Wallapp",ClientSize=new System.Drawing.Size(420,154),StartPosition=FormStartPosition.CenterScreen,
            FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false};
        var message=new Label {Text="Wallapp is running. Open this address in your usual browser:",AutoSize=true,Left=16,Top=18};
        var address=new TextBox {Text=Origin,ReadOnly=true,Left=16,Top=48,Width=388,AccessibleName="Wallapp browser address"};
        var copy=new Button {Text="Copy address",Left=16,Top=85,Width=112,Height=32};
        copy.Click+=(s,e)=>{address.Focus();address.SelectAll();address.Copy();};
        window.Controls.AddRange(new Control[]{message,address,copy});
        if(exit!=null) {
            var close=new Button {Text="Exit Wallapp",Left=292,Top=85,Width=112,Height=32};
            close.Click+=(s,e)=>exit();
            window.Controls.Add(close);
        }
        window.Shown+=(s,e)=>{address.Focus();address.SelectAll();};
        return window;
    }

    static void RunLauncher() {
        using(var application=new ApplicationContext()) {
            NotifyIcon tray=null;
            Form addressWindow=null;
            Action showAddress=delegate {
                if(addressWindow==null||addressWindow.IsDisposed) {
                    addressWindow=AddressWindow(tray==null?(Action)application.ExitThread:null);
                    if(tray==null) application.MainForm=addressWindow;
                }
                addressWindow.Show();
                addressWindow.Activate();
            };
            Action open=delegate { if(!OpenBrowser()) showAddress(); };
            try {
                tray=new NotifyIcon {Icon=System.Drawing.SystemIcons.Application,Text="Wallapp local launcher"};
                tray.ContextMenu=new ContextMenu(new[]{
                    new MenuItem("Open Wallapp",(s,e)=>open()),
                    new MenuItem("Show browser address",(s,e)=>showAddress()),
                    new MenuItem("Exit Wallapp launcher",(s,e)=>application.ExitThread())});
                tray.DoubleClick+=(s,e)=>open();
                tray.Visible=true;
            } catch(Exception e) {
                Log("Create notification icon",e);
                if(tray!=null) tray.Dispose();
                tray=null;
                showAddress();
            }

            // Start the Windows message loop before invoking the shell. An unavailable browser
            // association only exposes the manual address and leaves the listener running.
            EventHandler firstIdle=null;
            firstIdle=delegate {Application.Idle-=firstIdle;open();};
            Application.Idle+=firstIdle;
            try { Application.Run(application); }
            finally {
                Application.Idle-=firstIdle;
                if(addressWindow!=null) addressWindow.Dispose();
                if(tray!=null) tray.Dispose();
            }
        }
    }

    [STAThread] static void Main(string[] args) {
        bool test=Array.IndexOf(args,"--test-server")>=0;
        if(test) {
            Port=48722;
            if(args.Length==2 && (!Int32.TryParse(args[1],out Port)||Port<1024||Port>65535)){Environment.ExitCode=2;return;}
        }
        TcpListener server=null;
        try {
            root=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app");
            foreach(var f in Files.Keys) if(!File.Exists(Path.Combine(root,f))) throw new IOException("Extract the complete Wallapp package before launching. Missing "+f);
            server=new TcpListener(IPAddress.Loopback,Port);
            if(!Bind(server,test)) {
                if(!OpenBrowser()) using(var address=AddressWindow(null)) address.ShowDialog();
                return;
            }
            var worker=new Thread(delegate(){
                try{while(true)ThreadPool.QueueUserWorkItem(Serve,server.AcceptTcpClient());}catch(SocketException){}catch(ObjectDisposedException){}
            });worker.IsBackground=true;worker.Start();
            if(test){worker.Join();return;}
            bool ready=false;
            for(int attempt=0;attempt<3&&!ready;attempt++) ready=Probe()==Instance;
            if(!ready) throw new IOException("Wallapp started listening, but did not answer at "+Origin);
            Log("Ready "+Origin);
            RunLauncher();
        }catch(Exception e){
            if(!test) {
                Log("Launcher stopped",e);
                MessageBox.Show(e.Message+Environment.NewLine+Environment.NewLine+"Launcher log: "+LogPath,
                    "Wallapp",MessageBoxButtons.OK,MessageBoxIcon.Information);
            }
            else Console.Error.WriteLine(e.Message);
            var socketError=e as SocketException;
            Environment.ExitCode=test&&socketError!=null&&socketError.SocketErrorCode==SocketError.AddressAlreadyInUse?3:1;
        } finally {
            if(server!=null) server.Stop();
        }
    }
}
