// Native, read-only access to the serial port. Avoids System.IO.Ports, which fails with this CH340.
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

public class SerialCapture
{
    public byte[] Data;
    public int Framing, Parity, Overrun, Break;
    public uint Modem;
    public double Seconds;
    public System.Text.StringBuilder Log = new System.Text.StringBuilder(); // ms, bytes in hexadecimal
}

public static class SerialRaw
{
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern SafeFileHandle CreateFile(string n, uint a, uint s, IntPtr p, uint c, uint f, IntPtr t);
    [DllImport("kernel32", SetLastError = true)] static extern bool GetCommState(SafeFileHandle h, byte[] d);
    [DllImport("kernel32", SetLastError = true)] static extern bool SetCommState(SafeFileHandle h, byte[] d);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool BuildCommDCB(string s, byte[] d);
    [DllImport("kernel32", SetLastError = true)] static extern bool GetCommModemStatus(SafeFileHandle h, out uint s);
    [DllImport("kernel32", SetLastError = true)] static extern bool SetCommTimeouts(SafeFileHandle h, uint[] t);
    [DllImport("kernel32", SetLastError = true)] static extern bool PurgeComm(SafeFileHandle h, uint f);
    [DllImport("kernel32", SetLastError = true)] static extern bool ClearCommError(SafeFileHandle h, out uint e, IntPtr s);
    [DllImport("kernel32", SetLastError = true)] static extern bool ReadFile(SafeFileHandle h, byte[] b, int n, out int r, IntPtr o);

    public static int LastSetError;

    static void Check(bool ok, string what)
    {
        if (!ok) throw new IOException(what + ": Win32 error " + Marshal.GetLastWin32Error());
    }

    // mode: for example "baud=9600 parity=N data=8 stop=1 dtr=on rts=on"
    public static SerialCapture Capture(string port, string mode, int ms)
    {
        using (var h = CreateFile("\\\\.\\" + port, 0x80000000, 0, IntPtr.Zero, 3, 0, IntPtr.Zero))
        {
            Check(!h.IsInvalid, "CreateFile");
            var d = new byte[28]; d[0] = 28;
            Check(GetCommState(h, d), "GetCommState");
            Check(BuildCommDCB(mode, d), "BuildCommDCB");
            // The CH340 driver 3.9.2024.9 may return error 31 with some chips; it is tolerated and recorded.
            bool set = SetCommState(h, d);
            int setErr = Marshal.GetLastWin32Error();
            if (!set && setErr != 31) throw new IOException("SetCommState: Win32 error " + setErr);
            LastSetError = set ? 0 : setErr;
            Check(SetCommTimeouts(h, new uint[] { 0, 0, 50, 0, 1000 }), "SetCommTimeouts");
            System.Threading.Thread.Sleep(150);
            PurgeComm(h, 0x000C);
            uint err; ClearCommError(h, out err, IntPtr.Zero);
            var c = new SerialCapture();
            var ms1 = new MemoryStream();
            var buf = new byte[64];
            var sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < ms)
            {
                int r;
                Check(ReadFile(h, buf, buf.Length, out r, IntPtr.Zero), "ReadFile");
                ms1.Write(buf, 0, r);
                if (r > 0) c.Log.Append(sw.ElapsedMilliseconds).Append('\t').Append(BitConverter.ToString(buf, 0, r)).Append("\r\n");
                if (ClearCommError(h, out err, IntPtr.Zero))
                {
                    if ((err & 8) != 0) c.Framing++;
                    if ((err & 4) != 0) c.Parity++;
                    if ((err & 3) != 0) c.Overrun++;
                    if ((err & 16) != 0) c.Break++;
                }
            }
            c.Seconds = sw.Elapsed.TotalSeconds;
            GetCommModemStatus(h, out c.Modem);
            c.Data = ms1.ToArray();
            return c;
        }
    }
}
