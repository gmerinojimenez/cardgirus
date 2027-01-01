// Experimental link with Zwift: the bike is offered on the local network as a smart trainer.
// Bluetooth fitness services (FTMS and Cycling Power) carried over TCP ("Direct Connect") and announced by mDNS.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Threading;

// Message: version (1), identifier, sequence, response code, length (2 bytes, big endian) and body.
public class DirectMessage
{
    public const int Services = 1, Characteristics = 2, Read = 3, Write = 4, Subscribe = 5, Notification = 6;
    public byte Id, Sequence, Code; public byte[] Body = new byte[0];

    public byte[] Encode()
    {
        var b = new byte[6 + Body.Length];
        b[0] = 1; b[1] = Id; b[2] = Sequence; b[3] = Code; b[4] = (byte)(Body.Length >> 8); b[5] = (byte)Body.Length;
        Body.CopyTo(b, 6); return b;
    }

    // Takes the first complete message out of the buffer, or returns null.
    public static DirectMessage Take(List<byte> buffer)
    {
        if (buffer.Count < 6) return null;
        int n = buffer[4] << 8 | buffer[5];
        if (buffer[0] != 1 || n > 1024) throw new InvalidDataException("not a Direct Connect message");
        if (buffer.Count < 6 + n) return null;
        var m = new DirectMessage { Id = buffer[1], Sequence = buffer[2], Code = buffer[3], Body = buffer.GetRange(6, n).ToArray() };
        buffer.RemoveRange(0, 6 + n); return m;
    }

    static readonly byte[] bluetoothBase = { 0, 0, 0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0x80, 0x5F, 0x9B, 0x34, 0xFB };
    public static byte[] Uuid(int id) { var b = (byte[])bluetoothBase.Clone(); b[2] = (byte)(id >> 8); b[3] = (byte)id; return b; }
    // 16-bit identifier, or -1 if it is not a standard Bluetooth one.
    public static int ShortUuid(byte[] b)
    {
        if (b.Length < 16) return -1;
        for (int i = 0; i < 16; i++) if (i != 2 && i != 3 && b[i] != bluetoothBase[i]) return -1;
        return b[2] << 8 | b[3];
    }
}

// Minimal mDNS responder: announces one service and answers the queries about it.
public class ServiceAnnouncer : IDisposable
{
    const int A = 1, PTR = 12, TXT = 16, SRV = 33, ANY = 255;
    const string Meta = "_services._dns-sd._udp.local", Type = "_wahoo-fitness-tnp._tcp.local";
    static readonly IPEndPoint group = new IPEndPoint(IPAddress.Parse("224.0.0.251"), 5353);
    readonly string instance, host; readonly int port; readonly string[] txt; readonly Action<string> log;
    readonly List<KeyValuePair<IPAddress, Socket>> sockets = new List<KeyValuePair<IPAddress, Socket>>();
    volatile bool quit; string addresses = ""; readonly HashSet<string> askers = new HashSet<string>();

    public ServiceAnnouncer(string name, int port, string[] txt, Action<string> log)
    {
        instance = name; host = name.Replace(' ', '-') + ".local"; this.port = port; this.txt = txt; this.log = log;
        new Thread(Loop) { IsBackground = true, Name = "mdns" }.Start();
    }

    public string Addresses { get { return addresses; } }

