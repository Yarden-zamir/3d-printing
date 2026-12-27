# The newest job that Bambu Studio shows for Carl, read from its window on Windows. No clicks, no printer or account
# access. The same answer as tools/studio-job.swift gives on a Mac.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tools/studio-job.ps1   (Windows PowerShell 5, for its OCR)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
function Stop-With($why) { @{ error = $why } | ConvertTo-Json -Compress; exit 1 }
Add-Type -AssemblyName System.Drawing, System.Runtime.WindowsRuntime
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Win {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
}
'@
[void][Win]::SetProcessDPIAware()
$studio = Get-Process | Where-Object { $_.ProcessName -match '^bambu-?studio$' -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $studio) { Stop-With 'Bambu Studio has no window' }
$window = $studio.MainWindowHandle
if ([Win]::IsIconic($window)) { Stop-With 'The Studio window is minimized' }
$r = New-Object Win+Rect
[void][Win]::GetWindowRect($window, [ref]$r)
$image = New-Object Drawing.Bitmap ($r.R - $r.L), ($r.B - $r.T)
$g = [Drawing.Graphics]::FromImage($image)
$dc = $g.GetHdc()
$drawn = [Win]::PrintWindow($window, $dc, 2) # 2: also what the graphics card draws
$g.ReleaseHdc($dc); $g.Dispose()
if (-not $drawn) { Stop-With 'The window could not be captured' }
$file = Join-Path $env:TEMP 'studio-job.png'
$image.Save($file, [Drawing.Imaging.ImageFormat]::Png)
$width = $image.Width; $image.Dispose()
try {
  [void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
  [void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  [void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
  [void][Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
  $asTask = [WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  } | Select-Object -First 1
  function Wait-For($operation, $type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation)); [void]$task.Wait(-1); $task.Result
  }
  $stored = Wait-For ([Windows.Storage.StorageFile]::GetFileFromPathAsync($file)) ([Windows.Storage.StorageFile])
  $stream = Wait-For ($stored.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $decoder = Wait-For ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Wait-For ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'en-US'))
  if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
  if (-not $engine) { Stop-With 'Windows has no English text recognition installed' }
  $found = (Wait-For ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])).Lines | ForEach-Object {
    $box = @($_.Words | ForEach-Object { $_ })[0].BoundingRect
    [pscustomobject]@{ Text = $_.Text; X = $box.X; Y = $box.Y }
  }
  $stream.Dispose()
} finally { Remove-Item $file -ErrorAction SilentlyContinue }
$head = $found | Where-Object Text -match 'Printing Progress' | Select-Object -First 1
if (-not $head) { Stop-With 'Studio is not on Device > Status' }
# Everything below the heading and in its column, from top to bottom.
$below = @($found | Where-Object { $_.Y -gt $head.Y + 8 -and $_.X -ge $head.X - $width * 0.01 -and $_.X -lt $width * 0.66 } | Sort-Object Y | ForEach-Object Text)
$state = 'Finished', 'Printing', 'Paused', 'Failed', 'Canceled', 'Idle' | Where-Object { $word = $_; $below | Where-Object { $_ -match $word } } | Select-Object -First 1
$figure = '^[-–\d.,\s]*(\d+h)?\s*(\d+min)?\s*(\d+s)?$|^[\d.,]+\s*g$|min$|^Layer'
$title = $below | Where-Object { $_.Length -gt 3 -and $_ -match '\p{L}' -and $_ -notmatch $figure } | Select-Object -First 1
[ordered]@{ lines = @($below | Select-Object -First 8); state = "$state"; title = "$title" } | ConvertTo-Json -Compress
