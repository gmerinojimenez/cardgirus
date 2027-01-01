// Resucicleta-Setup.exe: installs with a double click. It only runs app\install.ps1, which is embedded in it and always
// downloads the latest release, so it does not have to be built again for each version of the application.
// --unattended installs without windows; the arguments after it are passed on to install.ps1.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public class Setup : Form
{
    const string PrivacyUrl = "https://github.com/gmerinojimenez/resucicleta/blob/main/PRIVACY.md";
    static readonly bool spanish = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "es";
    static string T(string es, string en) { return spanish ? es : en; }

    [STAThread]
    public static int Main(string[] args)
    {
        if (args.Length > 0 && args[0] == "--unattended")
        {
            string error = Install(args.Skip(1).ToArray());
            if (error != null) Console.Error.WriteLine(error);
            return error == null ? 0 : 1;
        }
        Application.EnableVisualStyles();
        using (var f = new Setup()) { Application.Run(f); return f.installed ? 0 : 1; }
    }

    readonly Label text; readonly LinkLabel privacy; readonly ProgressBar progress; readonly Button install, cancel;
    bool working, installed;

    Setup()
    {
        Text = T("Instalar Resucicleta", "Install Resucicleta"); Font = SystemFonts.MessageBoxFont;
        AutoScaleDimensions = new SizeF(96, 96); AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(460, 220); StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false;
        text = new Label { Left = 20, Top = 20, Width = 420, Height = 100, Text = T(
            "Se instalará Resucicleta para tu usuario, con accesos directos en el escritorio y en el menú Inicio.\n\n" +
            "Cada vez que se abra, buscará versiones nuevas en GitHub y las descargará. Tus entrenamientos no salen de este ordenador.",
            "Resucicleta will be installed for your user, with shortcuts on the desktop and in the Start menu.\n\n" +
            "Each time it opens, it will look for new versions on GitHub and download them. Your workouts never leave this computer.") };
        privacy = new LinkLabel { Left = 20, Top = 128, Width = 420, Height = 22, Text = T("Privacidad", "Privacy") };
        privacy.LinkClicked += (s, e) => { try { Process.Start(PrivacyUrl); } catch (Exception) { } };
        progress = new ProgressBar { Left = 20, Top = 128, Width = 420, Height = 18, Style = ProgressBarStyle.Marquee, Visible = false };
        install = new Button { Left = 234, Top = 174, Width = 100, Height = 28, Text = T("Instalar", "Install") };
        cancel = new Button { Left = 340, Top = 174, Width = 100, Height = 28, Text = T("Cancelar", "Cancel") };
        install.Click += (s, e) => Begin();
        cancel.Click += (s, e) => Close();
        AcceptButton = install; CancelButton = cancel;
        Controls.AddRange(new Control[] { text, privacy, progress, install, cancel });
        FormClosing += (s, e) => { if (working) e.Cancel = true; };   // the script must not be left halfway
    }

    void Begin()
    {
        working = true; install.Enabled = cancel.Enabled = false; privacy.Visible = false; progress.Visible = true;
        text.Text = T("Instalando… Resucicleta se abrirá al terminar.", "Installing… Resucicleta will open when it finishes.");
        new Thread(() =>
        {
            string error = Install(new string[0]);
            BeginInvoke((Action)(() =>
            {
                working = false; installed = error == null;
                if (!installed) MessageBox.Show(this, T("No se ha podido instalar. Comprueba la conexión a internet e inténtalo de nuevo.", "Could not install. Check the internet connection and try again.") + "\n\n" + error, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }));
        }) { IsBackground = true }.Start();
    }

    // Returns null if all went well, or the error.
    static string Install(string[] args)
    {
        string tmp = Path.Combine(Path.GetTempPath(), "resucicleta-" + Guid.NewGuid().ToString("N"));
        try
        {
            // One folder deeper: install.ps1 looks for data to copy in the folder above its own.
            string script = Path.Combine(tmp, "setup", "install.ps1"); Directory.CreateDirectory(Path.GetDirectoryName(script));
            using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("install.ps1"))
            using (var target = File.Create(script)) source.CopyTo(target);

            var info = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe"),
                "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File \"" + script + "\"" + string.Concat(args.Select(a => a.StartsWith("-") ? " " + a : " \"" + a + "\"")))
                { UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true };
            var errors = new StringBuilder();
            using (var p = new Process { StartInfo = info })
            {
                p.ErrorDataReceived += (s, e) => { if (e.Data != null) errors.AppendLine(e.Data); };
                p.Start(); p.BeginErrorReadLine(); p.WaitForExit();
                if (p.ExitCode == 0) return null;
                return errors.Length > 0 ? errors.ToString().Trim() : "PowerShell: " + p.ExitCode;
            }
        }
        catch (Exception e) { return e.Message; }
        finally { try { Directory.Delete(tmp, true); } catch (Exception) { } }
    }
}
