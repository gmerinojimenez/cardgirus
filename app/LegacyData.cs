// One-time import of the data saved by early versions, which used Spanish folder, file and field names.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;

public static class LegacyData
{
    static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 64000000 };
    static readonly Dictionary<string, string> Keys = new Dictionary<string, string>
    {
        { "nombre", "name" }, { "tipo", "type" }, { "lugar", "place" }, { "tramos", "blocks" }, { "perfil", "points" }, { "seg", "seconds" }, { "desde", "startPct" }, { "hasta", "endPct" },
        { "pulsoMax", "maxHeartRate" }, { "peso", "weight" }, { "pesoBici", "bikeWeight" }, { "rueda", "wheel" }, { "invertirPlato", "invertChainring" }, { "invertirPinon", "invertSprocket" }, { "platos", "chainrings" }, { "pinones", "sprockets" },
        { "inicio", "startedAt" }, { "desnivel", "climb" }, { "wMedia", "avgPower" }, { "wNorm", "normPower" }, { "wMax", "maxPower" }, { "rpmMedia", "avgRpm" }, { "pulsoMedio", "avgHeartRate" }, { "fi", "intFactor" }, { "muestras", "samples" }
    };
    static readonly Dictionary<string, string> Types = new Dictionary<string, string> { { "vatios", "power" }, { "pulso", "heartRate" }, { "etapa", "route" }, { "libre", "free" } };

    // Does nothing if the new folder already exists. The old one is never modified.
    public static void Import(string oldDir, string newDir)
    {
        if (Directory.Exists(newDir) || !Directory.Exists(oldDir)) return;
        string tmp = newDir + ".importing"; if (Directory.Exists(tmp)) Directory.Delete(tmp, true);
        Directory.CreateDirectory(tmp);
        Convert(Path.Combine(oldDir, "perfil.json"), Path.Combine(tmp, "profile.json"));
        Convert(Path.Combine(oldDir, "entrenos.json"), Path.Combine(tmp, "workouts.json"));
        foreach (var d in new[] { new[] { "sesiones", "sessions" }, new[] { "papelera", "trash" } })
        {
            string source = Path.Combine(oldDir, d[0]), target = Path.Combine(tmp, d[1]); if (!Directory.Exists(source)) continue;
            Directory.CreateDirectory(target);
            foreach (string f in Directory.GetFiles(source, "*.json")) Convert(f, Path.Combine(target, Path.GetFileName(f)));
        }
        Directory.Move(tmp, newDir);
    }

    static void Convert(string source, string target)
    {
        if (!File.Exists(source)) return;
        object o; try { o = json.DeserializeObject(File.ReadAllText(source, Encoding.UTF8)); }
        catch (ArgumentException) { File.Copy(source, target); return; }   // damaged file: keep it as it is
        File.WriteAllText(target, json.Serialize(Rename(o)), new UTF8Encoding(false));
    }

    static object Rename(object o)
    {
        var list = o as object[]; if (list != null) return list.Select(Rename).ToArray();
        var d = o as Dictionary<string, object>; if (d == null) return o;
        var r = new Dictionary<string, object>();
        foreach (var p in d)
        {
            string key, type; object v = Rename(p.Value);
            if (p.Key == "tipo" && v is string && Types.TryGetValue((string)v, out type)) v = type;
            r[Keys.TryGetValue(p.Key, out key) ? key : p.Key] = v;
        }
        return r;
    }
}
