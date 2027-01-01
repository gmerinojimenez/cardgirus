// Link with the bike: serial protocol, brake formula and simulated bike.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

public static class Brake
{
    // Torque (Nm) for a 0-255 setting and rpm. Brake calibration coefficients (CARGIF.DLL, fwat).
    static double Torque(double a, double rpm)
    {
        double a2 = a * a, a3 = a2 * a, a4 = a3 * a, a5 = a4 * a, a6 = a5 * a;
        if (rpm < 50)
        {
            double m = -0.00047985 * a + 8.38785E-05 * a2 + 1.3015E-07 * a3 - 6.1415E-09 * a4 + 2.7374E-11 * a5 - 3.6591E-14 * a6;
            return m * rpm + 0.0176 * a + 3.5;
        }
        double k = 0.0415 * a + 0.0009 * a2 - 3.236E-05 * a3 + 4.045E-07 * a4 - 1.793E-09 * a5 + 2.645E-12 * a6;
        double c = 3.5 - 0.16906223743598 * a + 0.00071781612020011508 * a2 + 0.000131235686328538 * a3
                 - 1.8665375868203E-06 * a4 + 8.27402809547055E-09 * a5 - 1.2E-11 * a6;
        return k * Math.Log(rpm) + c;
    }

    public static double Watts(int level, double rpm)
    {
        if (rpm < 5) return 0;
        return Math.Max(0, Torque(level, rpm) * rpm * Math.PI / 30);
    }

    // First setting whose power reaches the goal at that cadence (255 if none does).
    public static int Level(double power, double rpm)
    {
        if (rpm < 5 || power <= Watts(0, rpm)) return 0;
        for (int n = 1; n <= 255; n++)
            if (Watts(n, rpm) >= power)
                return power - Watts(n - 1, rpm) < Watts(n, rpm) - power ? n - 1 : n;
        return 255;
    }
}

public interface IPort : IDisposable
{
    int Read(byte[] b);          // waits about 40 ms at most
    void Write(byte[] b);
}

// Native API: System.IO.Ports cannot open CH340 adapters with driver 3.9.2024.9 (error 31 in SetCommState,
// although the baud rate is in fact applied).
public class NativeSerialPort : IPort
{
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern SafeFileHandle CreateFile(string n, uint a, uint s, IntPtr p, uint c, uint f, IntPtr t);
    [DllImport("kernel32", SetLastError = true)] static extern bool GetCommState(SafeFileHandle h, byte[] d);
    [DllImport("kernel32", SetLastError = true)] static extern bool SetCommState(SafeFileHandle h, byte[] d);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool BuildCommDCB(string s, byte[] d);
    [DllImport("kernel32", SetLastError = true)] static extern bool SetCommTimeouts(SafeFileHandle h, uint[] t);
    [DllImport("kernel32", SetLastError = true)] static extern bool ReadFile(SafeFileHandle h, byte[] b, int n, out int r, IntPtr o);
    [DllImport("kernel32", SetLastError = true)] static extern bool WriteFile(SafeFileHandle h, byte[] b, int n, out int r, IntPtr o);

    readonly SafeFileHandle h;

    public NativeSerialPort(string name)
    {
        h = CreateFile("\\\\.\\" + name, 0xC0000000, 0, IntPtr.Zero, 3, 0, IntPtr.Zero);
        if (h.IsInvalid) throw new IOException(name + ": error " + Marshal.GetLastWin32Error());
        var d = new byte[28]; d[0] = 28;
        GetCommState(h, d);
        BuildCommDCB("baud=19200 parity=N data=8 stop=1 dtr=off rts=off", d);
        if (!SetCommState(h, d))
        {
            int e = Marshal.GetLastWin32Error();
            if (e != 31) { h.Dispose(); throw new IOException(name + ": error " + e); }
        }
        SetCommTimeouts(h, new uint[] { 0, 0, 40, 0, 500 });
    }

    public int Read(byte[] b)
    {
        int r;
        if (!ReadFile(h, b, b.Length, out r, IntPtr.Zero)) throw new IOException("read: error " + Marshal.GetLastWin32Error());
        return r;
    }

    public void Write(byte[] b)
    {
        int r;
        if (!WriteFile(h, b, b.Length, out r, IntPtr.Zero) || r != b.Length) throw new IOException("write: error " + Marshal.GetLastWin32Error());
    }

    public void Dispose() { h.Dispose(); }
}

