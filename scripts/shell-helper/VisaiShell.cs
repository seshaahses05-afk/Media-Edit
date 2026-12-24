// VisaiShell.exe: the media gallery's File Explorer options, done by Windows itself.
// Media Edit starts it with one command and the files (full paths, each checked by the app first):
//   assoc <file>                 the apps Windows offers for that file type (JSON: [{"i":0,"name":"VLC media player"}])
//   openwith <i> <file>…         opens the files in app number i of that list
//   copy <file>…                 the files on the clipboard, to paste in File Explorer or another app (a copy)
//   props <file>…                Windows' Properties window
//   menu <x> <y> <more> <file>…  File Explorer's own right-click menu at screen point x, y (more = 1: Shift's extra
//                                items). Commands that change, move or remove files are taken out: Delete, Cut, Rename,
//                                Send to, Restore previous versions, and other programs' move / shred / wipe items — the
//                                original files are never changed from the app (the rule).
// It shows nothing of its own and stays only while a window it opened (Properties, an app's dialog) is open.
using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using ComDataObject = System.Runtime.InteropServices.ComTypes.IDataObject;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

[assembly: AssemblyTitle("Media Edit")]
[assembly: AssemblyProduct("Media Edit")]
[assembly: AssemblyCompany("VISAI Studio")]
[assembly: AssemblyCopyright("© 2026 VISAI Studio")]
[assembly: AssemblyDescription("Media Edit")]

static class VisaiShell {
  // ---------- Windows ----------
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct CMINVOKECOMMANDINFOEX {
    public int cbSize; public uint fMask; public IntPtr hwnd; public IntPtr lpVerb;
    [MarshalAs(UnmanagedType.LPStr)] public string lpParameters; [MarshalAs(UnmanagedType.LPStr)] public string lpDirectory;
    public int nShow; public uint dwHotKey; public IntPtr hIcon; [MarshalAs(UnmanagedType.LPStr)] public string lpTitle;
    public IntPtr lpVerbW; public string lpParametersW; public string lpDirectoryW; public string lpTitleW; public POINT ptInvoke;
  }

