// SIPA-UI.exe — jendela aplikasi SIPA di komputer server (PC master).
//
//   SIPA-UI.exe            nyalakan server (SIPA.exe --serve, tanpa konsol) bila belum jalan, lalu buka jendela
//   SIPA-UI.exe --server   hanya nyalakan server lalu keluar (dipakai shortcut Startup saat login Windows)
//
// Menutup jendela utama menampilkan konfirmasi: tutup jendela saja (server tetap jalan, PC/HP lain tetap bisa
// mengakses) atau matikan server juga. Mematikan server juga bisa dari Pengaturan → Matikan server.
// Dikompilasi build.mjs dengan csc.exe bawaan .NET Framework 4.x (bahasa C# 5: tanpa $"", ?., =>-member).
// Dibundel di dalam SIPA.exe (aset SEA) dan diekstrak installer ke folder yang sama dengan SIPA.exe.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Reflection.AssemblyTitle("SIPA")]
[assembly: System.Reflection.AssemblyProduct("SIPA")]
[assembly: System.Reflection.AssemblyDescription("SIPA - Sistem Pencatatan")]

static class Program
{
    public static readonly string Dir = AppDomain.CurrentDomain.BaseDirectory;
    public static int Port;
    public static string BaseUrl;

    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);

    [STAThread]
    static int Main(string[] args)
    {
        Port = EnvInt("SIPA_PORT", ConfigPort());
        BaseUrl = "http://localhost:" + Port + "/";
        bool serverOnly = args.Contains("--server");

        if (!serverOnly)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
        }

        string err;
        if (!EnsureServer(out err))
        {
            if (!serverOnly) MessageBox.Show(err, "SIPA tidak bisa dinyalakan", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        if (serverOnly) return 0;

        // Satu jendela utama saja: kalau sudah terbuka, tampilkan yang itu
        bool created;
        using (var mutex = new Mutex(true, "Local\\SIPA-UI-" + Port, out created))
        {
            if (!created) { ActivateExisting(); return 0; }
            Application.Run(new MainForm(BaseUrl, true));
        }
        return 0;
    }

    // Sama dengan src/config.js: data\config.json ("port"), bawaan 7420
    static int ConfigPort()
    {
        try
        {
            var json = File.ReadAllText(Path.Combine(DataDir(), "config.json"), Encoding.UTF8);
            var m = System.Text.RegularExpressions.Regex.Match(json, "\"port\"\\s*:\\s*(\\d+)");
            int v;
            if (m.Success && int.TryParse(m.Groups[1].Value, out v) && v >= 1024 && v <= 65535) return v;
        }
        catch { }
        return 7420;
    }

    static int EnvInt(string name, int dflt)
    {
        int v;
        return int.TryParse(Environment.GetEnvironmentVariable(name), out v) ? v : dflt;
    }

    static void ActivateExisting()
    {
        var me = Process.GetCurrentProcess();
        foreach (var p in Process.GetProcessesByName(me.ProcessName))
        {
            if (p.Id == me.Id || p.MainWindowHandle == IntPtr.Zero) continue;
            if (IsIconic(p.MainWindowHandle)) ShowWindow(p.MainWindowHandle, 9); // SW_RESTORE
            SetForegroundWindow(p.MainWindowHandle);
            return;
        }
    }

    // Minta server berhenti (sama seperti update): kunci di data\instance.key, hanya dari komputer ini
    public static bool StopServer()
    {
        try
        {
            var key = File.ReadAllText(Path.Combine(DataDir(), "instance.key")).Trim();
            var body = Encoding.UTF8.GetBytes("{\"key\":\"" + key + "\",\"reason\":\"ui\"}");
            var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + Port + "/_sipa/shutdown");
            req.Method = "POST";
            req.ContentType = "application/json";
            req.Timeout = 3000;
            req.Proxy = null;
            using (var s = req.GetRequestStream()) s.Write(body, 0, body.Length);
            using (var res = (HttpWebResponse)req.GetResponse()) { }
            for (int i = 0; i < 20 && Ping(); i++) Thread.Sleep(250);
            return !Ping();
        }
        catch { return false; }
    }

    public static bool Ping()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + Port + "/_sipa/ping");
            req.Timeout = 1500;
            req.Proxy = null;
            using (var res = (HttpWebResponse)req.GetResponse())
            using (var r = new StreamReader(res.GetResponseStream()))
                return r.ReadToEnd().Contains("\"app\":\"SIPA\"");
        }
        catch { return false; }
    }

    // Folder data sama dengan aturan main.js: SIPA_DATA, atau SIPA_HOME\data, atau %LOCALAPPDATA%\SIPA\data
    public static string DataDir()
    {
        var d = Environment.GetEnvironmentVariable("SIPA_DATA");
        if (!string.IsNullOrEmpty(d)) return d;
        var home = Environment.GetEnvironmentVariable("SIPA_HOME");
        if (string.IsNullOrEmpty(home))
            home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SIPA");
        return Path.Combine(home, "data");
    }

    static string LastFatal()
    {
        try
        {
            var log = Path.Combine(DataDir(), "sipa.log");
            var line = File.ReadAllLines(log, Encoding.UTF8).LastOrDefault(l => l.Contains(" FATAL "));
            if (line != null) return line.Substring(line.IndexOf(" FATAL ") + 7).Trim();
        }
        catch { }
        return null;
    }

    static bool EnsureServer(out string err)
    {
        err = null;
        if (Ping()) return true;
        var exe = Path.Combine(Dir, "SIPA.exe");
        if (!File.Exists(exe))
        {
            err = "File SIPA.exe tidak ditemukan di " + Dir + ".\n\nJalankan ulang file instalasi SIPA.exe.";
            return false;
        }
        Process p;
        try
        {
            var psi = new ProcessStartInfo(exe, "--serve")
            {
                UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Dir,
            };
            p = Process.Start(psi);
        }
        catch (Exception e)
        {
            err = "Server SIPA gagal dijalankan: " + e.Message + "\n\nCoba lagi, atau hubungi teknisi.";
            return false;
        }
        for (int i = 0; i < 60; i++)
        {
            Thread.Sleep(500);
            if (Ping()) return true;
            if (p.HasExited)
            {
                err = LastFatal() ?? "Server SIPA berhenti sendiri saat dinyalakan.";
                err += "\n\nCatatan lengkap: " + Path.Combine(DataDir(), "sipa.log");
                return false;
            }
        }
        err = "Server SIPA tidak menjawab setelah 30 detik.\n\nTutup pesan ini lalu buka SIPA lagi. Kalau tetap gagal, hubungi teknisi.\n" +
              "Catatan: " + Path.Combine(DataDir(), "sipa.log");
        return false;
    }

    public static bool IsSipaUrl(string url)
    {
        Uri u;
        return Uri.TryCreate(url, UriKind.Absolute, out u)
            && (u.Host == "localhost" || u.Host == "127.0.0.1" || u.Host == "[::1]")
            && u.Port == Port;
    }

    public static void OpenExternal(string url)
    {
        try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
    }
}

