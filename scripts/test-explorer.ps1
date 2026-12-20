$ErrorActionPreference='Stop'
$setup=(Get-ChildItem dist\*.exe | Select-Object -First 1).FullName
Copy-Item $setup "$env:RUNNER_TEMP\Setup.exe"
$p=Start-Process -FilePath "$env:RUNNER_TEMP\Setup.exe" -WorkingDirectory $env:RUNNER_TEMP -ArgumentList '/S','/allusers',"/D=$env:RUNNER_TEMP\DraftTest" -Wait -PassThru
if($p.ExitCode -ne 0){
  Get-WinEvent -FilterHashtable @{Logname='Application';Id=1000} -MaxEvents 3 -ErrorAction SilentlyContinue | ForEach-Object {Write-Output $_.Message}
  throw "Installer $($p.ExitCode)"}
$provider=Get-Item 'Registry::HKEY_CLASSES_ROOT\.mdft\ShellEx\{E357FCCD-A995-4576-B01F-234630154E96}'
$dll=(Get-Item "Registry::HKEY_CLASSES_ROOT\CLSID\$($provider.GetValue(''))\InprocServer32").GetValue('')
Write-Output "Handler $dll"
if(!(Test-Path -LiteralPath $dll)){throw 'Missing provider'}
$class=[type]::GetTypeFromCLSID([guid]$provider.GetValue(''))
$instance=[Activator]::CreateInstance($class)
Write-Output "COM activated $instance"
[void][Runtime.InteropServices.Marshal]::ReleaseComObject($instance)
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
[ComImport,Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IImage {
 [PreserveSig] int GetImage(SIZE sz,uint flags,out IntPtr bitmap);
}
[StructLayout(LayoutKind.Sequential)] struct SIZE{public int x,y;}
public class ShellImage {
 [DllImport("shell32.dll",CharSet=CharSet.Unicode,PreserveSig=false)]
 static extern void SHCreateItemFromParsingName(string path,IntPtr ctx,ref Guid id,[MarshalAs(UnmanagedType.Interface)]out IImage image);
 [DllImport("gdi32.dll")]public static extern bool DeleteObject(IntPtr obj);
 public static IntPtr Get(string path,int size){
   IImage image;Guid id=typeof(IImage).GUID;
   SHCreateItemFromParsingName(path,IntPtr.Zero,ref id,out image);
   IntPtr h;int hr=image.GetImage(new SIZE{x=size,y=size},8,out h);
   Marshal.ReleaseComObject(image);
   Marshal.ThrowExceptionForHR(hr);return h;
 }
}
'@
$folder=(Resolve-Path explorer-test).Path
$files=Get-ChildItem "$folder\*.mdft"
if($files.Count -ne 3){throw 'Missing test files'}
foreach($f in $files){
  $raw=[Convert]::FromBase64String((Get-Content -Raw -LiteralPath $f.FullName | ConvertFrom-Json).thumbnailJpeg)
  $stream=[IO.MemoryStream]::new($raw)
  $expected=[Drawing.Bitmap]::new($stream)
  foreach($size in 96,256){
    $handle=[ShellImage]::Get($f.FullName,$size)
    $bmp=[Drawing.Bitmap]::FromHbitmap($handle)
    [void][ShellImage]::DeleteObject($handle)
    $bmp.Save("$folder\$($f.BaseName)-$size.png",[Drawing.Imaging.ImageFormat]::Png)
    $ref=[Drawing.Bitmap]::new($expected,$bmp.Width,$bmp.Height)
    $err=0.0; $n=0
    for($y=2;$y -lt $bmp.Height-2;$y+=3){
      for($x=2;$x -lt $bmp.Width-2;$x+=3){
        $a=$bmp.GetPixel($x,$y);$b=$ref.GetPixel($x,$y)
        $err+=[Math]::Abs([int]$a.R-$b.R)+[Math]::Abs([int]$a.G-$b.G)+[Math]::Abs([int]$a.B-$b.B);$n+=3
      }
    }
    $mean=[Math]::Round($err/$n,2)
    Write-Output "$($f.Name) Explorer THUMBNAILONLY $($bmp.Width)x$($bmp.Height) pixel difference $mean"
    if($bmp.Width -lt $size*0.85 -or $mean -gt 25 -or [Math]::Abs($bmp.Height/$bmp.Width-$expected.Height/$expected.Width) -gt 0.03){throw 'Thumbnail mismatch'}
    $ref.Dispose();$bmp.Dispose()
  }
  $expected.Dispose();$stream.Dispose()
}
