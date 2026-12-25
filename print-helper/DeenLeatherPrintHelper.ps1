# Deen Leather print helper
# Lets the POS (running in Chrome / Edge) send receipts, paper cuts and cash drawer pulses
# straight to a receipt printer: one installed in Windows (USB) or one on the network (port 9100).
# It only listens on this computer (127.0.0.1).
#
#   -Install   copy to this user's AppData, start with Windows, and start now
#   (no args)  run the helper

param(
  [switch]$Install,
  [int]$Port = 9123
)

$ErrorActionPreference = 'Stop'
$AppDir = Join-Path $env:LOCALAPPDATA 'DeenLeatherPrintHelper'

if ($Install) {
  New-Item -ItemType Directory -Force -Path $AppDir | Out-Null
  $target = Join-Path $AppDir 'DeenLeatherPrintHelper.ps1'
  Copy-Item -Force -Path $PSCommandPath -Destination $target
  Unblock-File -Path $target -ErrorAction SilentlyContinue

  $startup = [Environment]::GetFolderPath('Startup')
  $shell = New-Object -ComObject WScript.Shell
  $lnk = $shell.CreateShortcut((Join-Path $startup 'Deen Leather Print Helper.lnk'))
  $lnk.TargetPath = (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe')
  $lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$target`""
  $lnk.WindowStyle = 7
  $lnk.Save()

  # Stop an older copy that may still be running, then start the installed one.
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.CommandLine -like '*DeenLeatherPrintHelper.ps1*' -and $_.ProcessId -ne $PID } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Process -WindowStyle Hidden -FilePath $lnk.TargetPath -ArgumentList $lnk.Arguments
  Write-Host 'Deen Leather print helper installed and running.'
  exit 0
}

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class RawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO {
    public string pDocName;
    public string pOutputFile;
    public string pDataType;
  }

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool OpenPrinter(string name, out IntPtr handle, IntPtr defaults);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool ClosePrinter(IntPtr handle);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern int StartDocPrinter(IntPtr handle, int level, [In] DOCINFO info);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool EndDocPrinter(IntPtr handle);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool StartPagePrinter(IntPtr handle);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool EndPagePrinter(IntPtr handle);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool WritePrinter(IntPtr handle, byte[] data, int length, out int written);

  // Sends bytes to the printer untouched (RAW), so ESC/POS commands such as cut and drawer pulse reach it.
  public static void Send(string printer, byte[] data) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("Printer not found: " + printer);
    try {
      var info = new DOCINFO { pDocName = "Deen Leather receipt", pDataType = "RAW" };
      if (StartDocPrinter(h, 1, info) == 0) throw new Exception("Printer would not start the job");
      try {
        StartPagePrinter(h);
        int written;
        if (!WritePrinter(h, data, data.Length, out written) || written != data.Length) throw new Exception("Printer did not take the receipt");
        EndPagePrinter(h);
      } finally {
        EndDocPrinter(h);
      }
    } finally {
      ClosePrinter(h);
    }
  }
}
'@

function Send-Network([string]$HostName, [int]$PrinterPort, [byte[]]$Data) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $wait = $client.BeginConnect($HostName, $PrinterPort, $null, $null)
    if (-not $wait.AsyncWaitHandle.WaitOne(4000)) { throw "Printer $HostName`:$PrinterPort not reachable" }
    $client.EndConnect($wait)
    $stream = $client.GetStream()
    $stream.Write($Data, 0, $Data.Length)
    $stream.Flush()
    Start-Sleep -Milliseconds 200
  } finally {
    $client.Close()
  }
}

function Get-Query([string]$Target) {
  $q = @{}
  $i = $Target.IndexOf('?')
  if ($i -lt 0) { return $q }
  foreach ($pair in $Target.Substring($i + 1).Split('&')) {
    if (-not $pair) { continue }
    $kv = $pair.Split('=', 2)
    $q[[Uri]::UnescapeDataString($kv[0])] = if ($kv.Length -gt 1) { [Uri]::UnescapeDataString($kv[1].Replace('+', ' ')) } else { '' }
  }
  return $q
}