    static List<IPAddress> LocalAddresses()
    {
        return NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback && n.SupportsMulticast)
            .SelectMany(n => n.GetIPProperties().UnicastAddresses).Select(x => x.Address)
            .Where(x => x.AddressFamily == AddressFamily.InterNetwork).Distinct().ToList();
    }

    void Loop()
    {
        int n = 0;
        while (!quit)
        {
            try
            {
                var l = LocalAddresses(); string s = string.Join(", ", l);
                if (s != addresses) { Open(l); addresses = s; n = 0; log("announcing \"" + instance + "\" on: " + (s == "" ? "no network found" : s)); }
                // Three quick announcements when starting, then one every 20 s.
                if (n < 3 || n % 20 == 0) SendAll(4500);
            }
            catch (Exception e) { log("mDNS: " + e.Message); }
            n++; Thread.Sleep(1000);
        }
    }

    void Open(List<IPAddress> l)
    {
        lock (sockets)
        {
            CloseSockets();
            foreach (var ip in l)
            {
                var s = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
                try
                {
                    // Port 5353 is shared with Windows and with other programs.
                    s.ExclusiveAddressUse = false;
                    s.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
                    s.Bind(new IPEndPoint(IPAddress.Any, 5353));
                    s.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.AddMembership, new MulticastOption(group.Address, ip));
                    s.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.MulticastInterface, BitConverter.ToInt32(ip.GetAddressBytes(), 0));
                    s.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.MulticastLoopback, true);
                    s.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.MulticastTimeToLive, 255);
                }
                catch (Exception e) { log("mDNS on " + ip + ": " + e.Message); s.Close(); continue; }
                sockets.Add(new KeyValuePair<IPAddress, Socket>(ip, s));
                IPAddress address = ip;
                new Thread(() => Listen(address, s)) { IsBackground = true, Name = "mdns " + ip }.Start();
            }
        }
    }

    void CloseSockets() { foreach (var s in sockets) s.Value.Close(); sockets.Clear(); }

    void SendAll(int ttl)
    {
        lock (sockets)
            foreach (var s in sockets)
                try { s.Value.SendTo(Response(s.Key, PTR, ttl, null, 0), group); } catch (SocketException) { }
    }

    void Listen(IPAddress ip, Socket s)
    {
        var b = new byte[9000];
        while (!quit)
        {
            EndPoint from = new IPEndPoint(IPAddress.Any, 0); int n;
            try { n = s.ReceiveFrom(b, ref from); }
            catch (ObjectDisposedException) { return; }
            catch (SocketException e)
            {
                if (e.SocketErrorCode != SocketError.ConnectionReset && e.SocketErrorCode != SocketError.MessageSize) return;
                continue;
            }
            try { Answer(ip, s, b.Take(n).ToArray(), (IPEndPoint)from); }
            catch (ObjectDisposedException) { return; }
            catch (Exception) { }   // malformed packets from other devices
        }
    }

    void Answer(IPAddress ip, Socket s, byte[] q, IPEndPoint from)
    {
        if (q.Length < 12 || (q[2] & 0x80) != 0) return;
        int count = q[4] << 8 | q[5], p = 12; bool oneShot = from.Port != 5353;
        for (int i = 0; i < count; i++)
        {
            string name = ReadName(q, ref p); int type = q[p] << 8 | q[p + 1]; bool unicast = (q[p + 2] & 0x80) != 0; p += 4;
            int kind = Match(name, type); if (kind == 0) continue;
            lock (askers) if (kind != -1 && askers.Add(from.Address.ToString())) log("discovery query from " + from.Address);
            byte[] question = null;
            if (oneShot) question = NameBytes(name).Concat(new byte[] { (byte)(type >> 8), (byte)type, 0, 1 }).ToArray();
            byte[] r = Response(ip, kind, oneShot ? 10 : 4500, question, oneShot ? q[0] << 8 | q[1] : 0);
            if (oneShot || unicast) s.SendTo(r, from);
            if (!oneShot) s.SendTo(r, group);
        }
    }

    // Which answer a question deserves: 0 none, -1 list of service types.
    int Match(string name, int type)
    {
        Func<string, bool> same = x => string.Equals(name, x, StringComparison.OrdinalIgnoreCase);
        if (same(Meta) && (type == PTR || type == ANY)) return -1;
        if (same(Type) && (type == PTR || type == ANY)) return PTR;
        if (same(instance + "." + Type) && (type == SRV || type == TXT || type == ANY)) return SRV;
        if (same(host) && (type == A || type == ANY)) return A;
        return 0;
    }

    // Zwift ignores the device unless every record is among the answers, not in the additional section.
    byte[] Response(IPAddress ip, int kind, int ttl, byte[] question, int id)
    {
        var r = new List<byte[]>(); string full = instance + "." + Type; int own = question == null ? 0x8001 : 1;
        if (kind == -1) r.Add(Record(Meta, PTR, 1, ttl, NameBytes(Type)));
        if (kind == PTR) r.Add(Record(Type, PTR, 1, ttl, NameBytes(full)));
        if (kind == PTR || kind == SRV)
        {
            r.Add(Record(full, SRV, own, ttl, new byte[] { 0, 0, 0, 0, (byte)(port >> 8), (byte)port }.Concat(NameBytes(host)).ToArray()));
            r.Add(Record(full, TXT, own, ttl, txt.SelectMany(x => new[] { (byte)x.Length }.Concat(Encoding.ASCII.GetBytes(x))).ToArray()));
        }
        if (kind != -1) r.Add(Record(host, A, own, ttl, ip.GetAddressBytes()));
        var m = new List<byte> { (byte)(id >> 8), (byte)id, 0x84, 0, 0, (byte)(question == null ? 0 : 1), 0, (byte)r.Count, 0, 0, 0, 0 };
        if (question != null) m.AddRange(question);
        foreach (var x in r) m.AddRange(x);
        return m.ToArray();
    }

    static byte[] Record(string name, int type, int cls, int ttl, byte[] data)
    {
        return NameBytes(name).Concat(new[] { (byte)(type >> 8), (byte)type, (byte)(cls >> 8), (byte)cls, (byte)(ttl >> 24), (byte)(ttl >> 16), (byte)(ttl >> 8), (byte)ttl, (byte)(data.Length >> 8), (byte)data.Length }).Concat(data).ToArray();
    }
    static byte[] NameBytes(string name)
    {
        var l = new List<byte>();
        foreach (string x in name.Split('.')) { var b = Encoding.UTF8.GetBytes(x); l.Add((byte)b.Length); l.AddRange(b); }
        l.Add(0); return l.ToArray();
    }
    static string ReadName(byte[] b, ref int p)
    {
        var l = new List<string>(); int q = p, jumps = 0; bool jumped = false;
        while (b[q] != 0)
        {
            if ((b[q] & 0xC0) == 0xC0)
            {
                if (++jumps > 20) throw new InvalidDataException("name loop");
                int target = (b[q] & 0x3F) << 8 | b[q + 1]; if (!jumped) p = q + 2; jumped = true; q = target; continue;
            }
            l.Add(Encoding.UTF8.GetString(b, q + 1, b[q])); q += b[q] + 1;
        }
        if (!jumped) p = q + 1;
        return string.Join(".", l);
    }

    public void Dispose()
    {
        if (quit) return;
        SendAll(0); quit = true;   // lifetime 0: the device is going away
        lock (sockets) CloseSockets();
    }
}

