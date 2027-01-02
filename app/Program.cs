// Startup: tray icon and local web server for the user interface.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

public class Program
{
    static Engine engine; static Bike bike; static ZwiftLink zwift; static int webPort = 8733; static bool simulated; static string appFolder;
    static string dataFolder, zwiftName = "Cardgirus", zwiftError; static readonly object zwiftGate = new object();
    static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 64000000 };

    [STAThread]
    public static int Main(string[] args)
    {
        string com = null, dataDir = null, readyFile = null, folder = "."; bool openBrowser = true, useZwift = false; double speedup = 1;
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--sim") simulated = true;
            else if (args[i] == "--no-browser") openBrowser = false;
            else if (args[i] == "--zwift") useZwift = true;
            else if (i + 1 < args.Length && args[i] == "--zwift-name") zwiftName = args[++i];
            else if (i + 1 < args.Length && args[i] == "--com") com = args[++i];
            else if (i + 1 < args.Length && args[i] == "--web") webPort = int.Parse(args[++i]);
            else if (i + 1 < args.Length && args[i] == "--data") dataDir = args[++i];
            else if (i + 1 < args.Length && args[i] == "--ready-file") readyFile = args[++i];
            else if (i + 1 < args.Length && args[i] == "--app") folder = args[++i];
            else if (i + 1 < args.Length && args[i] == "--speedup") speedup = double.Parse(args[++i]);
        }
        // The mutex, X-Cardgirus and CARDGIRUS_FALLBACK keep the first name of the application: versions installed back then use them.
        bool first;
        using (var mutex = new Mutex(true, "CardgirusApp" + webPort, out first))
        {
            version = Version(folder); instance = version + (useZwift ? "-zwift-" + zwiftName : "") + (simulated ? "-sim" : "");   // other options: take the place of the running instance
            if (!first && !TakeOver(mutex)) { if (openBrowser) OpenBrowser(); return 0; }
            try
            {
                if (dataDir == null) {
                    dataDir = Path.Combine(folder, "..", "data");
                    LegacyData.Import(Path.Combine(folder, "..", "datos"), dataDir);
                }
                appFolder = folder; dataFolder = dataDir;
                bike = new Bike(simulated, com); bike.Speedup = simulated ? speedup : 1; engine = new Engine(bike, dataDir);
                var web = new HttpListener(); web.Prefixes.Add("http://localhost:" + webPort + "/"); web.Start();
                new Thread(() => Serve(web)) { IsBackground = true }.Start();
                if (readyFile != null) File.WriteAllText(readyFile, "");   // tells the launcher that this version works
            }
            catch (Exception e)
            {
                if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CARDGIRUS_FALLBACK"))) return 1;   // the launcher will try the previous version
                MessageBox.Show("No se ha podido iniciar / Could not start:\n" + e.Message, "Resucicleta", MessageBoxButtons.OK, MessageBoxIcon.Error); return 1;
            }
            bike.Start();
            // If it cannot start, the rest of the application works and the settings show the reason.
            if (useZwift || engine.Profile.zwift) try { TurnZwift(true); } catch (Exception) { }
            if (openBrowser) OpenBrowser();

            var menu = new ContextMenuStrip();
            var itemOpen = menu.Items.Add("Abrir", null, (s, e) => OpenBrowser());
            var itemExit = menu.Items.Add("Salir", null, (s, e) => Application.Exit());
            menu.Opening += (s, e) =>
            {
                bool en = engine.Profile.language == "en";
                itemOpen.Text = en ? "Open" : "Abrir"; itemExit.Text = en ? "Exit" : "Salir";
            };
            using (var icon = new NotifyIcon { Icon = SystemIcons.Application, Text = File.Exists(Path.Combine(folder, "VERSION")) ? "Resucicleta " + version : "Resucicleta", ContextMenuStrip = menu, Visible = true })
            {
                icon.DoubleClick += (s, e) => OpenBrowser();
                // Application.Exit does nothing before Run: if the order to quit arrived while starting, obey it now.
                Application.Idle += (s, e) => { if (quit) Application.Exit(); };
                Application.Run();
                icon.Visible = false;
            }
            TurnZwift(false);
            engine.Close(); bike.Stop();   // saves the session and releases the brake
        }
        return 0;
    }

    static void TurnZwift(bool on)
    {
        lock (zwiftGate)
        {
            zwiftError = null;
            if (on == (zwift != null)) return;
            if (!on) { zwift.Stop(); zwift = null; return; }
            ZwiftLink link = null;
            try { link = new ZwiftLink(engine, dataFolder, zwiftName, ZwiftLink.DefaultPort); link.Start(true); zwift = link; }
            catch (Exception e) { zwiftError = e.Message; if (link != null) link.Stop(); throw; }
        }
    }
    static object ZwiftState()
    {
        var z = zwift; return new { on = z != null, name = z == null ? zwiftName : z.Name, apps = z == null ? 0 : z.Apps, error = zwiftError };
    }

    static volatile bool quit;
    static string version = "", instance = "";   // instance: version and options
    static string Version(string folder)
    {
        string release = Path.Combine(folder, "VERSION");   // only in packaged releases
        if (File.Exists(release)) return File.ReadAllText(release).Trim();
        long v = 0; foreach (string f in Directory.GetFiles(folder, "*.cs")) v = Math.Max(v, File.GetLastWriteTimeUtc(f).Ticks);
        return v.ToString();
    }

    // Another instance is already running in the background. If it is an older version and nobody is training, close it and take its place.
    static bool TakeOver(Mutex mutex)
    {
        string url = "http://localhost:" + webPort;
        try
        {
            using (var w = new WebClient { Proxy = null, Encoding = Encoding.UTF8 })
            {
                try { if (w.DownloadString(url + "/api/instance") == instance) return false; }
                catch (WebException e) { var r = e.Response as HttpWebResponse; if (r == null || r.StatusCode != HttpStatusCode.NotFound) return false; }
                var state = json.Deserialize<Dictionary<string, object>>(w.DownloadString(url + "/api/status")); object t;
                if ((bool)state["active"] && !(state.TryGetValue("finished", out t) && (bool)t)) return false;
                w.Headers["X-Cardgirus"] = "1"; w.UploadString(url + "/api/quit", "{}");
            }
        }
        catch (Exception) { return false; }
        try { return mutex.WaitOne(15000); } catch (AbandonedMutexException) { return true; }
    }

    static void OpenBrowser()
    {
        string url = "http://localhost:" + webPort + "/";
        try { Process.Start(new ProcessStartInfo("msedge.exe", "--app=" + url) { UseShellExecute = true }); }
        catch { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
    }

    static void Serve(HttpListener web)
    {
        while (web.IsListening)
        {
            HttpListenerContext c;
            try { c = web.GetContext(); } catch { return; }
            ThreadPool.QueueUserWorkItem(_ =>
            {
                try { Handle(c); }
                catch (ArgumentException e) { try { Reply(c, 400, "application/json", json.Serialize(new { error = e.Message })); } catch { } }
                catch (Exception e) { try { Reply(c, 500, "application/json", json.Serialize(new { error = e.Message })); } catch { } }
            });
        }
    }

    static void Reply(HttpListenerContext c, int code, string type, string texto)
    {
        byte[] b = Encoding.UTF8.GetBytes(texto);
        c.Response.StatusCode = code; c.Response.ContentType = type + "; charset=utf-8";
        c.Response.Headers["Cache-Control"] = "no-store"; c.Response.Headers["X-Content-Type-Options"] = "nosniff";
        c.Response.ContentLength64 = b.Length; c.Response.OutputStream.Write(b, 0, b.Length); c.Response.Close();
    }

    static void SendFile(HttpListenerContext c, string f, string type) { Reply(c, 200, type, File.ReadAllText(Path.Combine(appFolder, f), Encoding.UTF8)); }

    static void Handle(HttpListenerContext c)
    {
        var r = c.Request; string path = r.Url.AbsolutePath; object o;
        // Another website open in the browser must not be able to control the bike.
        if (r.UserHostName != "localhost:" + webPort || (r.HttpMethod != "GET" && r.Headers["X-Cardgirus"] != "1")) { Reply(c, 403, "text/plain", "Not allowed"); return; }
        if (r.HttpMethod == "GET")
        {
            switch (path)
            {
                case "/": Reply(c, 200, "text/html", File.ReadAllText(Path.Combine(appFolder, "index.html"), Encoding.UTF8).Replace("<html lang=\"es\">", "<html lang=\"" + engine.Profile.language + "\">")); return;
                case "/styles.css": SendFile(c, "styles.css", "text/css"); return;
                case "/app.js": case "/i18n.js": case "/charts.js": case "/climbs.js": case "/scene.js": case "/editor.js": case "/viewer3d.js": case "/world3d.js": case "/props3d.js": case "/buildings3d.js": case "/three.module.js": case "/three.core.js": SendFile(c, path.Substring(1), "text/javascript"); return;
                case "/routes.json": case "/tracks.json": SendFile(c, path.Substring(1), "application/json"); return;
                case "/buildings":   // not in the cadastre, or the service does not answer: the interface uses the map instead
                    byte[] gml;
                    try { gml = Cadastre.Get(r.QueryString["type"], r.QueryString["box"], Path.Combine(dataFolder, "cache", "cadastre")); }
                    catch (WebException e) { Reply(c, 502, "text/plain", e.Message); return; }
                    catch (IOException e) { Reply(c, 502, "text/plain", e.Message); return; }
                    c.Response.ContentType = "text/xml"; c.Response.Headers["Content-Encoding"] = "gzip"; c.Response.Headers["X-Content-Type-Options"] = "nosniff";
                    c.Response.ContentLength64 = gml.Length; c.Response.OutputStream.Write(gml, 0, gml.Length); c.Response.Close(); return;
                case "/zwift":
                    c.Response.Headers["Refresh"] = "1"; var link = zwift;
                    Reply(c, 200, "text/plain", link != null ? link.Report() : "The Zwift link is off. Turn it on in My data / Mis datos." + (zwiftError == null ? "" : "\r\n" + zwiftError)); return;
                case "/api/zwift": o = ZwiftState(); break;
                case "/api/version": Reply(c, 200, "text/plain", version); return;
                case "/api/instance": Reply(c, 200, "text/plain", instance); return;
                case "/api/status": o = engine.Status(); break;
                case "/api/samples": int since; int.TryParse(r.QueryString["since"], out since); o = engine.Samples(since); break;
                case "/api/profile": o = engine.Profile; break;
                case "/api/workouts": o = engine.OwnWorkouts; break;
                case "/api/history": o = engine.History(); break;
                case "/api/session":
                    string session = engine.ReadSession(r.QueryString["id"]);
                    if (session == null) Reply(c, 404, "text/plain", "Not found"); else Reply(c, 200, "application/json", session);
                    return;
                default: Reply(c, 404, "text/plain", "Not found"); return;
            }
        }
        else
        {
            string body; using (var s = new StreamReader(r.InputStream, Encoding.UTF8)) body = s.ReadToEnd();
            switch (path)
            {
                case "/api/start": engine.Start(json.Deserialize<Workout>(body)); break;
                case "/api/command": var d = json.Deserialize<Dictionary<string, object>>(body); engine.Command((string)d["action"], d.ContainsKey("value") ? Convert.ToDouble(d["value"]) : 0); break;
                case "/api/profile": var p = json.Deserialize<Profile>(body); p.zwift = engine.Profile.zwift; engine.SetProfile(p); break;
                case "/api/zwift":
                    bool on = (bool)json.Deserialize<Dictionary<string, object>>(body)["on"];
                    TurnZwift(on); engine.SetZwift(on); Reply(c, 200, "application/json", json.Serialize(ZwiftState())); return;
                case "/api/workout": Reply(c, 200, "application/json", json.Serialize(engine.SaveWorkout(json.Deserialize<Workout>(body)))); return;
                case "/api/delete": engine.DeleteWorkout((string)json.Deserialize<Dictionary<string, object>>(body)["id"]); break;
                case "/api/deletesession": engine.DeleteSession((string)json.Deserialize<Dictionary<string, object>>(body)["id"]); break;
                case "/api/quit": quit = true; Reply(c, 200, "application/json", "{}"); Application.Exit(); return;
                case "/api/sim": if (simulated) { var q = json.Deserialize<Dictionary<string, object>>(body); if (q.ContainsKey("rpm")) SimulatedPort.Cadence = Convert.ToDouble(q["rpm"]); } break;
                default: Reply(c, 404, "text/plain", "Not found"); return;
            }
            o = engine.Status();
        }
        Reply(c, 200, "application/json", json.Serialize(o));
    }
}