  [ComImport, Guid("000214e4-0000-0000-c000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IContextMenu {
    [PreserveSig] int QueryContextMenu(IntPtr hmenu, uint indexMenu, uint idCmdFirst, uint idCmdLast, uint uFlags);
    [PreserveSig] int InvokeCommand(ref CMINVOKECOMMANDINFOEX pici);
    [PreserveSig] int GetCommandString(UIntPtr idCmd, uint uType, IntPtr pReserved, StringBuilder pszName, int cchMax);
  }
  [ComImport, Guid("000214f4-0000-0000-c000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IContextMenu2 {
    [PreserveSig] int QueryContextMenu(IntPtr hmenu, uint indexMenu, uint idCmdFirst, uint idCmdLast, uint uFlags);
    [PreserveSig] int InvokeCommand(ref CMINVOKECOMMANDINFOEX pici);
    [PreserveSig] int GetCommandString(UIntPtr idCmd, uint uType, IntPtr pReserved, StringBuilder pszName, int cchMax);
    [PreserveSig] int HandleMenuMsg(uint uMsg, IntPtr wParam, IntPtr lParam);
  }
  [ComImport, Guid("bcfce0a0-ec17-11d0-8d10-00a0c90f2719"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IContextMenu3 {
    [PreserveSig] int QueryContextMenu(IntPtr hmenu, uint indexMenu, uint idCmdFirst, uint idCmdLast, uint uFlags);
    [PreserveSig] int InvokeCommand(ref CMINVOKECOMMANDINFOEX pici);
    [PreserveSig] int GetCommandString(UIntPtr idCmd, uint uType, IntPtr pReserved, StringBuilder pszName, int cchMax);
    [PreserveSig] int HandleMenuMsg(uint uMsg, IntPtr wParam, IntPtr lParam);
    [PreserveSig] int HandleMenuMsg2(uint uMsg, IntPtr wParam, IntPtr lParam, out IntPtr plResult);
  }
  [ComImport, Guid("b63ea76d-1f85-456f-a19c-48159efa858b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemArray {
    [PreserveSig] int BindToHandler(IntPtr pbc, [In] ref Guid bhid, [In] ref Guid riid, out IntPtr ppvOut);
  }
  [ComImport, Guid("F04061AC-1659-4a3f-A954-775AA57FC083"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAssocHandler {
    [PreserveSig] int GetName([MarshalAs(UnmanagedType.LPWStr)] out string ppsz);
    [PreserveSig] int GetUIName([MarshalAs(UnmanagedType.LPWStr)] out string ppsz);
    [PreserveSig] int GetIconLocation([MarshalAs(UnmanagedType.LPWStr)] out string ppszPath, out int pIndex);
    [PreserveSig] int IsRecommended();
    [PreserveSig] int MakeDefault([MarshalAs(UnmanagedType.LPWStr)] string pszDescription);
    [PreserveSig] int Invoke(ComDataObject pdo);
  }
  [ComImport, Guid("973810ae-9599-4b88-9e4d-6ee98c9552da"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IEnumAssocHandlers {
    [PreserveSig] int Next(uint celt, [MarshalAs(UnmanagedType.Interface)] out IAssocHandler rgelt, out uint pceltFetched);
  }

  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHParseDisplayName(string name, IntPtr bc, out IntPtr pidl, uint sfgaoIn, out uint sfgaoOut);
  [DllImport("shell32.dll")] static extern int SHCreateShellItemArrayFromIDLists(uint cidl, IntPtr[] rgpidl, out IShellItemArray ppsiItemArray);
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHAssocEnumHandlers(string pszExtra, int afFilter, out IEnumAssocHandlers ppEnumHandler);
  [DllImport("shell32.dll")] static extern int SHMultiFileProperties(ComDataObject pdtobj, uint dwFlags);
  [DllImport("ole32.dll")] static extern void CoTaskMemFree(IntPtr pv);
  [DllImport("user32.dll")] static extern IntPtr CreatePopupMenu();
  [DllImport("user32.dll")] static extern bool DestroyMenu(IntPtr hMenu);
  [DllImport("user32.dll")] static extern int GetMenuItemCount(IntPtr hMenu);
  [DllImport("user32.dll")] static extern uint GetMenuItemID(IntPtr hMenu, int nPos);
  [DllImport("user32.dll")] static extern uint GetMenuState(IntPtr hMenu, uint uId, uint uFlags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetMenuString(IntPtr hMenu, uint uIDItem, StringBuilder lpString, int nMaxCount, uint uFlag);
  [DllImport("user32.dll")] static extern IntPtr GetSubMenu(IntPtr hMenu, int nPos);
  [DllImport("user32.dll")] static extern bool DeleteMenu(IntPtr hMenu, uint uPosition, uint uFlags);
  [DllImport("user32.dll")] static extern int TrackPopupMenuEx(IntPtr hmenu, uint fuFlags, int x, int y, IntPtr hwnd, IntPtr lptpm);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr w, IntPtr l);
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);

  const uint MF_BYPOSITION = 0x400, MF_SEPARATOR = 0x800, MF_POPUP = 0x10;
  const uint CMF_NORMAL = 0, CMF_EXTENDEDVERBS = 0x100, GCS_VERBW = 4;
  const uint TPM_RETURNCMD = 0x100, TPM_RIGHTBUTTON = 0x2;
  const uint CMIC_MASK_UNICODE = 0x4000, CMIC_MASK_PTINVOKE = 0x20000000;
  const int ID_FIRST = 1, ID_LAST = 0x7FFF;
  static Guid BHID_SFUIObject = new Guid("3981e225-f559-11d3-8e3a-00c04f6837d5");
  static Guid BHID_DataObject = new Guid("b8c0bd9f-ed24-455c-83e6-d5390c4fe8c4");
  static Guid IID_IContextMenu = new Guid("000214e4-0000-0000-c000-000000000046");
  static Guid IID_IDataObject = new Guid("0000010e-0000-0000-C000-000000000046");

  // ---------- the files ----------
  /** The files as Windows items (only ones that are there). */
  static IShellItemArray Items(string[] files) {
    var pidls = new List<IntPtr>();
    foreach (var f in files) {
      if (!File.Exists(f) && !Directory.Exists(f)) continue;
      IntPtr p; uint a;
      if (SHParseDisplayName(Path.GetFullPath(f), IntPtr.Zero, out p, 0, out a) == 0) pidls.Add(p);
    }
    if (pidls.Count == 0) return null;
    IShellItemArray arr;
    int hr = SHCreateShellItemArrayFromIDLists((uint)pidls.Count, pidls.ToArray(), out arr);
    foreach (var p in pidls) CoTaskMemFree(p);
    return hr == 0 ? arr : null;
  }

  static object Bind(IShellItemArray items, Guid bhid, Guid iid) {
    IntPtr p;
    if (items == null || items.BindToHandler(IntPtr.Zero, ref bhid, ref iid, out p) != 0 || p == IntPtr.Zero) return null;
    object o = Marshal.GetObjectForIUnknown(p);
    Marshal.Release(p);
    return o;
  }

  // ---------- Open with ----------
  static List<IAssocHandler> Handlers(string file) {
    var list = new List<IAssocHandler>();
    IEnumAssocHandlers e;
    // ASSOC_FILTER_RECOMMENDED: the apps Windows itself lists under Open with.
    if (SHAssocEnumHandlers(Path.GetExtension(file), 1, out e) != 0 || e == null) return list;
    IAssocHandler h; uint n;
    while (list.Count < 30 && e.Next(1, out h, out n) == 0 && n == 1) list.Add(h);
    return list;
  }

  static string Json(string s) {
    var sb = new StringBuilder("\"");
    foreach (char c in s) {
      if (c == '"' || c == '\\') sb.Append('\\').Append(c);
      else if (c < ' ') sb.AppendFormat("\\u{0:x4}", (int)c);
      else sb.Append(c);
    }
    return sb.Append('"').ToString();
  }

  // ---------- File Explorer's menu ----------
  /** Commands that would change, move or remove the files: never shown from the app. */
  static readonly Regex Risky = new Regex(@"\b(delete|shred|shredder|wipe|erase|cut|rename|move|send to|restore previous versions|free up space|permanently|secure delete)\b", RegexOptions.IgnoreCase);
  static readonly HashSet<string> RiskyVerbs = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "delete", "cut", "rename", "sendto", "moveto", "Windows.Delete", "Windows.Cut", "Windows.Rename" };

  static IContextMenu menu;

  static void Tidy(IntPtr hmenu) {
    for (int i = GetMenuItemCount(hmenu) - 1; i >= 0; i--) {
      uint state = GetMenuState(hmenu, (uint)i, MF_BYPOSITION);
      if ((state & MF_SEPARATOR) != 0 && (state & MF_POPUP) == 0) continue;
      var text = new StringBuilder(256);
      GetMenuString(hmenu, (uint)i, text, 256, MF_BYPOSITION);
      string label = text.ToString().Replace("&", "");
      string verb = "";
      uint id = GetMenuItemID(hmenu, i);
      if (id != 0xFFFFFFFF && id >= ID_FIRST && id <= ID_LAST && menu != null) {
        var sb = new StringBuilder(256);
        try { if (menu.GetCommandString((UIntPtr)(id - ID_FIRST), GCS_VERBW, IntPtr.Zero, sb, 256) == 0) verb = sb.ToString(); } catch { }
      }
      if (Risky.IsMatch(label) || RiskyVerbs.Contains(verb)) DeleteMenu(hmenu, (uint)i, MF_BYPOSITION);
    }
    // No separator first, last or twice in a row.
    bool last = true;
    for (int i = 0; i < GetMenuItemCount(hmenu); i++) {
      bool sep = (GetMenuState(hmenu, (uint)i, MF_BYPOSITION) & MF_SEPARATOR) != 0 && (GetMenuState(hmenu, (uint)i, MF_BYPOSITION) & MF_POPUP) == 0;
      if (sep && last) { DeleteMenu(hmenu, (uint)i, MF_BYPOSITION); i--; continue; }
      last = sep;
    }
    int n = GetMenuItemCount(hmenu);
    if (n > 0 && (GetMenuState(hmenu, (uint)(n - 1), MF_BYPOSITION) & MF_SEPARATOR) != 0 && (GetMenuState(hmenu, (uint)(n - 1), MF_BYPOSITION) & MF_POPUP) == 0) DeleteMenu(hmenu, (uint)(n - 1), MF_BYPOSITION);
  }

  /** The hidden window the menu belongs to; it passes the menu's messages to Windows' menu (sub-menus, pictures). */
  class Host : Form {
    public Host() { ShowInTaskbar = false; FormBorderStyle = FormBorderStyle.None; Size = new System.Drawing.Size(1, 1); StartPosition = FormStartPosition.Manual; Location = new System.Drawing.Point(-32000, -32000); Opacity = 0; }
    protected override void WndProc(ref Message m) {
      const int WM_INITMENUPOPUP = 0x117, WM_DRAWITEM = 0x2B, WM_MEASUREITEM = 0x2C, WM_MENUCHAR = 0x120;
      if (menu != null && (m.Msg == WM_INITMENUPOPUP || m.Msg == WM_DRAWITEM || m.Msg == WM_MEASUREITEM || m.Msg == WM_MENUCHAR)) {
        var cm3 = menu as IContextMenu3; var cm2 = menu as IContextMenu2;
        IntPtr r = IntPtr.Zero;
        if (cm3 != null) cm3.HandleMenuMsg2((uint)m.Msg, m.WParam, m.LParam, out r);
        else if (cm2 != null) cm2.HandleMenuMsg((uint)m.Msg, m.WParam, m.LParam);
        // A sub-menu as Windows fills it: its risky commands are taken out too.
        if (m.Msg == WM_INITMENUPOPUP) Tidy(m.WParam);
        m.Result = m.Msg == WM_MENUCHAR ? r : IntPtr.Zero;
        if (m.Msg != WM_INITMENUPOPUP) return;
      }
      base.WndProc(ref m);
    }
  }

  /** True while a visible window of this program (other than the hidden one) is open. */
  static bool OwnWindowOpen(IntPtr except) {
    uint me = (uint)System.Diagnostics.Process.GetCurrentProcess().Id;
    bool open = false;
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == me && h != except && IsWindowVisible(h)) { open = true; return false; } return true; }, IntPtr.Zero);
    return open;
  }

  /** Stays while a window it opened is there (Properties, an app's dialog); goes when none has been open for 3 s. */
  static void StayForWindows(Form host, int firstWaitMs) {
    int quiet = 0, waited = 0; bool seen = false;
    var t = new Timer { Interval = 500 };
    t.Tick += (s, e) => {
      waited += 500;
      if (OwnWindowOpen(host.Handle)) { seen = true; quiet = 0; return; }
      quiet += 500;
      if ((seen && quiet >= 3000) || (!seen && waited >= firstWaitMs)) { t.Stop(); host.Close(); }
    };
    host.Shown += (s, e) => t.Start();
    Application.Run(host);
  }

  [STAThread]
  static int Main(string[] args) {
    if (args.Length < 1) return 2;
    string cmd = args[0];
    try {
      // A check only (nothing shown or run): File Explorer's menu items before and after the risky ones are taken out.
      if (cmd == "menulist" && args.Length >= 3) {
        bool more = args[1] == "1";
        string[] files = new string[args.Length - 2]; Array.Copy(args, 2, files, 0, files.Length);
        menu = Bind(Items(files), BHID_SFUIObject, IID_IContextMenu) as IContextMenu;
        if (menu == null) return 4;
        IntPtr hm = CreatePopupMenu();
        menu.QueryContextMenu(hm, 0, ID_FIRST, ID_LAST, CMF_NORMAL | (more ? CMF_EXTENDEDVERBS : 0));
        Func<string> labels = () => {
          var all = new List<string>();
          for (int i = 0; i < GetMenuItemCount(hm); i++) {
            uint st = GetMenuState(hm, (uint)i, MF_BYPOSITION);
            if ((st & MF_SEPARATOR) != 0 && (st & MF_POPUP) == 0) { all.Add("—"); continue; }
            var t = new StringBuilder(256); GetMenuString(hm, (uint)i, t, 256, MF_BYPOSITION);
            all.Add(t.ToString().Replace("&", "") + (GetSubMenu(hm, i) != IntPtr.Zero ? " ▸" : ""));
          }
          return string.Join(" | ", all.ToArray());
        };
        Console.Out.WriteLine("BEFORE: " + labels());
        Tidy(hm);
        Console.Out.WriteLine("AFTER:  " + labels());
        DestroyMenu(hm);
        return 0;
      }
      if (cmd == "assoc" && args.Length >= 2) {
        var list = Handlers(args[1]);
        var sb = new StringBuilder("[");
        for (int i = 0; i < list.Count; i++) {
          string name; if (list[i].GetUIName(out name) != 0 || string.IsNullOrEmpty(name)) name = "App " + (i + 1);
          if (sb.Length > 1) sb.Append(',');
          sb.Append("{\"i\":").Append(i).Append(",\"name\":").Append(Json(name)).Append('}');
        }
        Console.Out.Write(sb.Append(']').ToString());
        return 0;
      }
      if (cmd == "openwith" && args.Length >= 3) {
        int i = int.Parse(args[1]);
        string[] files = new string[args.Length - 2]; Array.Copy(args, 2, files, 0, files.Length);
        var list = Handlers(files[0]);
        if (i < 0 || i >= list.Count) return 3;
        var data = Bind(Items(files), BHID_DataObject, IID_IDataObject) as ComDataObject;
        if (data == null) return 4;
        return list[i].Invoke(data) == 0 ? 0 : 5;
      }
      if (cmd == "copy" && args.Length >= 2) {
        var paths = new StringCollection();
        for (int i = 1; i < args.Length; i++) if (File.Exists(args[i]) || Directory.Exists(args[i])) paths.Add(Path.GetFullPath(args[i]));
        if (paths.Count == 0) return 4;
        var d = new DataObject();
        d.SetFileDropList(paths);
        // Pasted as a copy (never moved).
        d.SetData("Preferred DropEffect", new MemoryStream(BitConverter.GetBytes(1)));
        Clipboard.SetDataObject(d, true, 5, 100);
        return 0;
      }
      if (cmd == "props" && args.Length >= 2) {
        string[] files = new string[args.Length - 1]; Array.Copy(args, 1, files, 0, files.Length);
        var data = Bind(Items(files), BHID_DataObject, IID_IDataObject) as ComDataObject;
        if (data == null) return 4;
        var host = new Host();
        host.Shown += (s, e) => SHMultiFileProperties(data, 0);
        StayForWindows(host, 8000);
        return 0;
      }
      if (cmd == "menu" && args.Length >= 5) {
        int x = int.Parse(args[1]), y = int.Parse(args[2]); bool more = args[3] == "1";
        string[] files = new string[args.Length - 4]; Array.Copy(args, 4, files, 0, files.Length);
        menu = Bind(Items(files), BHID_SFUIObject, IID_IContextMenu) as IContextMenu;
        if (menu == null) return 4;
        var host = new Host();
        bool chose = false;
        host.Shown += (s, e) => {
          IntPtr hm = CreatePopupMenu();
          menu.QueryContextMenu(hm, 0, ID_FIRST, ID_LAST, CMF_NORMAL | (more ? CMF_EXTENDEDVERBS : 0));
          Tidy(hm);
          SetForegroundWindow(host.Handle);
          int id = TrackPopupMenuEx(hm, TPM_RETURNCMD | TPM_RIGHTBUTTON, x, y, host.Handle, IntPtr.Zero);
          PostMessage(host.Handle, 0, IntPtr.Zero, IntPtr.Zero);
          if (id >= ID_FIRST) {
            chose = true;
            var ci = new CMINVOKECOMMANDINFOEX();
            ci.cbSize = Marshal.SizeOf(typeof(CMINVOKECOMMANDINFOEX));
            ci.fMask = CMIC_MASK_UNICODE | CMIC_MASK_PTINVOKE;
            ci.hwnd = host.Handle; ci.lpVerb = (IntPtr)(id - ID_FIRST); ci.lpVerbW = (IntPtr)(id - ID_FIRST);
            ci.nShow = 1; ci.ptInvoke = new POINT { x = x, y = y };
            menu.InvokeCommand(ref ci);
          }
          DestroyMenu(hm);
          if (!chose) host.Close();
        };
        StayForWindows(host, 8000);
        return 0;
      }
    } catch (Exception) { return 9; }
    return 2;
  }
}