public class ZwiftLink
{
    public const int DefaultPort = 36866;
    const int Trainer = 0x1826, CyclingPower = 0x1818;
    const int Feature = 0x2ACC, BikeData = 0x2AD2, TrainingStatus = 0x2AD3, PowerRange = 0x2AD8, ControlPoint = 0x2AD9, MachineStatus = 0x2ADA;
    const int PowerFeature = 0x2A65, SensorLocation = 0x2A5D, PowerMeasurement = 0x2A63;
    const byte CanRead = 1, CanWrite = 2, CanNotify = 4, CanIndicate = 8;

    static readonly Dictionary<int, int[]> services = new Dictionary<int, int[]>
    {
        { Trainer, new[] { Feature, BikeData, TrainingStatus, PowerRange, ControlPoint, MachineStatus } },
        { CyclingPower, new[] { PowerFeature, SensorLocation, PowerMeasurement } }
    };
    static readonly Dictionary<int, byte> properties = new Dictionary<int, byte>
    {
        { Feature, CanRead }, { BikeData, CanNotify }, { TrainingStatus, CanRead }, { PowerRange, CanRead },
        { ControlPoint, CanWrite | CanIndicate }, { MachineStatus, CanNotify },
        { PowerFeature, CanRead }, { SensorLocation, CanRead }, { PowerMeasurement, CanNotify }
    };
    static readonly Dictionary<int, byte[]> values = new Dictionary<int, byte[]>
    {
        // Measures speed, cadence, heart rate and power; accepts target power and simulation of a slope.
        { Feature, new byte[] { 0x03, 0x44, 0, 0, 0x08, 0x20, 0, 0 } },
        { TrainingStatus, new byte[] { 0, 1 } },
        { PowerRange, new byte[] { 0, 0, 0x58, 0x02, 1, 0 } },   // 0 to 600 W in steps of 1 W
        { PowerFeature, new byte[] { 8, 0, 0, 0 } },             // crank revolutions
        { SensorLocation, new byte[] { 13 } }                    // rear hub
    };

