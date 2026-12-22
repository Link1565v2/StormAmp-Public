using System.Runtime.InteropServices;

namespace StormAmpPlayer;

/// <summary>
/// Full screen (20 Dec 2026, the owner's "a proper full screen … not full screen windowed"): the window covers the whole
/// monitor it's on - no title bar, no borders, the taskbar behind it - and goes back exactly as it was.
/// Two things ask for it, kept apart: the page (the visualiser or a music video gone full screen: WebView2 only
/// stretches the page over the app's own window, and leaves the rest to the app), and the person, for the whole app
/// (F11, or the page's Full Screen button). It stays while either wants it.
/// The window isn't made topmost: Alt+Tab, the Windows key, notifications and this app's own dialogs come over it.
/// (Not DirectX's "exclusive" full screen: a web page is drawn by Windows' desktop, which can't hand it the monitor.
/// It looks the same, and switching away is instant.)
/// Win32 rather than FormBorderStyle and WindowState: those move and resize the window as they change, and forget
/// where a snapped one was.
/// </summary>
public sealed class FullScreen(Form f)
{
    /// <summary>The whole app in full screen: asked for by the person.</summary>
    public bool App { get; private set; }
    /// <summary>The window covers the monitor now.</summary>
    public bool On { get; private set; }
    bool _page, _pageLeft;
    bool Want => App || (_page && !_pageLeft);
    /// <summary>About to cover the monitor: the window's still as it was (for keeping its place).</summary>
    public event Action? Entering;
    /// <summary><see cref="App"/> changed.</summary>
    public event Action? AppChanged;
    /// <summary>The page's own full screen is to be left too.</summary>
    public event Action? LeavePage;

    /// <summary>The page went full screen (ContainsFullScreenElement), or left it.</summary>
    public void Page(bool on) { _page = on; _pageLeft = false; Refresh(); }
    /// <summary>F11: out of full screen, whatever asked for it; else the whole app in it.</summary>
    public void Toggle() => Set(!Want);
    public void Set(bool on)
    {
        bool was = App;
        App = on;
        if (!on && _page && !_pageLeft) { _pageLeft = true; LeavePage?.Invoke(); }
        Refresh();
        if (was != App) AppChanged?.Invoke();
    }

    /// <summary>The window made as it should be. Minimised or in the tray, that waits till it's shown.</summary>
    public void Refresh()
    {
        if (!f.IsHandleCreated || !f.Visible || IsIconic(f.Handle)) return;
        if (Want && !On) Enter();
        else if (!Want && On) Leave();
        else if (On) Fit();
    }
    bool _posted;
    void Soon()
    {
        if (_posted || !f.IsHandleCreated) return;
        _posted = true;
        f.BeginInvoke(() => { _posted = false; Refresh(); });
    }

    // as it was: its frame, and its place (the place Windows keeps, maximised or not, and where it was on the screen:
    // a snapped window's isn't the one Windows keeps)
    int _style;
    WINDOWPLACEMENT _place;
    RECT _rect;
    Size _min;

    void Enter()
    {
        Entering?.Invoke();
        var h = f.Handle;
        _style = GetWindowLong(h, GWL_STYLE);
        _place = new WINDOWPLACEMENT { length = Marshal.SizeOf<WINDOWPLACEMENT>() };
        GetWindowPlacement(h, ref _place);
        GetWindowRect(h, out _rect);
        _min = f.MinimumSize;
        f.MinimumSize = Size.Empty;   // (WinForms makes it far bigger as a window goes between scalings: put by till it's back)
        On = true;
        SetWindowLong(h, GWL_STYLE, _style & ~WS_OVERLAPPEDWINDOW);
        Fit(always: true);
        Mark(true);
    }

