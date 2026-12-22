# Makes server.ico (2026-11-13): StormAmp's icon with a server badge in its corner, for the server's tray app
# (StormAmp.exe), so it isn't mistaken for the player (StormAmp Player, windows\StormAmpPlayer: the plain icon).
# Run with Windows PowerShell:  powershell -NoProfile -ExecutionPolicy Bypass -File tools\tray\make_server_icon.ps1
Add-Type -AssemblyName System.Drawing
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = Join-Path $dir "playlists.ico"
$out = Join-Path $dir "server.ico"
$sizes = 16, 20, 24, 32, 48, 256

function Round-Rect($g, $brush, $pen, [single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = 2 * $r
  $p.AddArc($x, $y, $d, $d, 180, 90); $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90); $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90); $p.CloseFigure()
  if ($brush) { $g.FillPath($brush, $p) }
  if ($pen) { $g.DrawPath($pen, $p) }
}

$pngs = @()
foreach ($s in $sizes) {
  $ico = New-Object System.Drawing.Icon($src, $s, $s)
  $bmp = New-Object System.Drawing.Bitmap($s, $s, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = "AntiAlias"; $g.InterpolationMode = "HighQualityBicubic"; $g.PixelOffsetMode = "HighQuality"
  # (the icon's own picture at that size: its PNG one for 256, which Icon would otherwise scale up from 48)
  $ib = $null
  $raw = [System.IO.File]::ReadAllBytes($src)
  for ($i = 0; $i -lt [BitConverter]::ToUInt16($raw, 4); $i++) {
    $e = 6 + 16 * $i; $ew = if ($raw[$e] -eq 0) { 256 } else { $raw[$e] }
    $len = [BitConverter]::ToUInt32($raw, $e + 8); $at = [BitConverter]::ToUInt32($raw, $e + 12)
    if ($ew -eq $s -and $raw[$at] -eq 0x89) { $ib = [System.Drawing.Image]::FromStream((New-Object System.IO.MemoryStream($raw, $at, $len))) }
  }
  if (!$ib) { $ib = $ico.ToBitmap() }
  $g.DrawImage($ib, (New-Object System.Drawing.Rectangle(0, 0, $s, $s))); $ib.Dispose()
  # the badge: a two-unit server rack, bottom right, with a light edge so it shows on any background
  $bw = [single][Math]::Max(9, [Math]::Round($s * 0.56)); $bh = [single][Math]::Round($bw * 0.86)
  $x = [single]($s - $bw); $y = [single]($s - $bh)
  $edge = [single][Math]::Max(1, $s / 24)
  $r = [single][Math]::Max(1.5, $bw * 0.16)
  $dark = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 24, 26, 32))
  $white = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 245, 245, 245), $edge)
  Round-Rect $g $dark $white ($x + $edge / 2) ($y + $edge / 2) ($bw - $edge) ($bh - $edge) $r
  $unitH = ($bh - 3 * $edge) / 2 - $edge
  $gold = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 245, 166, 35))
  $grey = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 150, 156, 168))
  for ($k = 0; $k -lt 2; $k++) {
    $uy = $y + 2 * $edge + $k * ($unitH + $edge * 1.5)
    $ux = $x + 2.2 * $edge; $uw = $bw - 4.4 * $edge
    $g.FillRectangle($grey, $ux, $uy, $uw, [single][Math]::Max(1, $unitH * 0.9))
    $led = [single][Math]::Max(1, $unitH * 0.55)
    $g.FillEllipse($gold, $ux + $uw - $led * 1.6, $uy + ($unitH * 0.9 - $led) / 2, $led, $led)
  }
  $g.Dispose()
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $pngs += , $ms.ToArray()
  $bmp.Dispose(); $ico.Dispose()
}

# the .ico: each size as a PNG (Windows Vista and later read them)
$fs = [System.IO.File]::Create($out)
$w = New-Object System.IO.BinaryWriter($fs)
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
$off = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $s = $sizes[$i]; $b = if ($s -ge 256) { 0 } else { $s }
  $w.Write([byte]$b); $w.Write([byte]$b); $w.Write([byte]0); $w.Write([byte]0)
  $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$pngs[$i].Length); $w.Write([uint32]$off)
  $off += $pngs[$i].Length
}
foreach ($p in $pngs) { $w.Write($p) }
$w.Close()
"wrote $out"
