using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("绕梁 · 单文件版")]
[assembly: AssemblyDescription("绕梁 · 文本转语音循环播放器（单文件版）")]
[assembly: AssemblyProduct("绕梁")]
[assembly: AssemblyCompany("RaoLiang")]
[assembly: AssemblyVersion("__VERSION__.0")]
[assembly: AssemblyFileVersion("__VERSION__.0")]

namespace RaoLiangLauncher
{
    internal static class Program
    {
        internal const string AppVersion = "__VERSION__";
        private const string AppExeName = "绕梁.exe";

        [STAThread]
        private static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string baseDir = Path.Combine(local, "RaoLiang");
            string appDir = Path.Combine(baseDir, "app");
            // Optional override (used for testing / custom installs).
            string overrideDir = Environment.GetEnvironmentVariable("RAOLIANG_APP_DIR");
            if (!string.IsNullOrEmpty(overrideDir)) appDir = overrideDir;
            string exePath = Path.Combine(appDir, AppExeName);
            string markerPath = Path.Combine(appDir, ".raoliang-version");

            bool ready = File.Exists(exePath) && ReadMarker(markerPath) == AppVersion;

            if (!ready)
            {
                try
                {
                    using (PrepForm form = new PrepForm(appDir, markerPath))
                    {
                        Application.Run(form);
                        if (form.Error != null) throw form.Error;
                    }
                }
                catch (Exception ex)
                {
                    MessageBox.Show("准备绕梁时出错了：\r\n" + ex.Message, "绕梁", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return 1;
                }
            }

            try
            {
                ProcessStartInfo info = new ProcessStartInfo(exePath);
                info.WorkingDirectory = appDir;
                info.UseShellExecute = false;
                if (args != null && args.Length > 0)
                {
                    string joined = "";
                    foreach (string a in args)
                    {
                        joined += (joined.Length > 0 ? " " : "") + "\"" + a.Replace("\"", "\\\"") + "\"";
                    }
                    info.Arguments = joined;
                }
                Process.Start(info);
                return 0;
            }
            catch (Exception ex)
            {
                MessageBox.Show("启动绕梁失败：\r\n" + ex.Message, "绕梁", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }

        private static string ReadMarker(string path)
        {
            try
            {
                return File.Exists(path) ? File.ReadAllText(path).Trim() : "";
            }
            catch
            {
                return "";
            }
        }

        /// <summary>Expand the embedded payload.zip (first path segment stripped) into appDir.</summary>
        internal static void ExtractPayload(string appDir, string markerPath, Action<int> report)
        {
            try
            {
                if (Directory.Exists(appDir)) Directory.Delete(appDir, true);
            }
            catch
            {
                /* an old copy may still be in use; overwrite files below */
            }
            Directory.CreateDirectory(appDir);

            using (Stream res = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
            {
                if (res == null) throw new Exception("找不到内置的程序包");
                using (ZipArchive archive = new ZipArchive(res, ZipArchiveMode.Read))
                {
                    int total = archive.Entries.Count;
                    int done = 0;
                    foreach (ZipArchiveEntry entry in archive.Entries)
                    {
                        string name = entry.FullName.Replace('\\', '/');
                        int slash = name.IndexOf('/');
                        if (slash >= 0)
                        {
                            string rel = name.Substring(slash + 1);
                            if (rel.Length > 0)
                            {
                                if (rel.EndsWith("/"))
                                {
                                    Directory.CreateDirectory(Path.Combine(appDir, rel.Replace('/', Path.DirectorySeparatorChar)));
                                }
                                else
                                {
                                    string dest = Path.Combine(appDir, rel.Replace('/', Path.DirectorySeparatorChar));
                                    string dir = Path.GetDirectoryName(dest);
                                    if (dir != null && !Directory.Exists(dir)) Directory.CreateDirectory(dir);
                                    entry.ExtractToFile(dest, true);
                                }
                            }
                        }
                        done++;
                        if (done % 3 == 0 || done == total) report(done * 100 / Math.Max(1, total));
                    }
                }
            }
            File.WriteAllText(markerPath, AppVersion);
            report(100);
        }
    }

    internal sealed class PrepForm : Form
    {
        private readonly string appDir;
        private readonly string markerPath;
        private readonly Label status;
        private readonly Panel track;
        private readonly Panel fill;
        private Thread worker;
        internal Exception Error;

        internal PrepForm(string appDir, string markerPath)
        {
            this.appDir = appDir;
            this.markerPath = markerPath;

            Text = "绕梁";
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(460, 168);
            BackColor = Color.FromArgb(246, 247, 251);
            ShowInTaskbar = true;
            TopMost = true;
            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch
            {
                /* icon is optional */
            }

            Label title = new Label();
            title.Text = "绕梁";
            title.Font = new Font("Microsoft YaHei UI", 20F, FontStyle.Bold);
            title.ForeColor = Color.FromArgb(28, 28, 30);
            title.AutoSize = true;
            title.Location = new Point(30, 22);
            Controls.Add(title);

            status = new Label();
            status.Text = "正在准备语音引擎和离线声音…（第一次打开需要几秒钟）";
            status.Font = new Font("Microsoft YaHei UI", 9.5F);
            status.ForeColor = Color.FromArgb(110, 110, 115);
            status.AutoSize = true;
            status.Location = new Point(32, 66);
            Controls.Add(status);

            track = new Panel();
            track.BackColor = Color.FromArgb(226, 228, 236);
            track.Location = new Point(32, 108);
            track.Size = new Size(396, 10);
            Controls.Add(track);

            fill = new Panel();
            fill.BackColor = Color.FromArgb(10, 132, 255);
            fill.Location = new Point(0, 0);
            fill.Size = new Size(0, 10);
            track.Controls.Add(fill);
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            try
            {
                using (GraphicsPath path = RoundedPath(new Rectangle(0, 0, Width, Height), 18))
                {
                    Region = new Region(path);
                }
            }
            catch
            {
                /* rounded corners are cosmetic */
            }
            worker = new Thread(Work);
            worker.IsBackground = true;
            worker.Start();
        }

        private void Work()
        {
            try
            {
                Program.ExtractPayload(appDir, markerPath, Report);
                BeginInvoke(new Action(Close));
            }
            catch (Exception ex)
            {
                Error = ex;
                try
                {
                    BeginInvoke(new Action(Close));
                }
                catch
                {
                    /* window already gone */
                }
            }
        }

        private void Report(int pct)
        {
            if (IsDisposed || !IsHandleCreated) return;
            try
            {
                BeginInvoke(new Action(delegate
                {
                    if (IsDisposed) return;
                    int w = Math.Max(0, Math.Min(track.Width, track.Width * pct / 100));
                    fill.Width = w;
                    if (pct >= 100) status.Text = "正在打开绕梁…";
                }));
            }
            catch
            {
                /* form closed */
            }
        }

        private static GraphicsPath RoundedPath(Rectangle r, int radius)
        {
            int d = radius * 2;
            GraphicsPath p = new GraphicsPath();
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }
    }
}
