// Protocol, brake and engine tests. They never touch the serial port.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Sockets;
using System.Threading;

public static class Tests
{
    static int failures;
    static void Check(bool ok, string q) { Console.WriteLine((ok ? "ok   " : "FAIL ") + q); if (!ok) failures++; }

    public static int Main(string[] a)
    {
        Check(BitConverter.ToString(Protocol.BrakeCommand(0)) == "02-40-30-30-34-30-03", "brake command 0 matches the one acknowledged by the bike");
        // Brake curve
        bool monotonic = true, invertible = true; double worst = 0, jump = 0;
        foreach (double rpm in new double[] { 30, 45, 60, 80, 100, 120 })
            for (int n = 1; n < 256; n++)
            {
                if (Brake.Watts(n, rpm) < Brake.Watts(n - 1, rpm) - 0.5) { monotonic = false; worst = Math.Min(worst, Brake.Watts(n, rpm) - Brake.Watts(n - 1, rpm)); }
            }
        for (int n = 0; n < 256; n++) jump = Math.Max(jump, Math.Abs(Brake.Watts(n, 49.99) - Brake.Watts(n, 50)));
        foreach (double rpm in new double[] { 60, 80, 100 }) for (double w = Brake.Watts(0, rpm) + 5; w < Brake.Watts(250, rpm); w += 7)
                if (Math.Abs(Brake.Watts(Brake.Level(w, rpm), rpm) - w) > 6) invertible = false;
        foreach (double rpm in new double[] { 40, 60, 80, 100 }) Console.WriteLine("     " + rpm + " rpm: " + string.Join(" ", new[] { 0, 32, 64, 96, 128, 160, 192, 224, 255 }.Select(n => n + "=" + Math.Round(Brake.Watts(n, rpm)) + "W")));
        Check(monotonic, "power grows with the setting (largest drop " + worst.ToString("0.0") + " W)");
        Check(jump < 12, "no noticeable jump at 50 rpm (" + jump.ToString("0.0") + " W)");
        Check(invertible, "watts -> setting -> watts within 6 W");

        // Requests to the cadastre: only what the service admits
        Check(Cadastre.Address("buildingpart", "742438,4046840,742613,4046970").EndsWith("&typenames=BU.BUILDINGPART&bbox=742438,4046840,742613,4046970&srsname=EPSG::25830"), "cadastre: address of a request");
        int refused = 0; foreach (string box in new[] { null, "", "1,2,3", "0,0,3000,3000", "5,5,1,1", "0,0,10,10&x=1", "0,0,1e3,10" }) try { Cadastre.Address("building", box); } catch (ArgumentException) { refused++; }
        try { Cadastre.Address("parcel", "0,0,10,10"); } catch (ArgumentException) { refused++; }
        Check(refused == 8, "cadastre: wrong areas and types are refused");

        // Replay of serial port recordings (synthetic ones by default)
        string captures = a[0]; double[] expected = { 57, 96 }; int k = 0;
        foreach (string f in new[] { "02-easy", "03-fast" })
        {
            var b = new Bike(true, null); var l = Replay(b, Path.Combine(captures, f + ".log"), null);
            double median = l.Skip(l.Count / 3).OrderBy(x => x).ElementAt(l.Count / 3); Check(Math.Abs(median - expected[k]) < 5, f + ": cadence " + median.ToString("0") + " rpm"); k++;
        }
        var bp = new Bike(true, null); Replay(bp, Path.Combine(captures, "04-stop.log"), null); Check(bp.Rpm < 5, "after stopping, cadence " + bp.Rpm.ToString("0"));
        bp = new Bike(true, null); Replay(bp, Path.Combine(captures, "09-heart-rate.log"), null); Check(bp.HeartRate >= 60 && bp.HeartRate <= 72, "filtered heart rate: " + bp.HeartRate);
        k = 1;
        foreach (string f in new[] { "05-chainring-up", "06-chainring-down", "07-sprocket-up", "08-sprocket-down" })
        {
            var v = new List<int>(); Replay(new Bike(true, null), Path.Combine(captures, f + ".log"), v);
            Check(v.Count >= 4 && v.All(x => x == k), f + ": " + v.Count + " presses"); k++;
        }

        string dir = Path.Combine(Path.GetTempPath(), "resucicleta-test-" + Guid.NewGuid().ToString("N"));
        try
        {
            // Power: ramp and constant at 85 rpm
            var b = new Bike(true, null); var m = new Engine(b, dir); m.Profile.ftp = 200; b.Rpm = 85;
            m.Start(new Workout { name = "t", type = "power", blocks = { new Block { seconds = 60, startPct = 50, endPct = 75 }, new Block { seconds = 60, startPct = 100, endPct = 100 } } });
            Run(m, b, 100); Check(Math.Abs(W(b) - 200) < 6, "power: goal 200, brake " + W(b).ToString("0") + " W");
            b.Rpm = 0; double s0 = Seg(m); Run(m, b, 5); Check(b.Level == 0 && Seg(m) == s0, "when pedalling stops the brake is released and the timer stops");
            b.Rpm = 30; Run(m, b, 5); Check(W(b) < 130, "eases off at 30 rpm (" + W(b).ToString("0") + " W)");
            b.Rpm = 85; Run(m, b, 60); var e = E(m); Check((bool)e["finished"], "finishes by itself"); Check(b.Level == 0, "brake at 0 when finished");
            Check(m.ReadSession((string)e["session"]) != null, "session saved"); m.Command("close", 0);
            Check(m.ReadSession("..\\profile") == null, "invalid session identifier rejected");
            // Skipping a block
            m.Start(new Workout { name = "t", type = "power", blocks = { new Block { seconds = 600, startPct = 50, endPct = 75 }, new Block { seconds = 60, startPct = 100, endPct = 100 } } });
            Run(m, b, 10); m.Command("skip", 0); Run(m, b, 6); e = E(m); Check((int)e["block"] == 1 && Math.Abs((double)e["target"] - 200) < 1, "skip moves on to the next block"); m.Command("close", 0);
            // Heart rate
            m.Profile.maxHeartRate = 180; double hr = 90;
            m.Start(new Workout { name = "t", type = "heartRate", blocks = { new Block { seconds = 1500, startPct = 70, endPct = 75 } } });
            for (int i = 0; i < 12000; i++) { hr += (70 + W(b) * 0.45 - hr) * 0.1 / 40; b.HeartRate = hr; b.Level = m.Step(0.1); }
            Check(hr > 122 && hr < 140, "heart rate: zone 126-135, settles at " + hr.ToString("0"));
            b.HeartRate = 185; Run(m, b, 5); Check(W(b) < 90, "maximum heart rate: eases off to " + W(b).ToString("0") + " W"); m.Command("close", 0);
            // Route
            m.Start(new Workout { name = "t", type = "route", startKm = 3.5, points = { new RoutePoint { km = 0, alt = 100 }, new RoutePoint { km = 1, alt = 100 }, new RoutePoint { km = 2, alt = 180 }, new RoutePoint { km = 2.5, alt = 150 } } });
            b.HeartRate = null; Run(m, b, 60); int flat = b.Level; e = E(m); double v1 = (double)e["speed"];
            while ((double)E(m)["km"] < 1.4) Run(m, b, 1);
            Check(b.Level > flat, "route: the brake goes from " + flat + " (flat) to " + b.Level + " (8 %)"); Check(v1 > 15 && v1 < 40, "speed on the flat " + v1.ToString("0.0") + " km/h");
            int before = b.Level; m.Command("button", 3); m.Command("button", 3); Run(m, b, 5); Check(b.Level > before || before == 255, "harder sprocket: setting " + before + " -> " + b.Level);
            for (int i = 0; i < 900 && !(bool)E(m)["finished"]; i++) Run(m, b, 1);
            e = E(m); Check((bool)e["finished"] && Math.Abs((double)e["km"] - 2.5) < 0.01, "the route ends at the finish line"); Check(Math.Abs((double)e["climb"] - 80) < 1, "climbed " + ((double)e["climb"]).ToString("0") + " m");
            Check(m.ReadSession((string)e["session"]).Contains("\"startKm\":3.5"), "the starting point is saved with the session");
            Check(((System.Collections.IEnumerable)m.History()).Cast<object>().Count() >= 1, "readable history");
            // Custom gearing: same pedalling, speed depends on the gear; the lists are sorted and cleaned
            m.Command("close", 0); m.SetProfile(new Profile { ftp = 200, chainrings = new[] { 52, 36, 3, 36 }, sprockets = new[] { 11, 30, 20, 99 }, wheel = 2000 });
            Check(string.Join(",", m.Profile.chainrings) == "36,52" && string.Join(",", m.Profile.sprockets) == "30,20,11", "gearing sorted and without impossible values");
            b.Rpm = 90; m.Start(new Workout { name = "t", type = "free" }); Run(m, b, 20); e = E(m);
            Check((int)e["chainring"] == 36 && (int)e["sprocket"] == 20 && Math.Abs((double)e["speed"] - 90 * 36.0 / 20 * 2 * 60 / 1000) < 0.2, "36x20 at 90 rpm: " + ((double)e["speed"]).ToString("0.0") + " km/h");
            for (int i = 0; i < 9; i++) { m.Command("button", 1); m.Command("button", 3); }
            e = E(m); Check((int)e["chainring"] == 52 && (int)e["sprocket"] == 11, "the controls reach the highest gear and stop there");
            m.SetProfile(new Profile { ftp = 200, chainrings = new[] { 40 }, sprockets = new[] { 42, 12 } }); e = E(m); Check((int)e["chainring"] == 40 && (int)e["sprocket"] == 12, "changing the gearing mid-workout works");
            Check(new Engine(b, dir).Profile.sprockets.Length == 2, "the gearing is saved");
            m.Profile.sprockets = null; m.Profile.Validate(); Check(m.Profile.sprockets.Length == 13, "without gearing the stock one is used"); m = new Engine(b, dir); m.Profile.ftp = 200;
            // TSS: one hour at FTP is 100; half an hour at 80 % is 32
            foreach (var c in new[] { new[] { 3600.0, 100, 100 }, new[] { 1800.0, 80, 32 } })
            {
                m.Command("close", 0); b.Rpm = 85; m.Start(new Workout { name = "t", type = "power", blocks = { new Block { seconds = c[0], startPct = c[1], endPct = c[1] } } });
                Run(m, b, c[0] + 5); e = E(m); Check(Math.Abs((double)e["tss"] - c[2]) < 3, "TSS " + c[0] / 60 + " min at " + c[1] + " % = " + e["tss"] + " (IF " + e["intFactor"] + ")");
            }
            string sid = (string)E(m)["session"]; m.Command("close", 0); m.DeleteSession(sid);
            Check(m.ReadSession(sid) == null && File.Exists(Path.Combine(dir, "trash", sid + ".json")), "deleting a session moves it to the trash");
            m.SetProfile(new Profile { language = "en" }); Check(new Engine(b, dir).Profile.language == "en", "the language is saved");
            var odd = new Profile { language = "<x>" }; odd.Validate(); Check(odd.language == "es" && new Profile().language == "es", "Spanish is the default language");
            TestLegacyImport(dir);
            TestZwift(Path.Combine(dir, "zwift"));
            var s1 = new Engine(new Bike(true, null), Path.Combine(dir, "switch")); Check(!s1.Profile.zwift, "Zwift: off by default");
            s1.SetZwift(true); Check(new Engine(new Bike(true, null), Path.Combine(dir, "switch")).Profile.zwift, "Zwift: the switch is saved");
            Check(new Workout { name = "x", type = "power", blocks = { new Block { seconds = 60, startPct = 900, endPct = 900 } } }.Error() != null, "rejects 900 % FTP");
        }
        finally { try { Directory.Delete(dir, true); } catch { } }
        Console.WriteLine(failures == 0 ? "ALL PASSED" : failures + " FAILURES"); return failures;
    }
    // Data saved by versions with Spanish names is converted once and the original is left alone.
    static void TestLegacyImport(string root)
    {
        string old = Path.Combine(root, "old"), dir = Path.Combine(root, "new"); Directory.CreateDirectory(Path.Combine(old, "sesiones"));
        File.WriteAllText(Path.Combine(old, "perfil.json"), "{\"ftp\":250,\"pulsoMax\":190,\"peso\":70.5,\"invertirPlato\":true,\"platos\":[36,52]}");
        File.WriteAllText(Path.Combine(old, "entrenos.json"), "[{\"id\":\"p1\",\"nombre\":\"pulso\",\"tipo\":\"pulso\",\"tramos\":[{\"seg\":60,\"desde\":60,\"hasta\":70,\"nombre\":\"a\"}],\"perfil\":[]},{\"id\":\"p2\",\"nombre\":\"r\",\"tipo\":\"etapa\",\"tramos\":[],\"perfil\":[{\"km\":0,\"alt\":1,\"la\":null,\"lo\":null},{\"km\":1.5,\"alt\":9}]}]");
        File.WriteAllText(Path.Combine(old, "sesiones", "20260101-101010.json"), "{\"id\":\"20260101-101010\",\"nombre\":\"s\",\"tipo\":\"vatios\",\"inicio\":\"2026-01-01T09:10:10Z\",\"seg\":55,\"wNorm\":97,\"pulsoMedio\":92,\"tss\":3,\"muestras\":[{\"t\":1,\"w\":11,\"r\":19,\"p\":83,\"v\":2.4,\"d\":0.4,\"a\":0}]}");
        LegacyData.Import(old, dir); var m = new Engine(new Bike(true, null), dir);
        Check(m.Profile.ftp == 250 && m.Profile.maxHeartRate == 190 && m.Profile.weight == 70.5 && m.Profile.invertChainring && m.Profile.chainrings[1] == 52, "legacy profile imported");
        Check(m.OwnWorkouts.Count == 2 && m.OwnWorkouts[0].type == "heartRate" && m.OwnWorkouts[0].name == "pulso" && m.OwnWorkouts[0].blocks[0].endPct == 70 && m.OwnWorkouts[1].type == "route" && m.OwnWorkouts[1].points[1].km == 1.5, "legacy workouts imported");
        var s = ((List<Session>)m.History()).Single(); Check(s.type == "power" && s.seconds == 55 && s.normPower == 97 && s.avgHeartRate == 92 && m.ReadSession(s.id).Contains("\"samples\":[{\"t\":1"), "legacy sessions imported");
        File.WriteAllText(Path.Combine(dir, "profile.json"), "{\"ftp\":300}"); LegacyData.Import(old, dir);
        Check(new Engine(new Bike(true, null), dir).Profile.ftp == 300 && File.Exists(Path.Combine(old, "perfil.json")), "existing data is never overwritten");
    }
    // Plays the part of Zwift against the real TCP link, without announcing it on the network.
    static void TestZwift(string dir)
    {
        const int port = 36899; var b = new Bike(true, null) { Rpm = 85, HeartRate = 140 }; var m = new Engine(b, dir); var link = new ZwiftLink(m, dir, "Test", port); link.Start(false);
        try
        {
            using (var tcp = new TcpClient("127.0.0.1", port))
            {
                var s = tcp.GetStream(); s.ReadTimeout = 3000; var buffer = new List<byte>(); byte seq = 0; var pushed = new List<DirectMessage>();
                Func<DirectMessage> next = () =>
                {
                    DirectMessage x; var d = new byte[512];
                    while ((x = DirectMessage.Take(buffer)) == null) { int n = s.Read(d, 0, d.Length); if (n == 0) throw new IOException("closed"); buffer.AddRange(d.Take(n)); }
                    return x;
                };
                Func<int, int, byte[], DirectMessage> ask = (id, uuid, data) =>
                {
                    var q = new DirectMessage { Id = (byte)id, Sequence = ++seq, Body = uuid == 0 ? new byte[0] : DirectMessage.Uuid(uuid).Concat(data).ToArray() }.Encode();
                    s.Write(q, 0, 3); s.Flush(); Thread.Sleep(20); s.Write(q, 3, q.Length - 3);   // split, as TCP may do
                    DirectMessage r; while ((r = next()).Id == DirectMessage.Notification) pushed.Add(r);
                    if (r.Sequence != seq) throw new IOException("wrong sequence"); return r;
                };
                Func<int, byte[]> wait = uuid =>
                {
                    for (; ; )
                    {
                        var x = pushed.FirstOrDefault(y => DirectMessage.ShortUuid(y.Body) == uuid); if (x != null) { pushed.Remove(x); return x.Body.Skip(16).ToArray(); }
                        x = next(); if (x.Id == DirectMessage.Notification) pushed.Add(x);
                    }
                };
                var none = new byte[0];
                Check(ask(1, 0, none).Body.Length == 32, "Zwift: two services");
                var l = ask(2, 0x1826, none); Check(l.Code == 0 && l.Body.Length == 16 + 6 * 17, "Zwift: trainer characteristics");
                Check(ask(2, 0x180A, none).Code == 3 && ask(3, 0x2A00, none).Code == 4 && ask(3, 0x2AD2, none).Code == 5 && ask(9, 0, none).Code == 1, "Zwift: unknown requests rejected");
                Check(ask(3, 0x2ACC, none).Body.Length == 24, "Zwift: features");
                ask(4, 0x2AD9, new byte[] { 0 }); Check(BitConverter.ToString(wait(0x2AD9)) == "80-00-01", "Zwift: control granted without a subscription");
                Check(!(bool)E(m)["active"], "Zwift: pairing alone does not start a ride");
                ask(4, 0x2AD9, new byte[] { 0x11, 0, 0, 0xF4, 0x01, 40, 51 }); wait(0x2AD9); var e = E(m);
                Check((bool)e["active"] && (double)e["gradient"] == 5, "Zwift: slope of 5 % starts a free ride"); Run(m, b, 20); int climb = b.Level;
                ask(4, 0x2AD9, new byte[] { 0x11, 0, 0, 0x0C, 0xFE, 40, 51 }); wait(0x2AD9); Check((double)E(m)["gradient"] == -5, "Zwift: negative slope"); Run(m, b, 20); Check(b.Level < climb, "Zwift: the brake eases off downhill (" + climb + " -> " + b.Level + ")");
                ask(4, 0x2AD9, new byte[] { 5, 180, 0 }); wait(0x2AD9); Run(m, b, 20); Check(Math.Abs(W(b) - 180) < 6, "Zwift: ERG 180 W, brake " + W(b).ToString("0") + " W");
                ask(4, 0x2AD9, new byte[] { 0x11, 0 }); Check(wait(0x2AD9)[2] == 3, "Zwift: incomplete order rejected"); ask(4, 0x2AD9, new byte[] { 4, 10 }); Check(wait(0x2AD9)[2] == 2, "Zwift: unsupported order rejected");
                ask(5, 0x2AD2, new byte[] { 1 }); ask(5, 0x2A63, new byte[] { 1 });
                var d1 = wait(0x2AD2); Check(d1.Length == 9 && BitConverter.ToUInt16(d1, 4) == 170 && Math.Abs(BitConverter.ToInt16(d1, 6) - 180) < 6 && d1[8] == 140, "Zwift: receives " + BitConverter.ToInt16(d1, 6) + " W, " + d1[4] / 2 + " rpm and " + d1[8] + " bpm");
                byte[] p0 = wait(0x2A63), p1 = p0; for (int i = 0; i < 12; i++) p1 = wait(0x2A63);
                double rpm = (ushort)(BitConverter.ToUInt16(p1, 4) - BitConverter.ToUInt16(p0, 4)) * 60 * 1024.0 / (ushort)(BitConverter.ToUInt16(p1, 6) - BitConverter.ToUInt16(p0, 6));
                Check(Math.Abs(rpm - 85) < 3, "Zwift: cadence from crank turns " + rpm.ToString("0.0"));
            }
            for (int i = 0; i < 50 && (double)E(m)["gradient"] != 0 | (double)E(m)["target"] != 0; i++) { Thread.Sleep(50); Run(m, b, 1); }
            Check((double)E(m)["target"] == 0 && (bool)E(m)["active"], "Zwift: closing it releases the target and keeps the ride");
            m.Command("close", 0);
        }
        finally { link.Stop(); }
    }
    static double W(Bike b) { return Brake.Watts(b.Level, b.Rpm); }
    static Dictionary<string, object> E(Engine m) { return (Dictionary<string, object>)m.Status(); }
    static double Seg(Engine m) { return (double)E(m)["seconds"]; }
    static void Run(Engine m, Bike b, double s) { for (int i = 0; i < s * 10; i++) b.Level = m.Step(0.1); }
    static List<double> Replay(Bike b, string f, List<int> buttons)
    {
        var r = new List<double>(); if (buttons != null) b.OnButton = buttons.Add; double t = 0;
        var p = new Protocol { OnReceive = x => { b.Receive(x, t); r.Add(b.Rpm); } };
        foreach (string l in File.ReadAllLines(f)) { var q = l.Split('\t'); t = double.Parse(q[0]) / 1000; var d = q[1].Split('-').Select(x => Convert.ToByte(x, 16)).ToArray(); p.Feed(d, d.Length); }
        b.UpdateHeartRate(t); return r;
    }
}
