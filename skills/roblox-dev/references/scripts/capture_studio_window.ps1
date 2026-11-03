param([string]$Title, [string]$Out, [int]$Count = 1, [double]$Every = 2.0, [switch]$Raise)
# Captures one Roblox Studio window (title contains $Title) to $Out\g_NNN.jpg with PrintWindow,
# so windows on top of it don't end up in the picture. times.txt gets "NNN <unix ms>" per frame:
# match frames to game events logged with DateTime.now().UnixTimestampMillis.
# A covered Studio window stops rendering and every frame repeats the last one. -Raise puts it on
# top without focusing it; ask the owner first and put the window back afterwards (if Windows
# maximized it, ShowWindow(h, 4) before SetWindowPos restores the old size).
# Example: powershell -File capture_studio_window.ps1 -Title "My Game" -Out C:\tmp\shots -Count 120 -Every 0.5 -Raise
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class Win {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint f);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  public static IntPtr Find(string part) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(512); GetWindowText(h, sb, 512); var t = sb.ToString();
      if (t.Contains(part) && t.Contains("Roblox Studio")) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
"@
[Win]::SetProcessDPIAware() | Out-Null
$h = [Win]::Find($Title)
if ($h -eq [IntPtr]::Zero) { Write-Output "window not found: $Title"; exit 1 }
if ($Raise) {
    $flags = 0x0001 -bor 0x0002 -bor 0x0010 -bor 0x0040 # NOSIZE | NOMOVE | NOACTIVATE | SHOWWINDOW
    [Win]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, $flags) | Out-Null # topmost
    [Win]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, $flags) | Out-Null # normal again, still on top
}
New-Item -ItemType Directory -Force $Out | Out-Null
for ($i = 0; $i -lt $Count; $i++) {
    $r = New-Object Win+RECT
    [Win]::GetWindowRect($h, [ref]$r) | Out-Null
    $bmp = New-Object System.Drawing.Bitmap ($r.R - $r.L), ($r.B - $r.T)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $hdc = $g.GetHdc()
    [Win]::PrintWindow($h, $hdc, 2) | Out-Null # PW_RENDERFULLCONTENT
    $g.ReleaseHdc($hdc)
    $bmp.Save((Join-Path $Out ("g_{0:D3}.jpg" -f $i)), [System.Drawing.Imaging.ImageFormat]::Jpeg)
    $g.Dispose(); $bmp.Dispose()
    Add-Content (Join-Path $Out "times.txt") ("{0:D3} {1}" -f $i, [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    if ($i -lt $Count - 1) { Start-Sleep -Milliseconds ([int]($Every * 1000)) }
}
Write-Output "ok $Count frames"
