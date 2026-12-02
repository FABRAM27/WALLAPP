using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;

// Windows' built-in .NET Framework runs this launcher without a separate install.
class StartWallapp {
    static int Port = 48721;
    static string Origin { get { return "http://127.0.0.1:"+Port+"/"; } }
    static readonly Dictionary<string,string> Files = new Dictionary<string,string> {
        {"index.html","text/html; charset=utf-8"},{"style.css","text/css; charset=utf-8"},
        {"ui.js","text/javascript; charset=utf-8"},{"model.js","text/javascript; charset=utf-8"},
        {"loans.js","text/javascript; charset=utf-8"},{"management.js","text/javascript; charset=utf-8"},
        {"store.js","text/javascript; charset=utf-8"},{"icon.svg","image/svg+xml"}
    };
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
                if(path=="wallapp-instance") { type="text/plain";body=Encoding.ASCII.GetBytes("Wallapp-local-0.2.0"); }
                else if(Files.TryGetValue(path,out type)&&File.Exists(Path.Combine(root,path))) body=File.ReadAllBytes(Path.Combine(root,path));
                else {status="404 Not Found";type="text/plain";body=Encoding.ASCII.GetBytes("File not found.");}
                string headers="HTTP/1.1 "+status+"\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'\r\nContent-Type: "+type+"\r\nContent-Length: "+body.Length+"\r\n\r\n";
                byte[] h=Encoding.ASCII.GetBytes(headers);stream.Write(h,0,h.Length);stream.Write(body,0,body.Length);
            }
        } catch(IOException) {} catch(SocketException) {}
    }
    [STAThread] static void Main(string[] args) {
        bool test=Array.IndexOf(args,"--test-server")>=0;
        if(test) {
            Port=48722;
            if(args.Length==2 && (!Int32.TryParse(args[1],out Port)||Port<1024||Port>65535)){Environment.ExitCode=2;return;}
        }
        try {
            root=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app");
            foreach(var f in Files.Keys) if(!File.Exists(Path.Combine(root,f))) throw new IOException("Extract the complete Wallapp package before launching. Missing "+f);
            var server=new TcpListener(IPAddress.Loopback,Port);server.ExclusiveAddressUse=true;
            try {server.Start();} catch(SocketException) {
                if(test) throw;
                using(var web=new WebClient()) {
                    web.Proxy=null;
                    try {if(web.DownloadString(Origin+"wallapp-instance")=="Wallapp-local-0.2.0"){if(!test)Process.Start(Origin);return;}}catch(WebException){}
                }
                throw new IOException("Wallapp's local address is in use. Exit the previous Wallapp launcher from the Windows notification area, then double-click Start Wallapp again. If another application is using port 48721, close it and retry.");
            }
            var worker=new Thread(delegate(){
                try{while(true)ThreadPool.QueueUserWorkItem(Serve,server.AcceptTcpClient());}catch(SocketException){}catch(ObjectDisposedException){}
            });worker.IsBackground=true;worker.Start();
            if(test){worker.Join();return;}
            using(var tray=new NotifyIcon()){
                tray.Icon=System.Drawing.SystemIcons.Application;tray.Text="Wallapp local launcher";tray.Visible=true;
                tray.ContextMenu=new ContextMenu(new[]{new MenuItem("Open Wallapp",(s,e)=>Process.Start(Origin)),new MenuItem("Exit Wallapp launcher",(s,e)=>Application.Exit())});
                tray.DoubleClick+=(s,e)=>Process.Start(Origin);
                Process.Start(Origin);Application.Run();tray.Visible=false;server.Stop();
            }
        }catch(Exception e){if(!test)MessageBox.Show(e.Message,"Wallapp",MessageBoxButtons.OK,MessageBoxIcon.Information);Environment.ExitCode=1;}
    }
}