    class Client
    {
        public TcpClient Tcp; public NetworkStream Stream; public string Name; public bool Started;
        public readonly HashSet<int> Subscriptions = new HashSet<int>();
        public void Send(DirectMessage m) { var b = m.Encode(); lock (this) Stream.Write(b, 0, b.Length); }
    }

    readonly Engine engine; readonly string name, logFile; readonly int port;
    readonly List<Client> clients = new List<Client>(); readonly Queue<string> lastLines = new Queue<string>();
    readonly Stopwatch clock = Stopwatch.StartNew();
    TcpListener server; ServiceAnnouncer announcer; volatile bool quit; long logged;
    double turns; int countedTurns; ushort turnTime; string order = "none yet";

    public ZwiftLink(Engine engine, string dataDir, string name, int port)
    {
        this.engine = engine; this.port = port;
        // One DNS label: no dots and 63 characters at most.
        this.name = new string(name.Where(c => c >= ' ' && c < 127 && c != '.').Take(40).ToArray()).Trim();
        if (this.name == "") this.name = "Cardgirus";
        logFile = Path.Combine(dataDir, "zwift.log");
        if (File.Exists(logFile)) File.Copy(logFile, Path.Combine(dataDir, "zwift-previous.log"), true);
        File.WriteAllText(logFile, "");
    }

    public void Start(bool announce)
    {
        Log("Zwift link, " + Environment.OSVersion);
        server = new TcpListener(IPAddress.Any, port); server.Start();
        Log("listening on TCP port " + port);
        new Thread(Accept) { IsBackground = true, Name = "zwift" }.Start();
        new Thread(Notify) { IsBackground = true, Name = "zwift data" }.Start();
        if (announce)
        {
            string uuids = string.Join(",", services.Keys.Select(x => "0000" + x.ToString("x4") + "-0000-1000-8000-00805f9b34fb"));
            announcer = new ServiceAnnouncer(name, port, new[] { "ble-service-uuids=" + uuids, "mac-address=02:43:47:00:00:01", "serial-number=1" }, Log);
        }
    }

    public void Stop()
    {
        quit = true;
        if (announcer != null) announcer.Dispose();
        if (server != null) server.Stop();
        lock (clients) foreach (var c in clients) c.Tcp.Close();
        engine.ExternalRelease();
    }

    public string Name { get { return name; } }
    public int Apps { get { lock (clients) return clients.Count; } }

    void Log(string s)
    {
        s = DateTime.Now.ToString("HH:mm:ss.fff") + "  " + s;
        lock (lastLines)
        {
            lastLines.Enqueue(s); while (lastLines.Count > 40) lastLines.Dequeue();
            if ((logged += s.Length + 2) < 5000000) try { File.AppendAllText(logFile, s + "\r\n"); } catch (IOException) { }
        }
    }

    // Plain text for the /zwift diagnostics page.
    public string Report()
    {
        var r = engine.Live(); var b = new StringBuilder();
        b.AppendLine("CARDGIRUS - ZWIFT (experimental)").AppendLine();
        b.AppendLine("Name in Zwift:    " + name);
        b.AppendLine("Network:          " + (announcer == null ? "not announced" : announcer.Addresses) + "  TCP port " + port);
        lock (clients) b.AppendLine("Connected apps:   " + (clients.Count == 0 ? "none" : string.Join(", ", clients.Select(c => c.Name))));
        b.AppendLine("Bike connected:   " + (r.Connected ? "yes" : "NO"));
        b.AppendLine("Sent to Zwift:    " + r.Power + " W, " + Math.Round(r.Rpm) + " rpm, heart rate " + (r.HeartRate == null ? "-" : Math.Round(r.HeartRate.Value).ToString()));
        b.AppendLine("Last order:       " + order);
        b.AppendLine("Brake setting:    " + r.Level + " of 255").AppendLine();
        lock (lastLines) foreach (string s in lastLines.Reverse()) b.AppendLine(s);
        return b.ToString();
    }

