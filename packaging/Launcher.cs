using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using System.Drawing;

class Launcher : ApplicationContext {
    static string root = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
    static string session = Path.Combine(root, "data", "desktop-session.txt");
    static Process server;
    static StreamWriter log;
    static object logLock = new object();
    static Mutex mutex;
    NotifyIcon tray;
    string url;

    [STAThread] static void Main() {
        Application.EnableVisualStyles();
        try {
            string hash;
            using (var sha = SHA256.Create()) hash = BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(root.ToLowerInvariant()))).Replace("-", "").Substring(0, 20);
            bool created;
            mutex = new Mutex(true, "Local\\ShengbanStudio-" + hash, out created);
            if (!created) {
                for (int i = 0; i < 40 && !File.Exists(session); i++) Thread.Sleep(100);
                if (File.Exists(session)) Open(File.ReadAllLines(session)[0]);
                return;
            }
            Application.Run(new Launcher());
        } catch (Exception error) {
            MessageBox.Show("无法启动工作室。\n" + error.Message + "\n\n请查看安装目录中的 desktop.log。", "natural-TTS SAPI 3.0", MessageBoxButtons.OK, MessageBoxIcon.Error);
        } finally {
            try { if (server != null && !server.HasExited) { server.Kill(); server.WaitForExit(3000); } } catch {}
            if (log != null) log.Dispose();
            if (mutex != null) mutex.Dispose();
        }
    }

    Launcher() {
        Directory.CreateDirectory(Path.Combine(root, "data"));
        log = new StreamWriter(Path.Combine(root, "desktop.log"), true, Encoding.UTF8); log.AutoFlush = true;
        int port = 0;
        for (int n = 18765; n < 18795; n++) {
            try { var test = new TcpListener(IPAddress.Loopback, n); test.ExclusiveAddressUse = true; test.Start(); test.Stop(); port = n; break; } catch (SocketException) {}
        }
        if (port == 0) throw new Exception("本地端口不可用。");
        url = "http://127.0.0.1:" + port;
        var info = new ProcessStartInfo(Path.Combine(root, "runtime", "python.exe"), "-u \"" + Path.Combine(root, "server.py") + "\" --port " + port);
        info.WorkingDirectory = root; info.UseShellExecute = false; info.CreateNoWindow = true;
        info.RedirectStandardOutput = true; info.RedirectStandardError = true;
        server = new Process(); server.StartInfo = info;
        DataReceivedEventHandler output = (sender, e) => { if (e.Data != null) lock (logLock) log.WriteLine(e.Data); };
        server.OutputDataReceived += output; server.ErrorDataReceived += output;
        server.Start(); server.BeginOutputReadLine(); server.BeginErrorReadLine();
        bool ready = false;
        for (int i = 0; i < 100; i++) {
            if (server.HasExited) throw new Exception("服务启动失败，请查看 desktop.log。");
            try {
                var request = (HttpWebRequest)WebRequest.Create(url + "/api/config"); request.Timeout = 400; request.Proxy = null;
                using (var response = request.GetResponse()) { ready = true; break; }
            } catch (WebException) { Thread.Sleep(150); }
        }
        if (!ready) throw new Exception("服务启动超时。");
        File.WriteAllLines(session, new string[] { url, server.Id.ToString() });
        var menu = new ContextMenuStrip();
        menu.Items.Add("打开章节工作室", null, (s, e) => Open(url));
        menu.Items.Add("打开数据文件夹", null, (s, e) => Open(Path.Combine(root, "data")));
        menu.Items.Add("停止并退出", null, (s, e) => ExitThread());
        tray = new NotifyIcon(); tray.Icon = SystemIcons.Application; tray.Text = "natural-TTS SAPI 3.0 · " + port; tray.ContextMenuStrip = menu;
        tray.DoubleClick += (s, e) => Open(url); tray.Visible = true;
        Open(url);
    }
    static void Open(string path) { Process.Start(new ProcessStartInfo(path) { UseShellExecute = true }); }
    protected override void ExitThreadCore() { if (tray != null) { tray.Visible = false; tray.Dispose(); } base.ExitThreadCore(); }
}