class MainForm : Form
{
    readonly WebView2 web = new WebView2();
    readonly string startUrl;
    readonly bool isMain;

    public MainForm(string url, bool main)
    {
        startUrl = url;
        isMain = main;
        Text = "SIPA";
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        StartPosition = FormStartPosition.CenterScreen;
        Size = main ? new Size(1280, 860) : new Size(1000, 800);
        MinimumSize = new Size(800, 560);
        if (main) WindowState = FormWindowState.Maximized;
        web.Dock = DockStyle.Fill;
        Controls.Add(web);
        Load += OnLoad;
    }

    async void OnLoad(object sender, EventArgs e)
    {
        try
        {
            var userData = Path.Combine(Program.DataDir(), "webview");
            var env = await CoreWebView2Environment.CreateAsync(null, userData, null);
            await web.EnsureCoreWebView2Async(env);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            MessageBox.Show("Komponen Microsoft Edge WebView2 belum terpasang di komputer ini.\n\n" +
                "SIPA dibuka di browser. Server tetap berjalan untuk PC lain.\n" +
                "Agar jendela SIPA bisa dipakai, pasang \"WebView2 Runtime\" dari Microsoft (minta bantuan teknisi).",
                "SIPA", MessageBoxButtons.OK, MessageBoxIcon.Information);
            Program.OpenExternal(startUrl);
            Close();
            return;
        }
        catch (Exception ex)
        {
            MessageBox.Show("Jendela SIPA gagal dibuka: " + ex.Message + "\n\nSIPA dibuka di browser.", "SIPA",
                MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Program.OpenExternal(startUrl);
            Close();
            return;
        }

        var cw = web.CoreWebView2;
        cw.Settings.IsStatusBarEnabled = false;
        cw.Settings.AreDevToolsEnabled = false;
        cw.Settings.IsZoomControlEnabled = true;
        cw.DocumentTitleChanged += delegate
        {
            var t = cw.DocumentTitle;
            Text = string.IsNullOrEmpty(t) || t.StartsWith("http") ? "SIPA" : t;
        };
        // Halaman di luar SIPA (jarang) dibuka di browser biasa
        cw.NavigationStarting += (s, a) =>
        {
            if (!Program.IsSipaUrl(a.Uri) && !a.Uri.StartsWith("data:") && !a.Uri.StartsWith("about:"))
            {
                a.Cancel = true;
                Program.OpenExternal(a.Uri);
            }
        };
        // Link "buka di tab baru" (cetak poster, bukti, dll.) → jendela SIPA baru
        cw.NewWindowRequested += (s, a) =>
        {
            a.Handled = true;
            if (Program.IsSipaUrl(a.Uri)) new MainForm(a.Uri, false).Show();
            else Program.OpenExternal(a.Uri);
        };
        cw.ProcessFailed += (s, a) =>
        {
            if (a.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) Close();
            else cw.Reload();
        };
        cw.Navigate(startUrl);
    }

    // Jendela utama ditutup oleh pengguna → tanya dulu, karena server lokal masih berjalan
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        if (!isMain || e.Cancel || e.CloseReason != CloseReason.UserClosing || !Program.Ping()) return;
        var r = MessageBox.Show(this,
            "Server SIPA sedang berjalan di komputer ini.\n" +
            "PC dan HP lain masih memakai SIPA lewat alamat server.\n\n" +
            "Ya\t= tutup jendela saja, server tetap berjalan (disarankan)\n" +
            "Tidak\t= matikan server juga (PC/HP lain tidak bisa mengakses SIPA)\n" +
            "Batal\t= kembali ke SIPA",
            "Tutup SIPA?", MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question, MessageBoxDefaultButton.Button1);
        if (r == DialogResult.Cancel) { e.Cancel = true; return; }
        if (r == DialogResult.No)
        {
            var ok = MessageBox.Show(this, "Matikan server SIPA sekarang?\n\nSemua petugas di PC/HP lain akan terputus " +
                "sampai SIPA dibuka lagi di komputer ini.", "Matikan server",
                MessageBoxButtons.OKCancel, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2);
            if (ok != DialogResult.OK) { e.Cancel = true; return; }
            Cursor = Cursors.WaitCursor;
            if (!Program.StopServer())
            {
                Cursor = Cursors.Default;
                MessageBox.Show(this, "Server gagal dimatikan. Coba lagi, atau matikan dari Pengaturan → Matikan server.",
                    "SIPA", MessageBoxButtons.OK, MessageBoxIcon.Error);
                e.Cancel = true;
            }
        }
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        base.OnFormClosed(e);
        // Jendela utama ditutup → jendela cetak yang masih terbuka ikut ditutup; server tetap berjalan
        if (isMain) Application.Exit();
    }
}
