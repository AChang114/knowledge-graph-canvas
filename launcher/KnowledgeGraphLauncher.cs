using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        string root = AppDomain.CurrentDomain.BaseDirectory;
        string script = Path.Combine(root, "scripts", "start.mjs");

        if (!File.Exists(script))
        {
            MessageBox.Show(
                "找不到 scripts\\start.mjs。\n请把「知识图谱.exe」放在项目根目录，并保留 scripts 文件夹。",
                "知识图谱",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning);
            return;
        }

        string node = FindNode();
        if (node == null)
        {
            MessageBox.Show(
                "没有找到 Node.js。\n请先安装 Node.js 20.19 或更高版本，然后再启动。",
                "知识图谱",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning);
            return;
        }

        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = node,
                Arguments = "\"" + script + "\"",
                WorkingDirectory = root,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            string logPath = Path.Combine(root, "start.log");
            FileStream logStream;
            try
            {
                logStream = new FileStream(
                    logPath,
                    FileMode.Create,
                    FileAccess.Write,
                    FileShare.ReadWrite);
            }
            catch (IOException)
            {
                // 已有实例把 start.log 占住时，写到单独的文件，保证启动不失败
                logPath = Path.Combine(root, "start-launcher.log");
                logStream = new FileStream(
                    logPath,
                    FileMode.Create,
                    FileAccess.Write,
                    FileShare.ReadWrite);
            }
            var log = new StreamWriter(logStream, new UTF8Encoding(false))
            {
                AutoFlush = true,
            };
            var process = new Process { StartInfo = psi };
            process.OutputDataReceived += (sender, args) =>
            {
                if (args.Data != null) log.WriteLine(args.Data);
            };
            process.ErrorDataReceived += (sender, args) =>
            {
                if (args.Data != null) log.WriteLine(args.Data);
            };
            process.Start();
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            process.WaitForExit();
            log.Dispose();
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                "启动失败：" + ex.Message,
                "知识图谱",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }
    }

    private static string FindNode()
    {
        string path = Environment.GetEnvironmentVariable("PATH");
        if (!string.IsNullOrWhiteSpace(path))
        {
            foreach (string raw in path.Split(';'))
            {
                string dir = raw.Trim().Trim('"');
                if (dir.Length == 0) continue;
                try
                {
                    string candidate = Path.Combine(dir, "node.exe");
                    if (File.Exists(candidate)) return candidate;
                }
                catch
                {
                    // 个别 PATH 项不是合法路径，跳过
                }
            }
        }

        string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        string fallback = Path.Combine(programFiles, "nodejs", "node.exe");
        return File.Exists(fallback) ? fallback : null;
    }
}
