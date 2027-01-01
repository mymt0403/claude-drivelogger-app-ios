# Android 版と同じ印を、Flutter に付属する Material Icons（CC BY 4.0）から取り出す。
# 使い方：powershell -ExecutionPolicy Bypass -File tool\make_icons.ps1
# 番号は Flutter の icons.dart の値。印を増やす時は、ここに加えて実行し直す。
param([string]$Font = 'E:\tools\flutter\bin\cache\artifacts\material_fonts\materialicons-regular.otf')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore, WindowsBase

$icons = [ordered]@{
  arrow_upward = 0xe0a0
  arrow_downward = 0xe097
  backup = 0xe0c6
  call_split = 0xe12d
  checklist = 0xe15b
  chevron_left = 0xe15e
  chevron_right = 0xe15f
  close = 0xe16a
  content_cut = 0xe191
  date_range = 0xe1b6
  delete = 0xe1b9
  delete_forever = 0xe1ba
  directions_car = 0xe1d7
  directions_car_outlined = 0xefc6
  expand_less = 0xe245
  expand_more = 0xe246
  fiber_manual_record = 0xe265
  fullscreen = 0xe2cb
  fullscreen_exit = 0xe2cc
  list = 0xe384
  map = 0xe3c8
  merge = 0xf053b
  my_location = 0xe418
  open_in_new = 0xe45c
  palette = 0xe46b
  pause = 0xe47c
  play_arrow = 0xe4cb
  replay = 0xe523
  restore = 0xe534
  schedule = 0xe556
  search = 0xe567
  select_all = 0xe56e
  settings = 0xe57f
  share = 0xe593
  show_chart = 0xe59f
  stop = 0xe606
  two_wheeler = 0xe689
  undo = 0xe68c
}
$face = New-Object Windows.Media.GlyphTypeface (New-Object Uri $Font)
$culture = [Globalization.CultureInfo]::InvariantCulture
$lines = foreach ($name in $icons.Keys) {
  $shape = $face.GetGlyphOutline($face.CharacterToGlyphMap[$icons[$name]], 24, 24)
  # 文字の下端を 0 とする座標を、24×24 の枠の左上からの座標に直す。
  $b = $shape.Bounds
  if ($b.Left -lt -0.01 -or $b.Right -gt 24.01 -or $b.Top -lt -24.01 -or $b.Bottom -gt 0.01) { throw "枠からはみ出す: $name $b" }
  $flat = [Windows.Media.PathGeometry]::CreateFromGeometry($shape)
  $path = $flat.ToString($culture) -replace '^F1', ''
  if ($path -cmatch '[^MLCQz0-9E., -]') { throw "縦横の組でない命令がある: $name" }
  $script:n = 0
  $path = [regex]::Replace($path, '-?\d+(\.\d+)?(E-?\d+)?', { param($m) [Math]::Round([double]::Parse($m.Value, $culture) + 24 * ($script:n++ % 2), 2).ToString($culture) })
  "  ${name}:`n    '$path',"
}
$head = @"
/**
 * ボタンなどの印。24×24 の枠に描く。
 * Google の Material Icons（CC BY 4.0。出典は設定の「出典」に示す）から tool/make_icons.ps1 で作る。手で直さない。
 */
export const icons = {
"@
$text = ($head + "`n" + ($lines -join "`n") + "`n} as const;`nexport type IconName = keyof typeof icons;`n") -replace "`r", ''
[IO.File]::WriteAllText((Join-Path $PSScriptRoot '..\src\common\icons.ts'), $text, (New-Object Text.UTF8Encoding $false))

# 下のタブは iOS 標準の部品で、印を画像で受け取る。色は iOS が付けるため、形だけを黒で描く。
$tabs = Join-Path $PSScriptRoot '..\assets\tabs'
[void](New-Item -ItemType Directory -Force $tabs)
foreach ($name in 'directions_car', 'list', 'settings') {
  $shape = $face.GetGlyphOutline($face.CharacterToGlyphMap[$icons[$name]], 24, 24)
  foreach ($times in 1, 2, 3) {
    $visual = New-Object Windows.Media.DrawingVisual
    $draw = $visual.RenderOpen()
    $draw.PushTransform((New-Object Windows.Media.MatrixTransform $times, 0, 0, $times, 0, (24 * $times)))
    $draw.DrawGeometry([Windows.Media.Brushes]::Black, $null, $shape)
    $draw.Close()
    $image = New-Object Windows.Media.Imaging.RenderTargetBitmap (24 * $times), (24 * $times), 96, 96, ([Windows.Media.PixelFormats]::Pbgra32)
    $image.Render($visual)
    $png = New-Object Windows.Media.Imaging.PngBitmapEncoder
    $png.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($image))
    $suffix = if ($times -eq 1) { '' } else { "@${times}x" }
    $file = [IO.File]::Create((Join-Path $tabs "$name$suffix.png"))
    try { $png.Save($file) } finally { $file.Dispose() }
  }
}
