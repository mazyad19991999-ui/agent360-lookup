# Agent 360 on IIS. Run once in PowerShell as Administrator on the VM.
# Before: IIS, URL Rewrite and Application Request Routing are installed, and the dist folder is copied to $SiteFolder.
param(
  [string]$SiteFolder = "C:\inetpub\agent360",
  [int]$Port = 8080            # 8080 so the Default Web Site on port 80 is left alone
)
$ErrorActionPreference = "Stop"
Import-Module WebAdministration
$appcmd = "$env:windir\system32\inetsrv\appcmd.exe"

if (-not (Test-Path "$SiteFolder\web.config")) { throw "web.config not found in $SiteFolder. Copy the contents of the dist folder there first." }
if (-not (Test-Path "$env:windir\System32\inetsrv\rewrite.dll")) { throw "URL Rewrite is not installed." }

# 1. Let IIS forward requests to another server (ARR proxy) and allow the login header to be set
& $appcmd set config -section:system.webServer/proxy /enabled:"True" /commit:apphost | Out-Null
& $appcmd set config -section:system.webServer/rewrite/allowedServerVariables /+"[name='HTTP_AUTHORIZATION']" /commit:apphost 2>$null | Out-Null

# 2. Denodo login (the read only account), stored only in web.config on this VM
$cred = Get-Credential -Message "Denodo read only account for p_customer_profile_360_view"
$pair = $cred.UserName + ":" + $cred.GetNetworkCredential().Password
$b64  = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($pair))
$cfg  = Get-Content "$SiteFolder\web.config" -Raw
if ($cfg -notmatch "REPLACE_WITH_BASE64") { Write-Warning "Login already set in web.config. Keeping it." }
else { $cfg.Replace("REPLACE_WITH_BASE64", $b64) | Set-Content "$SiteFolder\web.config" -Encoding UTF8 }

# 3. Own app pool and site, only the site identity and administrators can read web.config
if (-not (Test-Path "IIS:\AppPools\agent360")) { New-WebAppPool -Name agent360 | Out-Null }
Set-ItemProperty "IIS:\AppPools\agent360" -Name managedRuntimeVersion -Value ""
if (-not (Get-Website -Name agent360 -ErrorAction SilentlyContinue)) {
  New-Website -Name agent360 -PhysicalPath $SiteFolder -Port $Port -ApplicationPool agent360 | Out-Null
}
icacls "$SiteFolder\web.config" /inheritance:r /grant "BUILTIN\Administrators:F" "NT AUTHORITY\SYSTEM:F" "IIS AppPool\agent360:R" | Out-Null
icacls "$SiteFolder" /grant "IIS AppPool\agent360:(OI)(CI)RX" | Out-Null

# 4. Open the port for people on the network (remove this line if Tawuniya manages the firewall)
if (-not (Get-NetFirewallRule -DisplayName "Agent 360" -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName "Agent 360" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow | Out-Null
}
Start-Website -Name agent360 -ErrorAction SilentlyContinue
Write-Host "Done. Open http://$env:COMPUTERNAME.tawn.com`:$Port/ from a browser."
Write-Host "Proxy test: http://localhost:$Port/api/views/p_customer_profile_360_view?beneficiary_id=<an ID>&`$format=json"
