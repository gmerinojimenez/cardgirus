// Training engine: free ride, power, heart rate and routes. Independent of the user interface.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;

public class Profile
{
    public double ftp = 180, maxHeartRate = 180, weight = 75, bikeWeight = 8, wheel = 2100;   // circumference in mm
    public string language = "es";                                                   // es | en
    public bool invertChainring = false, invertSprocket = false;
    public bool zwift = false;                                                          // offer the bike to Zwift; changed with SetZwift
    public int[] chainrings = { 34, 50 };                                               // smallest to largest
    public int[] sprockets = { 36, 32, 28, 25, 23, 21, 19, 17, 15, 14, 13, 12, 11 };   // largest to smallest: 36 and 32 for ramps like those on the Angliru
    public void Validate()
    {
        ftp = Clamp(ftp, 50, 600); maxHeartRate = Clamp(maxHeartRate, 100, 230); weight = Clamp(weight, 30, 200); bikeWeight = Clamp(bikeWeight, 4, 30); wheel = Clamp(wheel, 1000, 2500);
        chainrings = (chainrings ?? new int[0]).Where(x => x >= 20 && x <= 65).Distinct().OrderBy(x => x).Take(4).ToArray();
        sprockets = (sprockets ?? new int[0]).Where(x => x >= 9 && x <= 55).Distinct().OrderByDescending(x => x).Take(16).ToArray();
        if (language != "en") language = "es";
        if (chainrings.Length == 0) chainrings = new Profile().chainrings;
        if (sprockets.Length == 0) sprockets = new Profile().sprockets;
    }
    static double Clamp(double v, double a, double b) { return double.IsNaN(v) ? a : Math.Max(a, Math.Min(b, v)); }
}
public class Block { public double seconds; public double startPct; public double endPct; public string name = ""; }
public class RoutePoint { public double km; public double alt; public double? la; public double? lo; }   // la/lo: optional, for the map
public class Workout
{
    public string id = "", name = "", type = "free", desc = "", place = "";   // free | power | heartRate | route
    public double startKm;                                            // routes: km of the full route where this ride starts
    public List<Block> blocks = new List<Block>();                    // power: % FTP; heartRate: % of maximum
    public List<RoutePoint> points = new List<RoutePoint>();

    // Returns an error code ("code" or "code|detail") that the interface translates, or null.
    public string Error()
    {
        if (string.IsNullOrWhiteSpace(name)) return "missingName";
        if (type == "power" || type == "heartRate")
        {
            if (blocks == null || blocks.Count == 0 || blocks.Count > 500) return "missingBlocks";
            double max = type == "power" ? 250 : 100;
            if (blocks.Any(t => !(t.seconds >= 5 && t.seconds <= 36000 && t.startPct >= 20 && t.startPct <= max && t.endPct >= 20 && t.endPct <= max)))
                return "blockOutOfRange|" + max;
            if (type == "heartRate" && blocks.Any(t => t.endPct < t.startPct)) return "heartRateLimits";
        }
        else if (type == "route")
        {
            if (points == null || points.Count < 2 || points.Count > 20000) return "routePoints";
            for (int i = 0; i < points.Count; i++)
                if (!(points[i].km >= 0 && points[i].km < 1000 && points[i].alt > -500 && points[i].alt < 9000) || (i > 0 && !(points[i].km > points[i - 1].km)))
                    return "kmIncreasing";
        }
        else if (type != "free") return "unknownType";
        return null;
    }
}
public class Sample { public int t; public int w; public int r; public int? p; public double v; public double d; public double a; }
public class Session
{
    public string id, name, type, startedAt;
    public double startKm;   // lets rides from different starting points be compared
    public double seconds, km, climb, kj, avgPower, normPower, maxPower, avgRpm, avgHeartRate, maxHeartRate, tss, intFactor, ftp;
    public List<Sample> samples = new List<Sample>();
}

// What the bike is doing right now, for other applications. Speed in km/h.
public class Reading { public int Power, Level; public double Rpm, Speed; public double? HeartRate; public bool Connected; }

