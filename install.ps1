$url = 'https://barid-in-frontend.onrender.com'
$api = 'https://YOUR-WEBSITE-ADDRESS'   # the public address of the Barid-IN website (same as SITE_URL)
$desk = [Environment]::GetFolderPath('Desktop')
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($edge) {
  $s = (New-Object -ComObject WScript.Shell).CreateShortcut("$desk\Barid-IN.lnk")
  $s.TargetPath = $edge
  $s.Arguments = "--app=$url"
  $s.Save()
} else {
  "[InternetShortcut]`r`nURL=$url" | Set-Content "$desk\Barid-IN.url" -Encoding ascii
}

# Start the 30-day free trial on the server. The server keeps the clock, so reinstalling does not reset it.
$body = @{ machineId = (Get-CimInstance Win32_ComputerSystemProduct).UUID }
$mail = Read-Host 'Work email for trial reminders (optional, press Enter to skip)'
if ($mail -match '^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$') { $body.email = $mail }
try {
  Invoke-RestMethod -Method Post -Uri "$api/api/trial/start" -ContentType 'application/json' -Body ($body | ConvertTo-Json) -TimeoutSec 20 | Out-Null
} catch {
  Write-Host 'Could not reach the Barid-IN server. Check your internet connection and run this installer again.'
}

Write-Host "Barid-IN is on your desktop."
Start-Process $url