function Write-Response($Stream, [int]$Status, [string]$Body) {
  $reason = @{ 200 = 'OK'; 204 = 'No Content'; 400 = 'Bad Request'; 404 = 'Not Found'; 500 = 'Error' }[$Status]
  $bytes = [Text.Encoding]::UTF8.GetBytes($Body)
  $head = "HTTP/1.1 $Status $reason`r`n" +
    "Content-Type: application/json`r`n" +
    "Content-Length: $($bytes.Length)`r`n" +
    "Access-Control-Allow-Origin: *`r`n" +
    "Access-Control-Allow-Methods: GET, POST, OPTIONS`r`n" +
    "Access-Control-Allow-Headers: *`r`n" +
    "Access-Control-Allow-Private-Network: true`r`n" +
    "Connection: close`r`n`r`n"
  $h = [Text.Encoding]::ASCII.GetBytes($head)
  $Stream.Write($h, 0, $h.Length)
  if ($bytes.Length) { $Stream.Write($bytes, 0, $bytes.Length) }
  $Stream.Flush()
}

function Read-Request($Stream) {
  # Headers end at the first blank line; the body follows (Content-Length bytes).
  $buf = New-Object System.IO.MemoryStream
  $one = New-Object byte[] 1
  $tail = 0
  while ($tail -ne 0x0D0A0D0A) {
    if ($Stream.Read($one, 0, 1) -le 0) { return $null }
    $buf.WriteByte($one[0])
    $tail = ($tail -shl 8) -bor $one[0]
    if ($buf.Length -gt 65536) { return $null }
  }
  $lines = [Text.Encoding]::ASCII.GetString($buf.ToArray()).Split("`r`n", [StringSplitOptions]::RemoveEmptyEntries)
  $first = $lines[0].Split(' ')
  $length = 0
  foreach ($l in $lines) { if ($l -match '^(?i)content-length:\s*(\d+)') { $length = [int]$Matches[1] } }
  $body = New-Object byte[] $length
  $got = 0
  while ($got -lt $length) {
    $n = $Stream.Read($body, $got, $length - $got)
    if ($n -le 0) { break }
    $got += $n
  }
  return @{ Method = $first[0]; Target = $first[1]; Body = $body }
}

function Get-JsonString([string]$s) {
  return '"' + $s.Replace('\', '\\').Replace('"', '\"') + '"'
}

$listener = New-Object System.Net.Sockets.TcpListener([Net.IPAddress]::Loopback, $Port)
$listener.Start()

while ($true) {
  $client = $listener.AcceptTcpClient()
  try {
    $client.ReceiveTimeout = 5000
    $stream = $client.GetStream()
    $req = Read-Request $stream
    if (-not $req) { continue }
    $path = $req.Target.Split('?')[0]

    if ($req.Method -eq 'OPTIONS') {
      Write-Response $stream 204 ''
    } elseif ($req.Method -eq 'GET' -and $path -eq '/status') {
      $names = @(Get-Printer -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch 'OneNote|XPS|PDF|Fax|AnyDesk' } | ForEach-Object { Get-JsonString $_.Name })
      Write-Response $stream 200 ('{"ok":true,"printers":[' + ($names -join ',') + ']}')
    } elseif ($req.Method -eq 'POST' -and $path -eq '/print') {
      $q = Get-Query $req.Target
      try {
        if ($q['printer']) {
          [RawPrinter]::Send($q['printer'], $req.Body)
        } elseif ($q['host']) {
          $p = if ($q['port']) { [int]$q['port'] } else { 9100 }
          Send-Network $q['host'] $p $req.Body
        } else {
          throw 'No printer chosen'
        }
        Write-Response $stream 200 '{"ok":true}'
      } catch {
        Write-Response $stream 500 ('{"ok":false,"error":' + (Get-JsonString $_.Exception.Message) + '}')
      }
    } else {
      Write-Response $stream 404 '{"ok":false,"error":"Not found"}'
    }
  } catch {
    # A broken request must never stop the helper.
  } finally {
    $client.Close()
  }
}
