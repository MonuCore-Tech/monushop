# Generate Windows artwork without external dependencies.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$dir = Join-Path $PSScriptRoot '../build'
function New-DraftArt([int]$w,[int]$h,[string]$kind) {
  $bmp=[Drawing.Bitmap]::new($w,$h)
  $g=[Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode='AntiAlias'
  $g.Clear([Drawing.ColorTranslator]::FromHtml('#121b20'))
  $teal=[Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#16e5cd'))
  $grid=[Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#213138'))
  if($kind -eq 'sidebar'){
    for($i=0;$i -lt $h;$i+=18){$g.DrawLine($grid,0,$i,$w,$i);$g.DrawLine($grid,$i,0,$i,$h)}
    $font=[Drawing.Font]::new('Segoe UI',19,[Drawing.FontStyle]::Bold,[Drawing.GraphicsUnit]::Pixel)
    $g.DrawString('MonuDraft',$font,[Drawing.Brushes]::White,21,148)
    $font.Dispose()
    $g.TranslateTransform(26,65)
    $scale=2.65
  } elseif($kind -eq 'header'){
    $g.Clear([Drawing.Color]::White)
    $g.TranslateTransform(53,8)
    $scale=1.65
  } else {
    $scale=$w/50
    $g.TranslateTransform([single](4*$scale),[single](11*$scale))
  }
  $g.ScaleTransform([single]$scale,[single]$scale)
  $g.FillPolygon($teal,[Drawing.Point[]]@([Drawing.Point]::new(0,26),[Drawing.Point]::new(13,2),[Drawing.Point]::new(27,26),[Drawing.Point]::new(20,26),[Drawing.Point]::new(13,14),[Drawing.Point]::new(7,26)))
  $g.FillPolygon($teal,[Drawing.Point[]]@([Drawing.Point]::new(21,12),[Drawing.Point]::new(28,2),[Drawing.Point]::new(42,26),[Drawing.Point]::new(35,26),[Drawing.Point]::new(28,13),[Drawing.Point]::new(24,18)))
  $g.Dispose(); $teal.Dispose(); $grid.Dispose()
  return $bmp
}
$png=[Drawing.Imaging.ImageFormat]::Png
$big=New-DraftArt 512 512 icon
$big.Save((Join-Path $dir 'icon.png'),$png)
$big.Dispose()
$sizes=16,24,32,48,64,128,256
$writer=[IO.BinaryWriter]::new([IO.File]::Create((Join-Path $dir 'icon.ico')))
$writer.Write([uint16]0);$writer.Write([uint16]1);$writer.Write([uint16]$sizes.Count)
$offset=6+16*$sizes.Count
$images=@()
foreach($size in $sizes){
  $pic=New-DraftArt $size $size icon
  $stream=[IO.MemoryStream]::new()
  $pic.Save($stream,$png)
  $bytes=$stream.ToArray()
  $images+=,$bytes
  $writer.Write([byte]($size%256));$writer.Write([byte]($size%256));$writer.Write([uint16]0)
  $writer.Write([uint16]1);$writer.Write([uint16]32)
  $writer.Write([int]$bytes.Length);$writer.Write([int]$offset)
  $offset+=$bytes.Length
  $pic.Dispose();$stream.Dispose()
}
foreach($bytes in $images){$writer.Write([byte[]]$bytes)}
$writer.Dispose()
foreach($kind in 'sidebar','header'){
  if($kind -eq 'sidebar'){$pic=New-DraftArt 164 314 sidebar;$file='installerSidebar.bmp'}
  else{$pic=New-DraftArt 150 57 header;$file='installerHeader.bmp'}
  $flat=$pic.Clone([Drawing.Rectangle]::new(0,0,$pic.Width,$pic.Height),[Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $flat.Save((Join-Path $dir $file),[Drawing.Imaging.ImageFormat]::Bmp)
  $flat.Dispose();$pic.Dispose()
}
