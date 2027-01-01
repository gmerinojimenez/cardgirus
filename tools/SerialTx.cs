// Transmit test: opens the port, sends frames at the given times and logs what is received.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

public static class SerialTx
{
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern SafeFileHandle CreateFile(string n, uint a, uint s, IntPtr p, uint c, uint f, IntPtr t);
    [DllImport("kernel32", SetLastError = true)] static extern bool GetCommState(SafeFileHandle h, byte[] d);
    [DllImport("kernel32", SetLastError = true)] static extern bool SetCommState(SafeFileHandle h, byte[] d);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool BuildCommDCB(string s, byte[] d);
    [DllImport("kernel32", SetLastError = true)] static extern bool SetCommTimeouts(SafeFileHandle h, uint[] t);
    [DllImport("kernel32", SetLastError = true)] static extern bool ReadFile(SafeFileHandle h, byte[] b, int n, out int r, IntPtr o);
    [DllImport("kernel32", SetLastError = true)] static extern bool WriteFile(SafeFileHandle h, byte[] b, int n, out int r, IntPtr o);

    public static byte[] Brake(int level)
    {
        string body = "@" + level.ToString("X2"); int x = 0;
        foreach (char c in body) x ^= c;
        return Encoding.ASCII.GetBytes("\x02" + body + x.ToString("X2") + "\x03");
    }

    public static string Run(string port, string lines, bool ack, int ms, int[] at, byte[][] tx)
    {
        var s = new StringBuilder();
        using (var h = CreateFile("\\\\.\\" + port, 0xC0000000, 0, IntPtr.Zero, 3, 0, IntPtr.Zero))
        {
            if (h.IsInvalid) return "cannot open: " + Marshal.GetLastWin32Error();
            var d = new byte[28]; d[0] = 28; GetCommState(h, d);
            BuildCommDCB("baud=19200 parity=N data=8 stop=1 " + lines, d); SetCommState(h, d);
            SetCommTimeouts(h, new uint[] { 0, 0, 20, 0, 500 });
            var b = new byte[64]; int next = 0, r; var sw = Stopwatch.StartNew(); var ackb = new byte[] { 6 };
            while (sw.ElapsedMilliseconds < ms)
            {
                if (next < at.Length && sw.ElapsedMilliseconds >= at[next])
                {
                    bool ok = WriteFile(h, tx[next], tx[next].Length, out r, IntPtr.Zero);
                    s.AppendLine(sw.ElapsedMilliseconds + " TX " + BitConverter.ToString(tx[next]) + (ok ? "" : " ERROR " + Marshal.GetLastWin32Error()));
                    next++;
                }
                if (ReadFile(h, b, 64, out r, IntPtr.Zero) && r > 0)
                {
                    var t = new StringBuilder();
                    for (int i = 0; i < r; i++) { t.Append(b[i] > 31 && b[i] < 127 ? ((char)b[i]).ToString() : "<" + b[i].ToString("X2") + ">"); if (ack && b[i] == 3) { int w; WriteFile(h, ackb, 1, out w, IntPtr.Zero); } }
                    s.AppendLine(sw.ElapsedMilliseconds + " RX " + t);
                }
            }
        }
        return s.ToString();
    }
}
