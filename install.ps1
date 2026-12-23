# Official Barid-IN Cloud Desktop Windows installer launcher.
# No local database and no obsolete /api/trial/start call. Subscription starts on hosted account.
$setup = Join-Path $PSScriptRoot 'installer\Barid-IN-Setup.exe'
if (Test-Path -LiteralPath $setup) {
    Write-Host 'Starting Barid-IN Cloud Desktop setup...'
    Start-Process -FilePath $setup -Wait
} else {
    Write-Host 'Installer missing. Opening official download page...'
    Start-Process 'https://barid-in-website.onrender.com/install'
}