    void Accept()
    {
        while (!quit)
        {
            TcpClient t;
            try { t = server.AcceptTcpClient(); } catch (Exception) { if (quit) return; Thread.Sleep(200); continue; }
            new Thread(() => Serve(t)) { IsBackground = true, Name = "zwift client" }.Start();
        }
    }

    void Serve(TcpClient t)
    {
        var c = new Client { Tcp = t }; string why = "closed by the app";
        try
        {
            t.NoDelay = true; t.SendTimeout = 2000; c.Stream = t.GetStream(); c.Name = t.Client.RemoteEndPoint.ToString();
            lock (clients) { if (clients.Count >= 8) { t.Close(); return; } clients.Add(c); }
            Log("CONNECTED " + c.Name);
            var buffer = new List<byte>(); var b = new byte[1024]; int n;
            while (!quit && (n = c.Stream.Read(b, 0, b.Length)) > 0)
            {
                buffer.AddRange(b.Take(n)); DirectMessage m;
                while ((m = DirectMessage.Take(buffer)) != null) Process(c, m);
            }
        }
        catch (Exception e) { why = e.Message; }
        bool last; lock (clients) { clients.Remove(c); last = clients.Count == 0; }
        t.Close(); Log("DISCONNECTED " + c.Name + ": " + why);
        if (last) { engine.ExternalRelease(); order = "none (disconnected)"; }
    }

    void Process(Client c, DirectMessage m)
    {
        int id = DirectMessage.ShortUuid(m.Body); byte[] data = m.Body.Skip(16).ToArray(); byte has;
        var r = new DirectMessage { Id = m.Id, Sequence = m.Sequence }; byte[] indication = null; bool known = properties.TryGetValue(id, out has);
        switch (m.Id)
        {
            case DirectMessage.Services:
                r.Body = services.Keys.SelectMany(x => DirectMessage.Uuid(x)).ToArray(); break;
            case DirectMessage.Characteristics:
                int[] l; if (!services.TryGetValue(id, out l)) { r.Code = 3; break; }
                r.Body = DirectMessage.Uuid(id).Concat(l.SelectMany(x => DirectMessage.Uuid(x).Concat(new[] { properties[x] }))).ToArray(); break;
            case DirectMessage.Read:
                if (!known) r.Code = 4; else if ((has & CanRead) == 0) r.Code = 5;
                else r.Body = DirectMessage.Uuid(id).Concat(values[id]).ToArray();
                break;
            case DirectMessage.Write:
                if (!known) r.Code = 4; else if ((has & CanWrite) == 0) r.Code = 5; else if (data.Length == 0) r.Code = 2;
                else { r.Body = DirectMessage.Uuid(id); indication = Control(c, data); }
                break;
            case DirectMessage.Subscribe:
                if (!known) r.Code = 4; else if ((has & (CanNotify | CanIndicate)) == 0) r.Code = 5;
                else { r.Body = DirectMessage.Uuid(id); lock (c.Subscriptions) if (data.Length > 0 && data[0] != 0) c.Subscriptions.Add(id); else c.Subscriptions.Remove(id); }
                break;
            default: r.Code = 1; break;
        }
        string[] names = { "?", "services", "characteristics", "read", "write", "subscribe" };
        Log("<- " + (m.Id < names.Length ? names[m.Id] : "message " + m.Id) + (id >= 0 ? " " + id.ToString("X4") : m.Body.Length > 0 ? " " + BitConverter.ToString(m.Body, 0, Math.Min(16, m.Body.Length)) : "")
            + (data.Length > 0 ? " [" + BitConverter.ToString(data) + "]" : "") + (r.Code == 0 ? "" : "  REJECTED, code " + r.Code) + (indication != null ? "  " + order : ""));
        c.Send(r);
        // Zwift expects this reply even though it may never subscribe to the control point.
        if (indication != null) c.Send(new DirectMessage { Id = DirectMessage.Notification, Body = DirectMessage.Uuid(ControlPoint).Concat(indication).ToArray() });
    }

