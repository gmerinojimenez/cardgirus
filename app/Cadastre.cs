// Buildings of the Spanish cadastre for the 3D view. Its INSPIRE service does not promise to answer web pages from other
// origins, so the interface asks for them here. The answers are kept in the data folder: buildings seldom change.
using System;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Text;
using System.Threading;

public static class Cadastre
{
    const string Service = "https://ovc.catastro.meh.es/INSPIRE/wfsBU.aspx";
    const int MaxBytes = 60000000;
    static readonly Semaphore turns = new Semaphore(2, 2);   // few requests at a time: it is a public service
    static int temporary;

    // Address of a request. box: "minX,minY,maxX,maxY" in metres of EPSG:25830; the service admits 4 km² at most.
    public static string Address(string type, string box)
    {
        if (type != "building" && type != "buildingpart") throw new ArgumentException("type");
        var p = (box ?? "").Split(','); var n = new int[4]; if (p.Length != 4) throw new ArgumentException("box");
        for (int i = 0; i < 4; i++) if (!int.TryParse(p[i], NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out n[i]) || Math.Abs(n[i]) > 10000000) throw new ArgumentException("box");
        if (n[2] <= n[0] || n[3] <= n[1] || (long)(n[2] - n[0]) * (n[3] - n[1]) > 4000000) throw new ArgumentException("box");
        return Service + "?service=wfs&version=2&request=getfeature&typenames=BU." + type.ToUpperInvariant() + "&bbox=" + string.Join(",", n) + "&srsname=EPSG::25830";
    }

    // GML, compressed with gzip.
    public static byte[] Get(string type, string box, string folder)
    {
        string url = Address(type, box), file = Path.Combine(folder, type + "_" + box.Replace(',', '_') + ".gml.gz");
        if (File.Exists(file) && File.GetLastWriteTimeUtc(file) > DateTime.UtcNow.AddDays(-180)) return File.ReadAllBytes(file);
        turns.WaitOne();
        try
        {
            byte[] gml = Download(url);
            // An error, or an area without buildings, also comes as XML. Only real answers are kept.
            if (Encoding.ASCII.GetString(gml, 0, Math.Min(gml.Length, 4000)).IndexOf("FeatureCollection", StringComparison.Ordinal) < 0) return Zip(gml);
            byte[] z = Zip(gml);
            try
            {
                Directory.CreateDirectory(folder); string t = file + "." + Interlocked.Increment(ref temporary) + ".tmp";
                File.WriteAllBytes(t, z); if (File.Exists(file)) File.Delete(file); File.Move(t, file);
            }
            catch (IOException) { }   // without the copy it is downloaded again next time
            catch (UnauthorizedAccessException) { }
            return z;
        }
        finally { turns.Release(); }
    }

    static byte[] Download(string url)
    {
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        var r = (HttpWebRequest)WebRequest.Create(url); r.Timeout = r.ReadWriteTimeout = 25000; r.UserAgent = "Resucicleta";
        r.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
        using (var a = r.GetResponse()) using (var s = a.GetResponseStream()) using (var m = new MemoryStream())
        {
            var b = new byte[65536]; int n;
            while ((n = s.Read(b, 0, b.Length)) > 0) { m.Write(b, 0, n); if (m.Length > MaxBytes) throw new IOException("Too big"); }
            return m.ToArray();
        }
    }

    static byte[] Zip(byte[] b)
    {
        using (var m = new MemoryStream()) { using (var z = new GZipStream(m, CompressionMode.Compress)) z.Write(b, 0, b.Length); return m.ToArray(); }
    }
}
