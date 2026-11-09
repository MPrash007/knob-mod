using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;

[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
    int RegisterControlChangeNotify(IntPtr notify);
    int UnregisterControlChangeNotify(IntPtr notify);
    int GetChannelCount(out int count);
    int SetMasterVolumeLevel(float level, IntPtr context);
    int SetMasterVolumeLevelScalar(float level, IntPtr context);
    int GetMasterVolumeLevel(out float level);
    int GetMasterVolumeLevelScalar(out float level);
    int SetChannelVolumeLevel(int index, float level, IntPtr context);
    int SetChannelVolumeLevelScalar(int index, float level, IntPtr context);
    int GetChannelVolumeLevel(int index, out float level);
    int GetChannelVolumeLevelScalar(int index, out float level);
    int SetMute(int mute, IntPtr context);
    int GetMute(out int mute);
}

[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
    int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, out IAudioEndpointVolume endpoint);
}

[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumerator { }

static class VolumeGuard {
    const int VkControl = 0x11;

    [DllImport("user32.dll")]
    static extern short GetAsyncKeyState(int vKey);

    [DllImport("user32.dll")]
    static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);

    [DllImport("user32.dll")]
    static extern int SetWindowRgn(IntPtr hwnd, IntPtr region, bool redraw);

    [DllImport("gdi32.dll")]
    static extern IntPtr CreateEllipticRgn(int left, int top, int right, int bottom);

    struct Rect {
        public int Left, Top, Right, Bottom;
    }

    static int Main(string[] args) {
        if (args.Length > 1 && args[0] == "shape") return ClipCircle(args[1]);
        var volume = OpenVolume();
        if (args.Length > 0 && args[0] == "get") {
            Console.WriteLine(Read(volume).ToString("0.000", CultureInfo.InvariantCulture));
            return 0;
        }
        if (args.Length > 1 && args[0] == "set") {
            var target = float.Parse(args[1], CultureInfo.InvariantCulture);
            volume.SetMasterVolumeLevelScalar(target, IntPtr.Zero);
            return 0;
        }

        var baseline = Read(volume);
        int muted;
        volume.GetMute(out muted);
        var paused = true;
        Console.WriteLine("{\"event\":\"ready\"}");
        Console.Out.Flush();

        var stdin = new Thread(() => {
            string line;
            while ((line = Console.ReadLine()) != null) {
                if (line == "pause") paused = true;
                if (line == "resume") paused = false;
                if (line == "quit") Environment.Exit(0);
            }
        });
        stdin.IsBackground = true;
        stdin.Start();

        while (true) {
            Thread.Sleep(25);
            var level = Read(volume);
            int nowMuted;
            volume.GetMute(out nowMuted);
            var ctrl = (GetAsyncKeyState(VkControl) & 0x8000) != 0;
            if (paused || ctrl) {
                baseline = level;
                muted = nowMuted;
                continue;
            }
            if (nowMuted != muted) {
                volume.SetMute(muted, IntPtr.Zero);
                Console.WriteLine("{\"event\":\"volume-mute\"}");
                Console.Out.Flush();
                continue;
            }
            if (Math.Abs(level - baseline) < 0.008f) continue;
            var up = level > baseline;
            volume.SetMasterVolumeLevelScalar(baseline, IntPtr.Zero);
            Console.WriteLine(up ? "{\"event\":\"volume-up\"}" : "{\"event\":\"volume-down\"}");
            Console.Out.Flush();
            Thread.Sleep(30);
        }
    }

    static int ClipCircle(string hwndText) {
        var hwnd = new IntPtr(long.Parse(hwndText));
        Rect rect;
        if (!GetWindowRect(hwnd, out rect)) return 3;
        var region = CreateEllipticRgn(0, 0, rect.Right - rect.Left, rect.Bottom - rect.Top);
        return SetWindowRgn(hwnd, region, true) == 0 ? 4 : 0;
    }

    static IAudioEndpointVolume OpenVolume() {
        var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumerator();
        IMMDevice device;
        var hr = enumerator.GetDefaultAudioEndpoint(0, 0, out device);
        if (hr != 0) throw new InvalidOperationException("GetDefaultAudioEndpoint " + hr);
        var iid = typeof(IAudioEndpointVolume).GUID;
        IAudioEndpointVolume volume;
        hr = device.Activate(ref iid, 23, IntPtr.Zero, out volume);
        if (hr != 0) throw new InvalidOperationException("Activate " + hr);
        return volume;
    }

    static float Read(IAudioEndpointVolume volume) {
        float level;
        var hr = volume.GetMasterVolumeLevelScalar(out level);
        if (hr != 0) throw new InvalidOperationException("GetMasterVolumeLevelScalar " + hr);
        return level;
    }
}