public class Engine
{
    readonly object gate = new object();
    readonly Bike bike; readonly string dir;
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 64000000 };
    public Profile Profile = new Profile();
    public List<Workout> OwnWorkouts = new List<Workout>();

    Workout act; Session session; bool paused, finished; string notice = "";
    double seconds, dist, speed, asc, intensity = 1, freeGradient, target, tHr, noHrTime, power, smoothPower, levelF; int chainring, sprocket;
    double sumPower, sumRpm, nR, sumHr, nP; int lastSample; readonly List<double> w30 = new List<double>(); double sumN4; int nN4;
    double acW, acR, acT; double? externalPower;   // watts ordered by another application during a free ride

    public Engine(Bike b, string folder)
    {
        bike = b; dir = folder;
        Directory.CreateDirectory(Path.Combine(dir, "sessions"));
        Profile = Load<Profile>("profile.json") ?? new Profile(); Profile.Validate();
        OwnWorkouts = (Load<List<Workout>>("workouts.json") ?? new List<Workout>()).Where(e => e != null && e.Error() == null).ToList();
        b.OnLevelRequest = Step; b.OnButton = PressButton;
    }

    T Load<T>(string f) where T : class
    {
        string p = Path.Combine(dir, f);
        if (!File.Exists(p)) return null;
        try { return json.Deserialize<T>(File.ReadAllText(p, Encoding.UTF8)); }
        catch { File.Copy(p, p + ".damaged-" + DateTime.Now.ToString("yyyyMMddHHmmss"), true); return null; }
    }
    void Save(string f, object o)
    {
        string p = Path.Combine(dir, f), tmp = p + ".tmp";
        File.WriteAllText(tmp, json.Serialize(o), new UTF8Encoding(false));
        if (File.Exists(p)) File.Replace(tmp, p, null); else File.Move(tmp, p);
    }

    public static double ElevationAt(List<RoutePoint> p, double km)
    {
        if (km <= p[0].km) return p[0].alt;
        int i = SegmentAt(p, km);
        if (km >= p[p.Count - 1].km) return p[p.Count - 1].alt;
        return p[i].alt + (p[i + 1].alt - p[i].alt) * (km - p[i].km) / (p[i + 1].km - p[i].km);
    }
    static int SegmentAt(List<RoutePoint> p, double km) { int i = 0; while (i < p.Count - 2 && km >= p[i + 1].km) i++; return i; }
    public static double GradientAt(List<RoutePoint> p, double km)
    {
        // Mean over the surrounding 60 m so that the brake does not jump at the vertices.
        double a = Math.Max(p[0].km, km - 0.03), b = Math.Min(p[p.Count - 1].km, km + 0.03);
        if (b <= a) return 0;
        return Math.Max(-20, Math.Min(25, (ElevationAt(p, b) - ElevationAt(p, a)) / ((b - a) * 10)));
    }

    // Power needed to hold v (m/s) on that slope (%): rolling, gravity and air.
    double Resistance(double v, double grade)
    {
        double m = Profile.weight + Profile.bikeWeight, ang = Math.Atan(grade / 100);
        return (m * 9.81 * (Math.Sin(ang) + 0.005 * Math.Cos(ang)) + 0.5 * 1.2 * 0.32 * v * v) / 0.97;
    }

    void PressButton(int n)
    {
        lock (gate)
        {
            if (act != null && (act.type == "power" || act.type == "heartRate"))
            {
                intensity = Math.Max(0.5, Math.Min(1.5, intensity + (n == 1 ? 0.05 : n == 2 ? -0.05 : n == 3 ? 0.01 : -0.01)));
                return;
            }
            if (n <= 2) { bool up = (n == 1) != Profile.invertChainring; chainring = Math.Max(0, Math.Min(Profile.chainrings.Length - 1, chainring + (up ? 1 : -1))); }
            else { bool up = (n == 3) != Profile.invertSprocket; sprocket = Math.Max(0, Math.Min(Profile.sprockets.Length - 1, sprocket + (up ? 1 : -1))); }
        }
    }

    static int Nearest(int[] l, int v) { int m = 0; for (int i = 1; i < l.Length; i++) if (Math.Abs(l[i] - v) < Math.Abs(l[m] - v)) m = i; return m; }

    double CurrentGradient() { return act != null && act.type == "route" ? GradientAt(act.points, dist / 1000) : freeGradient; }
    int CurrentBlock(out double begin)
    {
        begin = 0;
        for (int i = 0; i < act.blocks.Count; i++) { if (seconds < begin + act.blocks[i].seconds) return i; begin += act.blocks[i].seconds; }
        return act.blocks.Count;
    }

    // Called about 10 times per second from the bike thread. Returns the brake setting.
    public int Step(double dt)
    {
        lock (gate)
        {
            double rpm = bike.Rpm; power = Brake.Watts(bike.Level, rpm);
            smoothPower += (power - smoothPower) * Math.Min(1, dt / 1.5);
            if (act == null || paused || finished) { speed = 0; levelF = 0; return 0; }

            bool rolling = act.type == "free" || act.type == "route"; double wanted;
            if (rolling)
            {
                double grade = CurrentGradient(), m = Profile.weight + Profile.bikeWeight;
                double gearSpeed = rpm * Profile.chainrings[chainring] / Profile.sprockets[sprocket] * Profile.wheel / 60000;
                double demand = Resistance(gearSpeed, grade) * gearSpeed, limit = Brake.Watts(255, rpm);
                if (demand > limit && demand > 0) gearSpeed *= limit / demand;   // the brake cannot give more: move forward less
                if (rpm > 0 && gearSpeed >= speed) speed += (gearSpeed - speed) * Math.Min(1, dt / 1.2);
                else speed = Math.Max(rpm > 0 ? gearSpeed : 0, speed - Resistance(speed, grade) / m * dt);
                speed = Math.Min(speed, 25);
                wanted = rpm > 0 ? Brake.Level(demand, rpm) : 0;
                target = 0;
                if (act.type == "free" && externalPower != null)
                {
                    target = externalPower.Value;
                    wanted = Brake.Level(rpm < 50 ? target * rpm / 50 : target, rpm);
                }
            }
            else
            {
                double begin; int i = CurrentBlock(out begin);
                if (i >= act.blocks.Count) { Finish(); return 0; }
                var tr = act.blocks[i];
                if (act.type == "power")
                {
                    target = Profile.ftp / 100 * (tr.startPct + (tr.endPct - tr.startPct) * (seconds - begin) / tr.seconds) * intensity;
                }
                else ControlHeartRate(tr, dt, rpm);
                // Ease off below 50 rpm: otherwise a lower cadence means more resistance until the rider stalls.
                double obj = rpm < 50 ? target * rpm / 50 : target;
                wanted = Brake.Level(obj, rpm);
                // Indicative speed: what that power would give on level ground.
                double v = 0; for (double x = 0; x < 25; x += 0.1) { if (Resistance(x, 0) * x > smoothPower) break; v = x; }
                speed += (v - speed) * Math.Min(1, dt / 2);
            }
            double max = 80 * dt; levelF += Math.Max(-2 * max, Math.Min(max, wanted - levelF));

            if (rpm > 0 || (rolling && speed > 0.8)) Advance(dt, rpm);
            return (int)Math.Round(Math.Max(0, Math.Min(255, levelF)));
        }
    }

    void ControlHeartRate(Block tr, double dt, double rpm)
    {
        double max = Profile.maxHeartRate, low = max * tr.startPct / 100, high = max * tr.endPct / 100;
        if (target <= 0) target = Profile.ftp * 0.5;
        if (bike.HeartRate == null)
        {
            noHrTime += dt;
            if (noHrTime > 15) { notice = "noHeartRate"; target = Math.Min(target, Profile.ftp * 0.5); }
            return;
        }
        noHrTime = 0; notice = ""; double hr = bike.HeartRate.Value;
        if (hr >= max) { notice = "heartRateMax"; target = Profile.ftp * 0.35; tHr = 0; return; }
        tHr += dt; if (tHr < 8 || rpm < 40) return;
        tHr = 0;
        if (hr < low) target += Math.Min(10, 1 + (low - hr) * 0.6);
        else if (hr > high) target -= Math.Min(20, 2 + (hr - high) * 1.5);
        target = Math.Max(Profile.ftp * 0.3, Math.Min(Profile.ftp * 1.05 * intensity, target));
    }

    void Advance(double dt, double rpm)
    {
        double before = dist; seconds += dt; dist += speed * dt;
        if (act.type == "route")
        {
            double finish = act.points[act.points.Count - 1].km * 1000; dist = Math.Min(dist, finish);
            asc += Math.Max(0, ElevationAt(act.points, dist / 1000) - ElevationAt(act.points, before / 1000));
        }
        else if (act.type == "free") asc += Math.Max(0, freeGradient / 100 * (dist - before));
        acW += power * dt; acR += rpm * dt; acT += dt;
        while (seconds >= lastSample + 1 && acT > 0)
        {
            lastSample++; double w = acW / acT, r = acR / acT;
            sumPower += w; if (r > 0) { sumRpm += r; nR++; }
            if (bike.HeartRate != null) { sumHr += bike.HeartRate.Value; nP++; session.maxHeartRate = Math.Max(session.maxHeartRate, bike.HeartRate.Value); }
            session.maxPower = Math.Max(session.maxPower, w);
            w30.Add(w); if (w30.Count > 30) w30.RemoveAt(0);
            if (w30.Count == 30) { sumN4 += Math.Pow(w30.Average(), 4); nN4++; }
            session.samples.Add(new Sample
            {
                t = lastSample, w = (int)Math.Round(w), r = (int)Math.Round(r), p = bike.HeartRate == null ? (int?)null : (int)Math.Round(bike.HeartRate.Value),
                v = Math.Round(speed * 3.6, 1), d = Math.Round(dist, 1), a = Math.Round(CurrentElevation(), 1)
            });
            if (seconds < lastSample + 1) { acW = acR = acT = 0; }
            if (lastSample % 60 == 0) SaveSession();
        }
        if (act.type == "route" && dist >= act.points[act.points.Count - 1].km * 1000) Finish();
    }

    double CurrentElevation() { return act.type == "route" ? ElevationAt(act.points, dist / 1000) : asc; }

    void Summarize()
    {
        session.seconds = Math.Round(seconds); session.km = Math.Round(dist / 1000, 2); session.climb = Math.Round(asc); session.ftp = Profile.ftp;
        session.kj = Math.Round(sumPower / 1000, 1); session.avgPower = lastSample > 0 ? Math.Round(sumPower / lastSample) : 0;
        session.normPower = nN4 > 0 ? Math.Round(Math.Pow(sumN4 / nN4, 0.25)) : session.avgPower;
        session.avgRpm = nR > 0 ? Math.Round(sumRpm / nR) : 0; session.avgHeartRate = nP > 0 ? Math.Round(sumHr / nP) : 0;
        session.maxPower = Math.Round(session.maxPower); double intFactor = session.normPower / Profile.ftp; session.intFactor = Math.Round(intFactor, 2);
        // TSS = hours x IF^2 x 100, with IF = normalized power / FTP (the definition used by Garmin and TrainingPeaks).
        session.tss = Math.Round(lastSample / 36.0 * intFactor * intFactor, 1);
    }
    void SaveSession()
    {
        Summarize(); if (session.seconds < 30) return;
        try { Save(Path.Combine("sessions", session.id + ".json"), session); } catch (Exception e) { notice = "saveFailed|" + e.Message; }
    }
    void Finish() { if (finished || session == null) return; finished = true; SaveSession(); }

    public void Start(Workout e)
    {
        string err = e.Error(); if (err != null) throw new ArgumentException(err);
        lock (gate)
        {
            if (act != null && !finished) throw new ArgumentException("alreadyRunning");
            act = e; paused = finished = false; notice = "";
            seconds = dist = speed = asc = freeGradient = target = tHr = noHrTime = levelF = 0; intensity = 1; chainring = 0; sprocket = Nearest(Profile.sprockets, 19);
            sumPower = sumRpm = nR = sumHr = nP = sumN4 = acW = acR = acT = 0; nN4 = lastSample = 0; w30.Clear();
            var now = DateTime.Now;
            session = new Session { id = now.ToString("yyyyMMdd-HHmmss"), name = e.name, type = e.type, startKm = e.startKm, startedAt = now.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ") };
        }
    }

    // Control from another application (Zwift). It only has effect during a free ride.
    public bool ExternalStart(string name)
    {
        lock (gate) { if (act != null) return false; Start(new Workout { name = name, type = "free" }); return true; }
    }
    public void ExternalGradient(double grade) { lock (gate) { externalPower = null; freeGradient = Math.Max(-10, Math.Min(20, grade)); } }
    public void ExternalPower(double watts) { lock (gate) { externalPower = Math.Max(0, Math.Min(600, watts)); } }
    public void ExternalRelease() { lock (gate) { externalPower = null; freeGradient = 0; } }
    public Reading Live()
    {
        lock (gate)
        {
            double rpm = bike.Rpm;
            return new Reading { Power = rpm < 5 ? 0 : (int)Math.Round(smoothPower), Rpm = rpm, Speed = speed * 3.6, HeartRate = bike.HeartRate, Level = bike.Level, Connected = bike.Connected };
        }
    }

    public void Command(string action, double value)
    {
        lock (gate)
        {
            switch (action)
            {
                case "pause": paused = !paused; break;
                case "finish": Finish(); break;
                case "close": Finish(); act = null; session = null; finished = paused = false; notice = ""; break;
                case "gradient": freeGradient = Math.Max(-10, Math.Min(20, value)); break;
                case "button": int n = (int)value; if (n >= 1 && n <= 4) PressButton(n); break;
                case "skip":
                    double begin; if (act != null && act.blocks.Count > 0) { int i = CurrentBlock(out begin); if (i < act.blocks.Count) { SkipTo(begin + act.blocks[i].seconds); } }
                    break;
                default: throw new ArgumentException("unknownCommand");
            }
        }
    }
    double jump;
    void SkipTo(double t)
    {
        // Trim the current block (in a copy) so that the elapsed time does not change.
        double begin; int i = CurrentBlock(out begin); jump = t - seconds;
        var c = act.blocks.Select(x => new Block { seconds = x.seconds, startPct = x.startPct, endPct = x.endPct, name = x.name }).ToList();
        c[i].endPct = act.type == "power" ? c[i].startPct + (c[i].endPct - c[i].startPct) * (seconds - begin) / c[i].seconds : c[i].endPct;
        c[i].seconds = Math.Max(0.001, seconds - begin);
        act = new Workout { id = act.id, name = act.name, type = act.type, desc = act.desc, place = act.place, startKm = act.startKm, blocks = c, points = act.points };
    }

    public object Status()
    {
        lock (gate)
        {
            var d = new Dictionary<string, object>();
            d["connected"] = bike.Connected; d["status"] = bike.Status; d["port"] = bike.Port;
            d["rpm"] = Math.Round(bike.Rpm); d["heartRate"] = bike.HeartRate == null ? null : (object)Math.Round(bike.HeartRate.Value);
            d["power"] = Math.Round(smoothPower); d["level"] = bike.Level; d["active"] = act != null;
            if (act == null) return d;
            Summarize();
            d["workout"] = act; d["paused"] = paused; d["finished"] = finished; d["notice"] = notice; d["seconds"] = seconds;
            d["km"] = dist / 1000; d["speed"] = speed * 3.6; d["climb"] = asc; d["target"] = Math.Round(target); d["intensity"] = intensity;
            d["gradient"] = act.type == "free" || act.type == "route" ? Math.Round(CurrentGradient(), 1) : 0;
            d["chainring"] = Profile.chainrings[chainring]; d["sprocket"] = Profile.sprockets[sprocket]; d["alt"] = CurrentElevation();
            d["avgPower"] = session.avgPower; d["normPower"] = session.normPower; d["kj"] = session.kj; d["avgHeartRate"] = session.avgHeartRate; d["tss"] = session.tss; d["intFactor"] = session.intFactor; d["saved"] = finished && session.seconds >= 30; d["maxPower"] = session.maxPower; d["avgRpm"] = session.avgRpm; d["maxHeartRate"] = session.maxHeartRate; d["session"] = session.id;
            if (act.blocks.Count > 0)
            {
                double begin; int i = CurrentBlock(out begin); d["block"] = i;
                d["blockLeft"] = i < act.blocks.Count ? begin + act.blocks[i].seconds - seconds : 0; d["total"] = act.blocks.Sum(x => x.seconds);
            }
            return d;
        }
    }
    public object Samples(int startPct)
    {
        lock (gate) { return session == null ? new List<Sample>() : session.samples.Skip(Math.Max(0, startPct)).ToList(); }
    }

    public void SetProfile(Profile p)
    {
        p.Validate();
        lock (gate)
        {
            // If the gearing changes mid-workout, keep the closest gear.
            int pl = Nearest(p.chainrings, Profile.chainrings[chainring]), pi = Nearest(p.sprockets, Profile.sprockets[sprocket]);
            Save("profile.json", p); Profile = p; chainring = pl; sprocket = pi;
        }
    }
    public void SetZwift(bool on) { lock (gate) { Profile.zwift = on; Save("profile.json", Profile); } }
    public Workout SaveWorkout(Workout e)
    {
        string err = e.Error(); if (err != null) throw new ArgumentException(err);
        lock (gate)
        {
            if (string.IsNullOrEmpty(e.id) || !OwnWorkouts.Any(x => x.id == e.id)) e.id = "p" + Guid.NewGuid().ToString("N").Substring(0, 10);
            OwnWorkouts.RemoveAll(x => x.id == e.id); OwnWorkouts.Add(e); Save("workouts.json", OwnWorkouts); return e;
        }
    }
    public void DeleteWorkout(string id) { lock (gate) { OwnWorkouts.RemoveAll(x => x.id == id); Save("workouts.json", OwnWorkouts); } }

    static bool IsValidId(string id) { return id != null && id.Length == 15 && id.All(c => char.IsDigit(c) || c == '-'); }
    public string ReadSession(string id)
    {
        if (!IsValidId(id)) return null;
        string p = Path.Combine(dir, "sessions", id + ".json");
        lock (gate) { return File.Exists(p) ? File.ReadAllText(p, Encoding.UTF8) : null; }
    }
    public void DeleteSession(string id)
    {
        if (!IsValidId(id)) throw new ArgumentException("invalidSession");
        lock (gate)
        {
            if (session != null && session.id == id) throw new ArgumentException("sessionOpen");
            string p = Path.Combine(dir, "sessions", id + ".json"), q = Path.Combine(dir, "trash");
            if (!File.Exists(p)) return;
            Directory.CreateDirectory(q); string d = Path.Combine(q, id + ".json");
            if (File.Exists(d)) d = Path.Combine(q, id + "-" + Guid.NewGuid().ToString("N").Substring(0, 6) + ".json");
            File.Move(p, d);   // can be restored by hand
        }
    }

    // Summaries are cached in memory: re-reading every sample on each request would be slow.
    readonly Dictionary<string, KeyValuePair<DateTime, Session>> summaries = new Dictionary<string, KeyValuePair<DateTime, Session>>();
    public object History()
    {
        var l = new List<Session>();
        lock (summaries)
            foreach (string f in Directory.GetFiles(Path.Combine(dir, "sessions"), "*.json").OrderByDescending(x => x))
                try
                {
                    var t = File.GetLastWriteTimeUtc(f); KeyValuePair<DateTime, Session> r;
                    if (!summaries.TryGetValue(f, out r) || r.Key != t)
                    {
                        var s = json.Deserialize<Session>(File.ReadAllText(f, Encoding.UTF8)); s.samples = null;
                        summaries[f] = r = new KeyValuePair<DateTime, Session>(t, s);
                    }
                    l.Add(r.Value);
                }
                catch { }
        return l;
    }
    public void Close() { lock (gate) { Finish(); } }
}