    // Fitness Machine Control Point: 80, operation, result (1 done, 2 not supported, 3 invalid).
    byte[] Control(Client c, byte[] d)
    {
        byte result = 1; byte[] status = null;
        switch (d[0])
        {
            case 0x00: order = "control requested"; break;
            case 0x01: engine.ExternalRelease(); order = "reset"; status = new byte[] { 1 }; break;
            case 0x05:
                if (d.Length < 3) { result = 3; break; }
                int watts = BitConverter.ToInt16(d, 1); StartRide(c); engine.ExternalPower(watts);
                order = "hold " + watts + " W"; status = new byte[] { 8, d[1], d[2] }; break;
            case 0x07: order = "start"; status = new byte[] { 4 }; break;
            case 0x08: engine.ExternalRelease(); order = "stop or pause"; status = new byte[] { 2, d.Length > 1 ? d[1] : (byte)1 }; break;
            case 0x11:
                if (d.Length < 7) { result = 3; break; }
                double grade = BitConverter.ToInt16(d, 3) / 100.0; StartRide(c); engine.ExternalGradient(grade);
                order = "slope " + grade.ToString("0.00") + " %"; status = new[] { (byte)0x12 }.Concat(d.Skip(1).Take(6)).ToArray(); break;
            default: order = "operation " + d[0].ToString("X2") + " not supported"; result = 2; break;
        }
        if (result == 3) order = "incomplete operation " + d[0].ToString("X2");
        if (status != null) Broadcast(MachineStatus, status);
        return new byte[] { 0x80, d[0], result };
    }

    // The first order of each connection starts a free ride, so that the brake works and the session is saved.
    void StartRide(Client c) { if (!c.Started) { c.Started = true; if (engine.ExternalStart("Zwift")) Log("free ride started"); } }

    void Broadcast(int id, byte[] data)
    {
        Client[] l; lock (clients) l = clients.ToArray();
        var m = new DirectMessage { Id = DirectMessage.Notification, Body = DirectMessage.Uuid(id).Concat(data).ToArray() };
        foreach (var c in l)
        {
            bool wanted; lock (c.Subscriptions) wanted = c.Subscriptions.Contains(id);
            if (wanted) try { c.Send(m); } catch (Exception) { c.Tcp.Close(); }   // its reading thread notices and cleans up
        }
    }

    void Notify()
    {
        double before = clock.Elapsed.TotalSeconds, tLog = 0;
        while (!quit)
        {
            Thread.Sleep(250);
            double t = clock.Elapsed.TotalSeconds; var r = engine.Live(); CountTurns(r.Rpm, t, t - before); before = t;
            Broadcast(BikeData, EncodeBikeData(r)); Broadcast(PowerMeasurement, EncodePower(r.Power, countedTurns, turnTime));
            if (t - tLog < 10) continue;
            tLog = t; lock (clients) if (clients.Count == 0) continue;
            Log("-> " + r.Power + " W, " + Math.Round(r.Rpm) + " rpm, brake " + r.Level);
        }
    }

    // Whole crank turns and the moment of the last one, in 1/1024 s.
    void CountTurns(double rpm, double t, double dt)
    {
        turns += rpm / 60 * dt; if ((int)turns == countedTurns) return;
        countedTurns = (int)turns; turnTime = (ushort)((long)((t - (turns - countedTurns) * 60 / rpm) * 1024) & 0xFFFF);
    }

    public static byte[] EncodeBikeData(Reading r)
    {
        int flags = 0x44 | (r.HeartRate == null ? 0 : 0x200);   // speed (always), cadence, power and heart rate
        var b = new List<byte>(); Action<int> add = x => { b.Add((byte)x); b.Add((byte)(x >> 8)); };
        add(flags); add((int)Math.Round(r.Speed * 100)); add((int)Math.Round(r.Rpm * 2)); add(r.Power);
        if (r.HeartRate != null) b.Add((byte)Math.Round(r.HeartRate.Value));
        return b.ToArray();
    }
    public static byte[] EncodePower(int watts, int turns, int time)
    {
        return new byte[] { 0x20, 0, (byte)watts, (byte)(watts >> 8), (byte)turns, (byte)(turns >> 8), (byte)time, (byte)(time >> 8) };
    }
}
