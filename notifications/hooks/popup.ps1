# A small window in a corner of the screen that takes no focus. What it says comes as JSON in NOTICE. It stays away while
# Claude is the window in front, and goes once Claude is, but for a preview. With the game overlay it shows the keys that open it.
$ErrorActionPreference = 'Stop'
$notice = $env:NOTICE | ConvertFrom-Json
# The mod starts anew right after a changed setting, which ends what it runs, so a preview goes on in a process of its own.
if ($notice.isPreview -and -not $env:NOTICE_OWN) {
  $env:NOTICE_OWN = 1
  Start-Process powershell.exe -WindowStyle Hidden -ArgumentList "-NoProfile -STA -ExecutionPolicy Bypass -File `"$PSCommandPath`""
  exit
}
Add-Type -AssemblyName PresentationFramework, System.Windows.Forms
Add-Type -Namespace Native -Name Window -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint id);
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr window, int index);
[DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr window, int index, int value);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string kind, string title);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr a, IntPtr b);
[DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr from, ref Letter letter, uint how, uint wait, out IntPtr answer);
public struct Letter { public IntPtr Kind; public int Size; public IntPtr Text; }
// Tells the overlay's window, if there is one. Its answer: 1 if it is open, 2 if it shows this chat, then its keys from bit 8 on.
public static int Tell(string text) {
  var window = FindWindow(null, "Claude overlay" + Environment.GetEnvironmentVariable("OVERLAY_TEST")); if (window == IntPtr.Zero) return 0;
  var letter = new Letter { Size = text.Length * 2, Text = Marshal.StringToHGlobalUni(text) }; IntPtr answer;
  try { return SendMessageTimeout(window, 0x4A, IntPtr.Zero, ref letter, 2, 500, out answer) == IntPtr.Zero ? 0 : answer.ToInt32(); } finally { Marshal.FreeHGlobal(letter.Text); }
}
public static void Soften(byte[] wave, double by) { // samples of 16 bits, after the header
  for (int at = 44; at + 1 < wave.Length; at += 2) {
    short sample = (short)(BitConverter.ToInt16(wave, at) * by);
    wave[at] = (byte)sample; wave[at + 1] = (byte)(sample >> 8);
  }
}
'@
function Test-Claude {
  $id = [uint32]0
  $null = [Native.Window]::GetWindowThreadProcessId([Native.Window]::GetForegroundWindow(), [ref]$id)
  (Get-Process -Id $id -ErrorAction SilentlyContinue).ProcessName -eq 'claude'
}
if (-not $notice.isPreview -and (Test-Claude)) { 'in front'; exit }
$chat = if ($notice.chat -and -not $notice.isPreview) { $notice.chat } else { '-' }
$overlay = [Native.Window]::Tell("$(if ($notice.isWaiting) { 'waits' } else { 'ended' }) $chat")
if (($overlay -band 255) -eq 2) { 'in front'; exit }
$mods = ($overlay -shr 8) -band 255; $key = $overlay -shr 16
$keys = @(if ($key) { if ($mods -band 2) { 'Ctrl' }; if ($mods -band 4) { 'Shift' }; if ($mods -band 1) { 'Alt' }; "$([Windows.Forms.Keys]$key)" -replace '^D(?=\d$)' }) # 1 is D1
$high = if ($keys) { 124 } else { 96 }

# Each window holds a place until it is gone, so the next one goes below or above it. A preview takes the place of the last one.
$name = if ($notice.isPreview) { 'Claude notification preview' } else { 'Claude notification' }
$place = $null
if ($notice.isPreview) {
  $place = 0
  $null = [Native.Window]::PostMessage([Native.Window]::FindWindow([NullString]::Value, $name), 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
} else { foreach ($at in 0..4) {
  $mutex = New-Object Threading.Mutex $false, "Local\ClaudeNotice$at"
  try { $isFree = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $isFree = $true }
  if ($isFree) { $place = $at; break }
} }
if ($null -eq $place) { 'no place'; exit }

$isLight = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' -ErrorAction SilentlyContinue).AppsUseLightTheme -eq 1
$back, $edge, $strong, $soft, $green = if ($isLight) { '#FFFFFF', '#1F000000', '#1A1A1A', '#6F6F6F', '#3F9A4B' } else { '#2B2B2A', '#24FFFFFF', '#F2F2F2', '#A0A0A0', '#62B56D' }
$back = $back.Insert(1, '{0:X2}' -f [int](2.55 * (100 - $notice.transparency))) # the card alone, so that the text stays easy to read
$sign, $color = if ($notice.isError) { 'M12,6.5 L12,13 M12,17 L12,17.1', '#D97757' } elseif ($notice.isWaiting) { 'M9,9.5 C9,5.5 15,5.5 15,9.5 C15,12 12,11.8 12,14 M12,17.4 L12,17.5', $(if ($isLight) { '#B7791F' } else { '#E3B341' }) } else { 'M7,12.5 L10.5,16 L17,8.5', $green }
[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
  Title="$name" WindowStyle="None" AllowsTransparency="True" Background="Transparent" ShowInTaskbar="False" ShowActivated="False"
  Topmost="True" ResizeMode="NoResize" Width="368" Height="$high" Opacity="0" FontFamily="Segoe UI Variable Text, Segoe UI" UseLayoutRounding="True">
  <Border x:Name="Card" Margin="12" CornerRadius="12" Background="$back" BorderBrush="$edge" BorderThickness="1" Cursor="Hand">
    <Border.Effect><DropShadowEffect BlurRadius="14" ShadowDepth="2" Opacity="0.35"/></Border.Effect>
    <Grid>
      <Grid.ColumnDefinitions><ColumnDefinition Width="54"/><ColumnDefinition/><ColumnDefinition Width="36"/></Grid.ColumnDefinitions>
      <Viewbox Width="26" Height="26"><Grid Width="24" Height="24"><Ellipse Fill="$color" Opacity="0.2"/><Path Data="$sign" Stroke="$color" StrokeThickness="2" StrokeStartLineCap="Round" StrokeEndLineCap="Round" StrokeLineJoin="Round"/></Grid></Viewbox>
      <StackPanel Grid.Column="1" VerticalAlignment="Center">
        <TextBlock x:Name="Main" Foreground="$strong" FontSize="13.5" FontWeight="SemiBold" TextWrapping="Wrap" TextTrimming="CharacterEllipsis" MaxHeight="38"/>
        <TextBlock x:Name="More" Foreground="$soft" FontSize="12" Margin="0,2,0,0" TextTrimming="CharacterEllipsis"/>
        <StackPanel x:Name="Keys" Orientation="Horizontal" Margin="0,6,0,0" Visibility="Collapsed"/>
      </StackPanel>
      <Border x:Name="Close" Grid.Column="2" Width="24" Height="24" CornerRadius="6" Background="Transparent" VerticalAlignment="Top" Margin="0,6,6,0" HorizontalAlignment="Right">
        <Path Data="M8,8 L16,16 M16,8 L8,16" Stroke="$soft" StrokeThickness="1.4" StrokeStartLineCap="Round" StrokeEndLineCap="Round"/>
      </Border>
    </Grid>
  </Border>
</Window>
"@
$window = [Windows.Markup.XamlReader]::Load((New-Object Xml.XmlNodeReader $xaml))
$window.FindName('Main').Text = $notice.title
$more = $window.FindName('More'); $more.Text = $notice.text
if (-not $notice.text) { $more.Visibility = 'Collapsed' }
# The keys, and while the overlay is open already what to do there.
$row = $window.FindName('Keys')
function Show-Keys($isOpen) {
  $row.Children.Clear(); $row.Visibility = 'Visible'
  $word = { param($text) New-Object Windows.Controls.TextBlock -Property @{ Text = $text; Foreground = $soft; FontSize = 12; VerticalAlignment = 'Center' } }
  if ($isOpen) { $null = $row.Children.Add((& $word $(if ($notice.isWaiting) { 'Click to answer' } else { 'Click to open' }))); return }
  foreach ($one in $keys) {
    $cap = New-Object Windows.Controls.Border -Property @{ CornerRadius = 4; BorderThickness = 1; BorderBrush = $edge; Background = '#1A898989'; Padding = '6,1,6,2'; Margin = '0,0,4,0' }
    $cap.Child = New-Object Windows.Controls.TextBlock -Property @{ Text = $one; Foreground = $strong; FontSize = 11 }; $null = $row.Children.Add($cap)
  }
  $end = & $word $(if ($notice.isWaiting) { 'to answer' } else { 'to open' }); $end.Margin = '4,0,0,0'; $null = $row.Children.Add($end)
}
$script:isOpen = ($overlay -band 255) -eq 1 -and -not $notice.isPreview
if ($keys) { Show-Keys $script:isOpen }

# The corner of the main screen, without the taskbar. The card has 12 of space around it in the window.
$area = [Windows.SystemParameters]::WorkArea
$window.Left = if ($notice.position -like '*left') { $area.Left + 4 } else { $area.Right - $window.Width - 4 }
$window.Top = if ($notice.position -like 'Bottom*') { $area.Bottom - $window.Height - 4 - ($high - 12) * $place } else { $area.Top + 36 + ($high - 12) * $place } # below the buttons of a window that fills the screen

function Start-Fade($to, $then) {
  $fade = New-Object Windows.Media.Animation.DoubleAnimation $to, (New-Object Windows.Duration ([TimeSpan]::FromMilliseconds(180)))
  if ($then) { $fade.Add_Completed($then) }
  $window.BeginAnimation([Windows.UIElement]::OpacityProperty, $fade)
}
$script:isLeaving = $false
function Hide-Notice { if (-not $script:isLeaving) { $script:isLeaving = $true; Start-Fade 0 { $window.Close() } } }

$window.Add_SourceInitialized({
  # Never in front of what the person types in, and not in Alt+Tab.
  $handle = (New-Object Windows.Interop.WindowInteropHelper $window).Handle
  $null = [Native.Window]::SetWindowLong($handle, -20, [Native.Window]::GetWindowLong($handle, -20) -bor 0x08000080)
})
$closer = $window.FindName('Close')
$closer.Add_MouseEnter({ $closer.Background = '#26898989' }); $closer.Add_MouseLeave({ $closer.Background = 'Transparent' })
$closer.Add_MouseLeftButtonUp({ $_.Handled = $true; Hide-Notice })
$script:answer = 'gone'
$window.FindName('Card').Add_MouseLeftButtonUp({ if (-not $script:isLeaving -and -not $_.Handled) { if ($chat -ne '-' -and ([Native.Window]::Tell("show $chat") -band 255)) {} elseif ($notice.link) { Start-Process $notice.link }; $script:answer = 'opened'; Hide-Notice } })

$script:left = [double]$notice.seconds
$timer = New-Object Windows.Threading.DispatcherTimer -Property @{ Interval = [TimeSpan]::FromMilliseconds(250) }
$timer.Add_Tick({
  if (-not $window.IsMouseOver) { $script:left -= 0.25 }
  $state = if ($chat -eq '-') { 0 } else { [Native.Window]::Tell("look $chat") -band 255 }
  if ($script:left -le 0 -or $state -eq 2 -or (-not $notice.isPreview -and (Test-Claude))) { Hide-Notice; return }
  if ($chat -eq '-' -or ($state -eq 1) -eq $script:isOpen) { return }
  $script:isOpen = $state -eq 1; if ($keys) { Show-Keys $script:isOpen }
  if ($script:isOpen) { $window.Topmost = $false; $window.Topmost = $true } # above what the overlay put over it
})
$window.Add_ContentRendered({ Start-Fade 1; $timer.Start() })
if ($notice.volume -gt 0) {
  try {
    $wave = [IO.File]::ReadAllBytes("$env:WINDIR\Media\Windows Notify System Generic.wav")
    [Native.Window]::Soften($wave, [Math]::Pow($notice.volume / 100, 1.5)) # half the height still sounds nearly as loud
    (New-Object Media.SoundPlayer ([IO.MemoryStream]::new($wave))).Play()
  } catch {} # none on this computer
}
$null = $window.ShowDialog()
$script:answer
