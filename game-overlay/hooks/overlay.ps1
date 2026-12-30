# The overlay's window, one for all chats. Ctrl+Shift+Space opens it over what is in front, and the same keys go back.
# It talks with the mod through the files in OVERLAY_DATA, listed in register.ts.
$ErrorActionPreference = 'Stop'
# The mod starts anew after an update, which ends what it runs, so the window goes on in a process of its own.
if (-not $env:OVERLAY_OWN) {
  $env:OVERLAY_OWN = 1
  Start-Process powershell.exe -WindowStyle Hidden -ArgumentList "-NoProfile -STA -ExecutionPolicy Bypass -File `"$PSCommandPath`""
  exit
}
$mutex = New-Object Threading.Mutex $false, "Local\ClaudeOverlay$env:OVERLAY_TEST"
try { $isFirst = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $isFirst = $true }
if (-not $isFirst) { exit }
$parts = "$PSScriptRoot\parts"; $env:PATH = "$parts;$env:PATH" # where the loader is looked for
Add-Type -Path "$parts\Microsoft.Web.WebView2.Core.dll"
Add-Type -ReferencedAssemblies System.Core, System.Windows.Forms, System.Drawing, "$parts\Microsoft.Web.WebView2.Core.dll" -TypeDefinition @'
using System; using System.Diagnostics; using System.Drawing; using System.IO; using System.Linq; using System.Runtime.InteropServices; using System.Text; using System.Text.RegularExpressions; using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
class Dim : Form {
  public Dim() { Text = "Claude overlay background"; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; BackColor = Color.Black; Opacity = 0.62; }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000088; return p; } } // no focus, not in Alt+Tab, on top
  protected override void WndProc(ref Message m) { if (m.Msg == 0x21) { m.Result = new IntPtr(3); return; } base.WndProc(ref m); }
}
public class Own : Form {
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr w, int id, uint mod, uint key);
  [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr w, int id);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr w);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint id);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder name, int length);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint own, uint other, bool isOn);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("gdi32.dll")] static extern IntPtr CreateRoundRectRgn(int l, int t, int r, int b, int w, int h);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
  public struct Letter { public IntPtr Kind; public int Size; public IntPtr Text; }
  const int MODS = 2 | 4, KEY = 0x20; const string TITLE = "Claude overlay"; // the title is how a popup finds the window
  // The chats a popup told of that nobody has looked at yet, the newest last, each with how long the keys go there.
  readonly System.Collections.Generic.List<Tuple<string, DateTime>> calls = new System.Collections.Generic.List<Tuple<string, DateTime>>(); IntPtr last;
  readonly Dim dim = new Dim(); readonly Timer watch = new Timer { Interval = 100 }; readonly string data, version; const int GONE = 45;
  CoreWebView2Controller seat; CoreWebView2 web; IntPtr before, dialog; bool isOpen, hadFocus, isReady, hasKeys, isLate; string chosen = "", leader = ""; int sent, tries; DateTime beat; long opened; readonly System.Collections.Generic.Dictionary<string, DateTime> told = new System.Collections.Generic.Dictionary<string, DateTime>();

  public Own(string page, string data, string version) {
    SetProcessDPIAware(); this.data = data; this.version = version;
    Text = TITLE + Environment.GetEnvironmentVariable("OVERLAY_TEST"); FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; TopMost = true;
    BackColor = Color.FromArgb(31, 31, 30); Bounds = Screen.PrimaryScreen.Bounds; Region = new Region(new Rectangle(0, 0, 1, 1));
    dim.Click += delegate { CloseIt("click beside it", true); };
    watch.Tick += delegate { if (DateTime.UtcNow >= beat) { beat = DateTime.UtcNow.AddSeconds(10); isLate = true; Beat(); } Watch(); };
    var handle = Handle; Tell(); Beat(); Start(page, Path.Combine(data, "web")); watch.Start();
  }
  // Every ten seconds: says that it is there, and ends when an update wants another version or no chat is left.
  void Beat() {
    try {
      if (File.ReadAllText(Path.Combine(data, "version")) != version || Leader() == "") { Say("no longer needed"); Application.Exit(); return; }
      if (!hasKeys) { hasKeys = RegisterHotKey(Handle, 1, 0x4000 | MODS, KEY); Say(hasKeys ? "keys ready" : "keys taken by another program"); }
      File.WriteAllText(Path.Combine(data, "window"), version);
    } catch (IOException) { } // written by a chat just now
  }
  // The chat that said last that it is there.
  string Leader() {
    var all = Directory.CreateDirectory(Path.Combine(data, "here")).GetFiles().OrderByDescending(one => one.LastWriteTimeUtc).ToList();
    foreach (var gone in all.Where(one => (DateTime.UtcNow - one.LastWriteTimeUtc).TotalSeconds > GONE)) try { gone.Delete(); } catch (IOException) { }
    return all.Count > 0 && all[0].Exists && File.Exists(all[0].FullName) ? all[0].Name : "";
  }
  static bool IsChat(string id) { return Regex.IsMatch(id, "^local_[0-9A-Za-z-]+$"); } // becomes part of a path and a link
  void Put(string path, string text) {
    path = Path.Combine(data, path); Directory.CreateDirectory(Path.GetDirectoryName(path));
    File.WriteAllText(path + ".new", text, new UTF8Encoding(false)); File.Delete(path); File.Move(path + ".new", path); // whole or not at all
  }
  void Tell() {
    if (isOpen) leader = Leader();
    try { Put("open.json", "{\"isOpen\":" + (isOpen ? "true" : "false") + ",\"chosen\":\"" + chosen + "\",\"opened\":\"" + opened + "\",\"leader\":\"" + leader + "\"}"); } catch (IOException) { }
  }
  void Pass(string kind, string path) {
    try {
      path = Path.Combine(data, path); var at = File.GetLastWriteTimeUtc(path); DateTime before;
      if (!isReady || !File.Exists(path) || told.TryGetValue(kind, out before) && before == at) return;
      web.PostWebMessageAsString(kind + "\n" + File.ReadAllText(path)); told[kind] = at;
    } catch (IOException) { } // written just now, the next look finds it
  }
  void PassDrawn() {
    try { foreach (var path in Directory.GetFiles(Path.Combine(data, "chats", chosen), "*.json")) Pass("drawn " + Path.GetFileName(path), path); } catch (DirectoryNotFoundException) { }
  }
  void Hear(string text) {
    var words = text.Split(new[] { '\n' }, 2); var at = words[0].IndexOf(' '); var verb = at < 0 ? words[0] : words[0].Substring(0, at); var rest = at < 0 ? "" : words[0].Substring(at + 1);
    if (verb == "close") CloseIt("Escape", true);
    else if (verb == "pieces") Cut(rest);
    else if (!IsChat(rest)) return;
    else if (verb == "choose") { chosen = rest; calls.RemoveAll(one => one.Item1 == rest); foreach (var kind in told.Keys.Where(one => one != "list").ToList()) told.Remove(kind); Tell(); }
    else if (verb == "send" && words.Length == 2) Put("inbox/" + rest + "/" + DateTime.UtcNow.Ticks + "-" + (++sent).ToString("D9") + ".json", words[1]); // in the order they came
    else if (verb == "show") { CloseIt("opening the chat in Claude", false); Process.Start("claude://claude.ai/epitaxy/" + rest); }
  }
  async void Start(string page, string own) {
    try {
      var room = await CoreWebView2Environment.CreateAsync(null, own, null);
      seat = await room.CreateCoreWebView2ControllerAsync(Handle); web = seat.CoreWebView2;
      seat.DefaultBackgroundColor = BackColor; Place();
      var set = web.Settings; set.AreDefaultContextMenusEnabled = false; set.AreDevToolsEnabled = false; set.IsStatusBarEnabled = false; set.IsZoomControlEnabled = false;
      web.NavigationStarting += (s, e) => { if (e.Uri != page) e.Cancel = true; }; // the page alone, whatever it holds later
      web.NewWindowRequested += (s, e) => { e.Handled = true; };
      web.WebMessageReceived += (s, e) => { try { Hear(e.TryGetWebMessageAsString()); } catch (Exception problem) { Say("not done: " + problem.Message); } };
      web.NavigationCompleted += (s, e) => { isReady = e.IsSuccess; Say("ready " + e.IsSuccess); told.Clear(); if (isOpen) Greet(); };
      web.Navigate(page);
    } catch (Exception e) { Say("failed: " + e); Application.Exit(); }
  }
  void Place() { if (seat != null) { seat.Bounds = ClientRectangle; seat.IsVisible = isOpen; } }
  protected override void OnResize(EventArgs e) { base.OnResize(e); Place(); }
  void Cut(string pieces) {
    var all = new Region(); all.MakeEmpty();
    foreach (var piece in pieces.Split(';')) {
      var n = Array.ConvertAll(piece.Split(','), int.Parse);
      var shape = CreateRoundRectRgn(n[0], n[1], n[0] + n[2] + 1, n[1] + n[3] + 1, n[4] * 2, n[4] * 2);
      using (var one = Region.FromHrgn(shape)) all.Union(one);
      DeleteObject(shape);
    }
    var old = Region; Region = all; if (old != null) old.Dispose();
  }
  void Say(string text) { File.AppendAllText(Path.Combine(data, "log.txt"), DateTime.Now.ToString("HH:mm:ss.fff ") + text + Environment.NewLine); }
  static string NameOf(IntPtr w) { uint id; GetWindowThreadProcessId(w, out id); try { return Process.GetProcessById((int)id).ProcessName; } catch { return "?"; } }
  protected override void SetVisibleCore(bool value) { base.SetVisibleCore(value && isOpen); }
  protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x88; return p; } }
  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x312) { if (isOpen) CloseIt("keys", true); else OpenIt(); return; }
    if (m.Msg == 0x4A) { m.Result = new IntPtr(Answer((Letter)m.GetLParam(typeof(Letter)))); return; }
    base.WndProc(ref m);
  }
  // A popup tells of a chat: that it ended, waits for the person, is to be shown, or only looks. The answer is in the popup's script.
  int Answer(Letter letter) {
    var words = (letter.Size > 0 && letter.Size < 400 ? Marshal.PtrToStringUni(letter.Text, letter.Size / 2) : "").Split(' '); var id = words.Length == 2 && IsChat(words[1]) ? words[1] : "";
    var state = !isOpen ? 0 : id != "" && id == chosen ? 2 : 1;
    if (id != "" && state != 2) {
      if (words[0] == "ended" || words[0] == "waits") { calls.RemoveAll(one => one.Item1 == id); calls.Add(Tuple.Create(id, words[0] == "waits" ? DateTime.MaxValue : DateTime.UtcNow.AddMinutes(5))); last = IntPtr.Zero; }
      if (words[0] == "show" && isOpen) BeginInvoke((Action)(() => { chosen = id; Greet(); })); // afterwards: the page cannot be told while the popup waits
    }
    return state | (hasKeys ? MODS << 8 | KEY << 16 : 0);
  }
  void Greet() { if (!isReady) return; if (chosen != "") web.PostWebMessageAsString("go\n\"" + chosen + "\""); web.PostWebMessageAsString("opened"); }
  void OpenIt() {
    var call = calls.LastOrDefault(one => one.Item2 > DateTime.UtcNow); if (call != null) { chosen = call.Item1; calls.Remove(call); }
    if (web != null) web.Resume();
    before = GetForegroundWindow(); int state; SHQueryUserNotificationState(out state);
    var area = Screen.FromHandle(before).Bounds;
    isOpen = true; watch.Interval = 15; hadFocus = false; dialog = IntPtr.Zero; opened = DateTime.UtcNow.Ticks;
    dim.Bounds = area; dim.Show(); Bounds = area; Visible = true; BringToFront();
    bool ok = SetForegroundWindow(Handle); Place();
    if (seat != null) seat.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
    Greet(); told.Clear(); Tell();
    Say("open over " + NameOf(before) + ", screen state " + state + " (3 = true fullscreen), focus " + ok);
  }
  void CloseIt(string why, bool goBack) {
    if (!isOpen) return;
    isOpen = false; watch.Interval = 100; bool ok = goBack && SetForegroundWindow(before);
    Visible = false; dim.Hide(); Place(); Tell();
    try { Directory.Delete(Path.Combine(data, "chats"), true); } catch (IOException) { } // what was said stays in no second place
    if (web != null) { var rest = web.TrySuspendAsync(); } // costs the game nothing while it is closed
    Say("closed by " + why + ", back to " + NameOf(before) + " " + ok);
  }
  void Watch() {
    if (!isOpen) { // someone who goes to Claude finds those chats there
      if (calls.Count == 0) return; var now = GetForegroundWindow(); if (now != last && NameOf(last = now) == "claude") calls.Clear();
      return;
    }
    if (isLate && !File.Exists(Path.Combine(data, "here", leader))) Tell();
    isLate = false;
    Pass("list", "list.json"); if (chosen != "") { Pass("chat", "chats/" + chosen + ".json"); Pass("commands", "chats/" + chosen + ".commands.json"); PassDrawn(); }
    var front = GetForegroundWindow();
    if (dialog != IntPtr.Zero) { // whatever comes to the front while it is open, it comes back, and after it the overlay
      if (front == dialog) tries = 0;
      else if (IsWindowVisible(dialog)) ToFront(dialog, front);
      else if (front != Handle && tries++ < 130) ToFront(Handle, front);
      else { dialog = IntPtr.Zero; if (seat != null) seat.MoveFocus(CoreWebView2MoveFocusReason.Programmatic); }
    } else if (front == Handle) hadFocus = true;
    else if (hadFocus && IsAsked(front)) dialog = front;
    else if (hadFocus && front != dim.Handle && IsWindowVisible(front)) CloseIt(NameOf(front) + " coming to the front", false);
  }
  // Windows lets only what is in front hand that on, so it is asked together with that.
  static void ToFront(IntPtr w, IntPtr front) {
    uint id, other = GetWindowThreadProcessId(front, out id), own = GetCurrentThreadId();
    AttachThreadInput(own, other, true); SetForegroundWindow(w); AttachThreadInput(own, other, false);
  }
  // A dialog of a program started since the overlay opened, such as one in which a mod asks for a file.
  bool IsAsked(IntPtr w) {
    var name = new StringBuilder(16); GetClassName(w, name, 16); if (name.ToString() != "#32770") return false;
    uint id; GetWindowThreadProcessId(w, out id); try { return Process.GetProcessById((int)id).StartTime.ToUniversalTime().Ticks > opened; } catch { return false; }
  }
  protected override void Dispose(bool all) { if (IsHandleCreated) UnregisterHotKey(Handle, 1); if (all) { dim.Dispose(); watch.Dispose(); } base.Dispose(all); }
}
'@
$page = ([Uri]"$PSScriptRoot\overlay.html").AbsoluteUri
$log = "$env:OVERLAY_DATA/log.txt"; if ((Test-Path $log) -and (Get-Item $log).Length -gt 200KB) { Remove-Item $log }
$own = New-Object Own $page, $env:OVERLAY_DATA.Replace('/', '\'), $env:OVERLAY_VERSION
try { [Windows.Forms.Application]::Run($own) } finally { $own.Dispose(); Remove-Item "$env:OVERLAY_DATA/window" -ErrorAction SilentlyContinue }