// Generates the same frames as the real bike, for testing without pedalling.
public class SimulatedPort : IPort
{
    readonly Stopwatch clock = Stopwatch.StartNew();
    readonly Random rng = new Random(1);
    readonly Queue<byte> queue = new Queue<byte>();
    double tPedal, tBeat, hr = 80; int level;
    public static double Cadence = 88;

    void Emit(string body) { foreach (byte x in Protocol.Frame(body)) queue.Enqueue(x); }

    public int Read(byte[] b)
    {
        Thread.Sleep(20);
        double t = clock.Elapsed.TotalSeconds;
        if (Cadence > 0 && t >= tPedal)
        {
            double rpm = Cadence + rng.NextDouble() * 4 - 2, n = 30024 / rpm;
            Emit("@63" + ((int)n).ToString("X4")); tPedal = t + n * 0.0005;
        }
        else if (Cadence <= 0 && t >= tPedal) { Emit("@73FFFF"); tPedal = t + 0.4; }
        if (t >= tBeat)
        {
            hr += (70 + Brake.Watts(level, Cadence) * 0.4 - hr) * 0.03;
            Emit("@75" + ((int)hr).ToString("X2")); tBeat = t + 60 / hr;
        }
        int i = 0;
        while (i < b.Length && queue.Count > 0) b[i++] = queue.Dequeue();
        return i;
    }

    public void Write(byte[] b)
    {
        string s = Encoding.ASCII.GetString(b);
        if (s.Length == 7 && s[1] == '@') { level = Convert.ToInt32(s.Substring(2, 2), 16); queue.Enqueue(6); }
    }

    public static void PressButton(SimulatedPort p, int n) { p.Emit("@62" + n.ToString("X2")); }
    public void Dispose() { }
}

public class Protocol
{
    public Action<string> OnReceive;     // body without '@' or checksum
    public Action OnAck;           // ACK for a command
    public int Errors;
    readonly StringBuilder s = new StringBuilder(); bool inside;

    public static byte[] Frame(string body)
    {
        int x = 0; foreach (char c in body) x ^= c;
        return Encoding.ASCII.GetBytes("\x02" + body + x.ToString("X2") + "\x03");
    }
    public static byte[] BrakeCommand(int level) { return Frame("@" + Math.Max(0, Math.Min(255, level)).ToString("X2")); }

    // Returns how many valid frames were completed.
    public int Feed(byte[] b, int n)
    {
        int ok = 0;
        for (int i = 0; i < n; i++)
        {
            byte c = b[i];
            if (c == 2) { s.Length = 0; inside = true; }
            else if (c == 3 && inside)
            {
                inside = false; string t = s.ToString(); int x = 0, cs;
                if (t.Length < 5) { Errors++; continue; }
                for (int k = 0; k < t.Length - 2; k++) x ^= t[k];
                if (t[0] != '@' || !int.TryParse(t.Substring(t.Length - 2), System.Globalization.NumberStyles.HexNumber, null, out cs) || cs != x) { Errors++; continue; }
                ok++; if (OnReceive != null) OnReceive(t.Substring(1, t.Length - 3));
            }
            else if (inside) { if (s.Length < 40) s.Append((char)c); else inside = false; }
            else if (c == 6 && OnAck != null) OnAck();
        }
        return ok;
    }
}

public class Bike
{
    public double Rpm; public int Level; public double? HeartRate;
    // Status: a code ("code" or "code|detail") that the interface translates.
    public bool Connected; public string Port = "", Status = "searching";
    public Action<int> OnButton;       // 1 chainring+, 2 chainring-, 3 sprocket+, 4 sprocket-
    public Func<double, int> OnLevelRequest;  // receives elapsed seconds, returns the setting
    public SimulatedPort Sim;
    public double Speedup = 1;

    readonly Queue<double> turns = new Queue<double>();
    readonly List<KeyValuePair<double, int>> beats = new List<KeyValuePair<double, int>>();
    readonly Stopwatch clock = Stopwatch.StartNew();
    double tFrame, tPedal; int unacked;
    volatile bool quit; Thread thread;
    readonly bool simulated; readonly string fixedPort;

    public Bike(bool simulated, string port) { this.simulated = simulated; fixedPort = port; }
    public void Start() { thread = new Thread(Loop) { IsBackground = true, Name = "bike" }; thread.Start(); }
    public void Stop() { quit = true; if (thread != null) thread.Join(2500); }

