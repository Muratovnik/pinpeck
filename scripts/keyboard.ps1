# Runs a program on a desktop of its own, which is never shown, and presses keys in its window.
# Windows gives the input of a person only to the desktop on the screen, so the keys come as the
# messages of a keyboard, with the state of Ctrl, Shift and Alt that goes with them.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class HiddenDesktop {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct Startup {
    public int cb; public string reserved, desktop, title;
    public int x, y, xSize, ySize, xChars, yChars, fill, flags;
    public short show, reserved2; public IntPtr reserved3, input, output, error;
  }
  [StructLayout(LayoutKind.Sequential)]
  struct Process { public IntPtr process, thread; public int id, threadId; }
  delegate bool Visit(IntPtr window, IntPtr value);

  [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern IntPtr CreateDesktopW(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);
  [DllImport("user32", SetLastError = true)] static extern bool SetThreadDesktop(IntPtr desktop);
  [DllImport("user32")] static extern bool EnumDesktopWindows(IntPtr desktop, Visit visit, IntPtr value);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr window, StringBuilder name, int size);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32")] static extern IntPtr GetWindow(IntPtr window, uint relation);
  [DllImport("user32")] static extern int GetWindowThreadProcessId(IntPtr window, out int process);
  [DllImport("user32", SetLastError = true)] static extern bool AttachThreadInput(int from, int to, bool attach);
  [DllImport("user32")] static extern bool SetKeyboardState(byte[] state);
  [DllImport("user32")] static extern IntPtr SetFocus(IntPtr window);
  [DllImport("user32")] static extern uint MapVirtualKeyW(uint code, uint type);
  [DllImport("user32", SetLastError = true)] static extern IntPtr SendMessageTimeoutW(IntPtr window, uint message, IntPtr w, IntPtr l, uint flags, uint timeout, out IntPtr result);
  [DllImport("kernel32")] static extern int GetCurrentThreadId();
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CreateProcessW(string file, StringBuilder line, IntPtr a, IntPtr b, bool inherit, int flags, IntPtr env, string dir, ref Startup startup, out Process process);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObjectW(IntPtr security, string name);
  [DllImport("kernel32")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32")] static extern bool TerminateJobObject(IntPtr job, uint code);
  [DllImport("kernel32")] static extern int ResumeThread(IntPtr thread);

  static IntPtr desktop, job;
  static int id;
  static void Check(bool ok) { if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error()); }

  public static void Start(string line) {
    var name = "pinpeck-check-" + System.Diagnostics.Process.GetCurrentProcess().Id;
    desktop = CreateDesktopW(name, IntPtr.Zero, IntPtr.Zero, 0, 0x01ff, IntPtr.Zero);
    Check(desktop != IntPtr.Zero);
    job = CreateJobObjectW(IntPtr.Zero, null);
    var startup = new Startup { desktop = name };
    startup.cb = Marshal.SizeOf(startup);
    Process made;
    Check(CreateProcessW(null, new StringBuilder(line), IntPtr.Zero, IntPtr.Zero, false, 4, IntPtr.Zero, null, ref startup, out made));
    AssignProcessToJobObject(job, made.process);
    ResumeThread(made.thread);
    id = made.id;
  }
  public static void Stop() { TerminateJobObject(job, 0); }

  static IntPtr Window() {
    var found = IntPtr.Zero;
    EnumDesktopWindows(desktop, (window, _) => {
      int owner;
      GetWindowThreadProcessId(window, out owner);
      var name = new StringBuilder(64);
      GetClassNameW(window, name, 64);
      // A bubble of the browser is owned by its window.
      if (owner != id || !IsWindowVisible(window) || GetWindow(window, 4) != IntPtr.Zero) return true;
      if (name.ToString() != "Chrome_WidgetWin_1") return true;
      found = window;
      return false;
    }, IntPtr.Zero);
    if (found == IntPtr.Zero) throw new InvalidOperationException("The browser has no window");
    return found;
  }

  // A desktop belongs to a thread, and the one of PowerShell already has windows.
  public static void Press(int[] codes) {
    Exception problem = null;
    var thread = new Thread(() => { try { Send(codes); } catch (Exception e) { problem = e; } });
    thread.Start();
    thread.Join();
    if (problem != null) throw problem;
  }
  // Returns once the browser has taken the key, so that Ctrl, Shift and Alt are still down for it.
  static void Tell(IntPtr window, int code, bool alt, bool up) {
    var detail = (long)MapVirtualKeyW((uint)code, 0) << 16 | 1 | (alt ? 1L << 29 : 0) | (up ? 3L << 30 : 0);
    var message = (alt ? 0x104u : 0x100u) + (up ? 1u : 0);
    IntPtr ignored;
    Check(SendMessageTimeoutW(window, message, (IntPtr)code, (IntPtr)detail, 0, 5000, out ignored) != IntPtr.Zero);
  }
  static void Send(int[] codes) {
    Check(SetThreadDesktop(desktop));
    var window = Window();
    int owner;
    var ui = GetWindowThreadProcessId(window, out owner);
    Check(AttachThreadInput(GetCurrentThreadId(), ui, true));
    try {
      SetFocus(window);
      var state = new byte[256];
      var alt = false;
      foreach (var code in codes) {
        state[code] = 0x80;
        SetKeyboardState(state);
        alt |= code == 0x12;
        Tell(window, code, alt, false);
      }
      Array.Reverse(codes);
      foreach (var code in codes) {
        state[code] = 0;
        SetKeyboardState(state);
        Tell(window, code, alt, true);
        alt &= code != 0x12;
      }
    } finally { AttachThreadInput(GetCurrentThreadId(), ui, false); }
  }
}
'@
# The first line is the command line of the program.
[HiddenDesktop]::Start([Console]::In.ReadLine())
try {
  [Console]::Out.WriteLine('started')
  # Every other line is one press: the virtual key codes in the order in which the keys go down.
  while ($line = [Console]::In.ReadLine()) {
    [HiddenDesktop]::Press([int[]]($line -split ' '))
    [Console]::Out.WriteLine('pressed')
  }
} finally { [HiddenDesktop]::Stop() }