    void Fit(bool always = false)
    {
        var h = f.Handle;
        GetWindowRect(h, out var now);
        var m = Monitor(now);
        if (always || !now.Equals(m))
            SetWindowPos(h, 0, m.left, m.top, m.right - m.left, m.bottom - m.top, SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
    }

    void Leave()
    {
        var h = f.Handle;
        On = false;
        Mark(false);
        GetWindowRect(h, out var here);
        SetWindowLong(h, GWL_STYLE, (GetWindowLong(h, GWL_STYLE) & ~WS_OVERLAPPEDWINDOW) | (_style & WS_OVERLAPPEDWINDOW));
        bool max = _place.showCmd == SW_SHOWMAXIMIZED;
        var to = _rect;
        // (its monitor gone since - unplugged, or turned off: on the one it's on now, no bigger than that)
        bool gone = MonitorFromRect(ref to, MONITOR_DEFAULTTONULL) == 0;
        if (gone)
        {
            var wa = Monitor(here, work: true);
            var r = max ? _place.rcNormalPosition : to;
            int w = Math.Min(r.right - r.left, wa.right - wa.left), t = Math.Min(r.bottom - r.top, wa.bottom - wa.top);
            to.left = wa.left + (wa.right - wa.left - w) / 2; to.top = wa.top + (wa.bottom - wa.top - t) / 2;
            to.right = to.left + w; to.bottom = to.top + t;
            _place.rcNormalPosition = to;
        }
        _place.length = Marshal.SizeOf<WINDOWPLACEMENT>();
        if (!max) _place.showCmd = SW_SHOWNOACTIVATE;
        SetWindowPlacement(h, ref _place);
        SetWindowPos(h, 0, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
        if (max) { f.MinimumSize = _min; return; }
        // (back over to a monitor with another scaling, Windows resizes it as it arrives: then once more)
        for (int i = 0; i < 2; i++)
            SetWindowPos(h, 0, to.left, to.top, to.right - to.left, to.bottom - to.top, SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
        f.MinimumSize = _min;
    }

    // ------------------------------------------------------------------ the window's messages (MainForm.WndProc)
    /// <summary>Before the window's own handling: while it's full screen, anything moving or resizing it (Windows
    /// laying out maximised windows again, the scaling changing) ends up as all of the monitor it was sent to.</summary>
    public void Before(ref Message m)
    {
        if (m.Msg != WM_WINDOWPOSCHANGING || !On || m.LParam == 0) return;
        var p = Marshal.PtrToStructure<WINDOWPOS>(m.LParam);
        if ((p.flags & (SWP_NOMOVE | SWP_NOSIZE)) == (SWP_NOMOVE | SWP_NOSIZE) || p.x <= -30000 || IsIconic(m.HWnd)) return;   // (-32000: being minimised)
        GetWindowRect(m.HWnd, out var now);
        var r = now;
        if ((p.flags & SWP_NOMOVE) == 0) { r.left = p.x; r.top = p.y; }
        if ((p.flags & SWP_NOSIZE) == 0) { r.right = r.left + p.cx; r.bottom = r.top + p.cy; }
        else { r.right = r.left + now.right - now.left; r.bottom = r.top + now.bottom - now.top; }
        var to = Monitor(r);
        p.x = to.left; p.y = to.top; p.cx = to.right - to.left; p.cy = to.bottom - to.top;
        p.flags &= ~(SWP_NOMOVE | SWP_NOSIZE);
        Marshal.StructureToPtr(p, m.LParam, false);
    }
    /// <summary>After it: shown again, resized, a monitor added, taken away or rescaled: looked at again in a moment.</summary>
    public void After(ref Message m)
    {
        if (m.Msg is WM_DISPLAYCHANGE or WM_DPICHANGED or WM_SIZE or WM_SHOWWINDOW && (On || Want)) Soon();
    }

    static RECT Monitor(RECT r, bool work = false)
    {
        var mi = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
        GetMonitorInfo(MonitorFromRect(ref r, MONITOR_DEFAULTTONEAREST), ref mi);
        return work ? mi.rcWork : mi.rcMonitor;
    }

    /// <summary>Windows told outright, so the taskbar (one set to hide itself too) stays out of the way. It works
    /// most of it out from the window's size; this isn't there on a desktop with no taskbar, and needn't be.</summary>
    void Mark(bool on)
    {
        try
        {
            var t = (ITaskbarList2)new TaskbarList();
            t.HrInit();
            t.MarkFullscreenWindow(f.Handle, on);
            Marshal.FinalReleaseComObject(t);
        }
        catch (Exception e) when (e is COMException or InvalidCastException or NotImplementedException) { }
    }

    const int GWL_STYLE = -16, WS_OVERLAPPEDWINDOW = 0x00CF0000, SW_SHOWMAXIMIZED = 3, SW_SHOWNOACTIVATE = 4;
    const int WM_SIZE = 0x05, WM_SHOWWINDOW = 0x18, WM_WINDOWPOSCHANGING = 0x46, WM_DISPLAYCHANGE = 0x7E, WM_DPICHANGED = 0x2E0;
    const uint SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOZORDER = 4, SWP_NOACTIVATE = 0x10, SWP_FRAMECHANGED = 0x20, SWP_NOOWNERZORDER = 0x200;
    const uint MONITOR_DEFAULTTONULL = 0, MONITOR_DEFAULTTONEAREST = 2;

    [StructLayout(LayoutKind.Sequential)] struct RECT { public int left, top, right, bottom; }
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] struct WINDOWPLACEMENT { public int length, flags, showCmd; public POINT min, max; public RECT rcNormalPosition; }
    [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT rcMonitor, rcWork; public uint dwFlags; }
    [StructLayout(LayoutKind.Sequential)] struct WINDOWPOS { public nint hwnd, after; public int x, y, cx, cy; public uint flags; }

    [DllImport("user32.dll")] static extern int GetWindowLong(nint h, int i);
    [DllImport("user32.dll")] static extern int SetWindowLong(nint h, int i, int v);
    [DllImport("user32.dll")] static extern bool GetWindowRect(nint h, out RECT r);
    [DllImport("user32.dll")] static extern bool GetWindowPlacement(nint h, ref WINDOWPLACEMENT p);
    [DllImport("user32.dll")] static extern bool SetWindowPlacement(nint h, ref WINDOWPLACEMENT p);
    [DllImport("user32.dll")] static extern bool SetWindowPos(nint h, nint after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] static extern bool IsIconic(nint h);
    [DllImport("user32.dll")] static extern nint MonitorFromRect(ref RECT r, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(nint m, ref MONITORINFO mi);

    [ComImport, Guid("56FDF344-FD6D-11d0-958A-006097C9A090")] class TaskbarList { }
    [ComImport, Guid("602D4995-B13A-429b-A66E-1935E44F4317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ITaskbarList2
    {
        void HrInit();
        void AddTab(nint h);
        void DeleteTab(nint h);
        void ActivateTab(nint h);
        void SetActiveAlt(nint h);
        void MarkFullscreenWindow(nint h, [MarshalAs(UnmanagedType.Bool)] bool on);
    }
}

/// <summary>The screen kept on while the page has something to watch (player.js screenAwake) and the window's in
/// sight; in the tray or minimised, it sleeps as usual.</summary>
public sealed class KeepScreenOn(Form f)
{
    bool _asked;
    public bool On { get; private set; }
    public void Ask(bool on) { _asked = on; Refresh(); }
    public void Refresh()
    {
        bool want = _asked && f.Visible && f.WindowState != FormWindowState.Minimized;
        if (want == On) return;
        On = want;
        SetThreadExecutionState(ES_CONTINUOUS | (want ? ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED : 0));
    }
    const uint ES_SYSTEM_REQUIRED = 1, ES_DISPLAY_REQUIRED = 2, ES_CONTINUOUS = 0x80000000;
    [DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint flags);
}
