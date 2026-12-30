# Lets the person pick image files, copies them into a folder of the mod, and answers as JSON with the name of each copy
# and a small preview of it.
param([string]$Folder)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, PresentationCore, WindowsBase

# Before the first window, else Windows blurs the dialog on a scaled screen.
$null = (Add-Type -Name Screen -Namespace Native -PassThru -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();')::SetProcessDPIAware()
# The owner is on top, else the dialog opens behind the app.
$owner = New-Object Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }
$dialog = New-Object Windows.Forms.OpenFileDialog -Property @{
  Title = 'Add images to the card'; Multiselect = $true
  Filter = 'Images|*.png;*.jpg;*.jpeg;*.gif;*.bmp;*.webp;*.tif;*.tiff'
}
if ($dialog.ShowDialog($owner) -ne 'OK') { '{"isCanceled":true}'; exit }

$W = 108; $H = 72 # a picture is cut to this shape in its preview
# shortcut: a phone photo that is only marked as turned lies on its side in the preview, read its orientation if that comes up.
function Get-Preview([string]$Path) {
  $stream = [IO.File]::OpenRead($Path)
  try { $frame = [Windows.Media.Imaging.BitmapFrame]::Create($stream, 'None', 'OnLoad') } finally { $stream.Dispose() }
  $scale = [Math]::Max($W / $frame.PixelWidth, $H / $frame.PixelHeight)
  $scaled = New-Object Windows.Media.Imaging.TransformedBitmap $frame, (New-Object Windows.Media.ScaleTransform $scale, $scale)
  $width = $scaled.PixelWidth; $height = $scaled.PixelHeight
  $visual = New-Object Windows.Media.DrawingVisual
  $drawing = $visual.RenderOpen()
  $drawing.DrawRectangle([Windows.Media.Brushes]::Gray, $null, (New-Object Windows.Rect 0, 0, $W, $H))
  $drawing.DrawImage($scaled, (New-Object Windows.Rect (($W - $width) / 2), (($H - $height) / 2), $width, $height))
  $drawing.Close()
  $small = New-Object Windows.Media.Imaging.RenderTargetBitmap $W, $H, 96, 96, ([Windows.Media.PixelFormats]::Pbgra32)
  $small.Render($visual)
  $encoder = New-Object Windows.Media.Imaging.JpegBitmapEncoder -Property @{ QualityLevel = 65 }
  $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($small))
  $out = New-Object IO.MemoryStream
  $encoder.Save($out)
  [Convert]::ToBase64String($out.ToArray())
}

$null = New-Item -ItemType Directory -Force -Path $Folder
$images = @(); $skipped = 0
foreach ($source in $dialog.FileNames) {
  $name = [guid]::NewGuid().ToString('N') + [IO.Path]::GetExtension($source).ToLower()
  $copy = Join-Path $Folder $name
  try {
    [IO.File]::Copy($source, $copy)
    $images += @{ file = $name; preview = Get-Preview $copy }
  } catch {
    if (Test-Path -LiteralPath $copy) { Remove-Item -LiteralPath $copy -Force }
    $skipped++
  }
}
@{ images = $images; skipped = $skipped } | ConvertTo-Json -Compress -Depth 4
