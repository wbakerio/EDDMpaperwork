$ErrorActionPreference = 'Stop'
# This one inbound TCP port is reachable only by devices on local subnets.
# All profiles support office LANs Windows happens to classify as Public.
$ruleName = 'EDDM-Paperwork-LAN-4187'
$existingRule = Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue
if ($existingRule) {
    Set-NetFirewallRule -Name $ruleName -Enabled True -Direction Inbound -Action Allow -Profile Any -RemoteAddress LocalSubnet -Protocol TCP -LocalPort 4187 | Out-Null
} else {
    New-NetFirewallRule -Name $ruleName -DisplayName 'EDDM Paperwork Generator - local subnet TCP 4187' -Direction Inbound -Action Allow -Enabled True -Profile Any -Protocol TCP -LocalPort 4187 -RemoteAddress LocalSubnet | Out-Null
}
Write-Output 'Allowed EDDM TCP port 4187 from the local subnet only.'