    double Now { get { return clock.Elapsed.TotalSeconds; } }

    public void Receive(string m, double t)
    {
        tFrame = t; int v;
        if (m.Length < 4 || !int.TryParse(m.Substring(2), System.Globalization.NumberStyles.HexNumber, null, out v)) return;
        switch (m.Substring(0, 2))
        {
            case "63":  // 0.5 ms half-periods between pulses, 4 per turn
                if (v < 100) break;
                if (v > 50000) { turns.Clear(); Rpm = 0; break; }
                turns.Enqueue(v); while (turns.Count > 4) turns.Dequeue();
                Rpm = 30024 / turns.Average(); tPedal = t; break;
            case "73":  // time without pulses so far
                if (v >= 6000) { Rpm = 0; turns.Clear(); }
                else if (v > 0) Rpm = Math.Min(Rpm, 30024.0 / v);
                break;
            case "75":  // rate for each heartbeat
                if (v >= 35 && v <= 230) beats.Add(new KeyValuePair<double, int>(t, v));
                break;
            case "62":
                if (v >= 1 && v <= 4 && OnButton != null) OnButton(v);
                break;
        }
    }

    // Median of the latest heartbeats: the sensor sometimes misses or repeats one.
    public void UpdateHeartRate(double t)
    {
        beats.RemoveAll(x => t - x.Key > 12);
        while (beats.Count > 7) beats.RemoveAt(0);
        if (beats.Count < 3) { HeartRate = null; return; }
        var o = beats.Select(x => x.Value).OrderBy(x => x).ToList();
        HeartRate = o.Count % 2 == 1 ? o[o.Count / 2] : (o[o.Count / 2 - 1] + o[o.Count / 2]) / 2.0;
    }

    IEnumerable<string> Candidates()
    {
        if (simulated) return new[] { "SIMULATED" };
        if (!string.IsNullOrEmpty(fixedPort)) return new[] { fixedPort };
        return System.IO.Ports.SerialPort.GetPortNames().Distinct().OrderByDescending(x => x.Length).ThenByDescending(x => x);
    }

    void Loop()
    {
        while (!quit)
        {
            foreach (string n in Candidates().ToList())
            {
                if (quit) break;
                try { Session(n); }
                catch (Exception e) { Status = Connected ? "connectionLost|" + e.Message : "notFound"; }
                Connected = false; Rpm = 0; HeartRate = null; Level = 0; turns.Clear(); beats.Clear();
            }
            for (int i = 0; i < 10 && !quit; i++) Thread.Sleep(100);
        }
    }

    void Session(string name)
    {
        using (IPort p = simulated ? (IPort)(Sim = new SimulatedPort()) : new NativeSerialPort(name))
        {
            // Nothing is written to the port until valid frames from the bike are recognised.
            var pr = new Protocol { OnReceive = m => Receive(m, Now), OnAck = () => unacked = 0 };
            var b = new byte[128]; double t0 = Now, tPrev = Now, tSent = -9, tStep = -9; int sent = -1; unacked = 0;
            var ack = new byte[] { 6 }; tFrame = Now;
            try
            {
                while (!quit)
                {
                    int n = p.Read(b), ok = pr.Feed(b, n); double t = Now;
                    if (!Connected)
                    {
                        if (ok > 0) { Connected = true; Port = name; Status = "connected"; tPrev = t; }
                        else if (t - t0 > 3) { Status = "notFound"; return; }
                        else continue;
                    }
                    for (int i = 0; i < ok; i++) p.Write(ack);
                    if (t - tFrame > 4) { Status = "notResponding"; return; }
                    if (t - tPedal > 3) { Rpm = 0; turns.Clear(); }
                    UpdateHeartRate(t);
                    if (t - tStep >= 0.1)
                    {
                        double dt = Math.Min(0.5, t - tPrev) * Speedup; tPrev = t; tStep = t;
                        int q = OnLevelRequest == null ? 0 : OnLevelRequest(dt);
                        if ((q != sent && t - tSent >= 0.2) || t - tSent >= 1)
                        {
                            p.Write(Protocol.BrakeCommand(q)); sent = q; Level = q; tSent = t; unacked++;
                            Status = unacked > 4 ? "brakeNotAcknowledging" : "connected";
                        }
                    }
                }
            }
            finally { if (Connected) try { p.Write(Protocol.BrakeCommand(0)); Thread.Sleep(60); } catch { } }
        }
    }
}
