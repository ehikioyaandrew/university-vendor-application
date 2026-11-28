# Creates the Oja staging CloudFront distribution (S3 web + EC2 API).
# Requires: AWS CLI v2 + credentials with cloudfront:CreateDistribution
# Usage:  .\infra\aws\create-cloudfront-staging.ps1

$ErrorActionPreference = "Stop"
$aws = @(
  "$env:ProgramFiles\Amazon\AWSCLIV2\aws.exe",
  "$env:LOCALAPPDATA\Programs\Amazon\AWSCLIV2\aws.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $aws) {
  Write-Error "AWS CLI not found. Install with: winget install Amazon.AWSCLI"
}

& $aws sts get-caller-identity | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Host "Not signed in. Run one of:"
  Write-Host "  aws configure"
  Write-Host "  aws configure sso"
  exit 1
}

$configPath = Join-Path $PSScriptRoot "cloudfront-staging-distribution.json"
Write-Host "Creating distribution from $configPath ..."

$result = & $aws cloudfront create-distribution --distribution-config "file://$configPath" --output json
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$parsed = $result | ConvertFrom-Json
$id = $parsed.Distribution.Id
$domain = $parsed.Distribution.DomainName
$status = $parsed.Distribution.Status

Write-Host ""
Write-Host "Created CloudFront distribution"
Write-Host "  ID:     $id"
Write-Host "  Domain: https://$domain"
Write-Host "  Status: $status (wait until Deployed — often 5-15 min)"
Write-Host ""
Write-Host "Next: paste the Domain into chat so apiUrl / PUBLIC_URL / CORS can be updated."
Write-Host "GitHub secret CLOUDFRONT_DISTRIBUTION_ID_STAGING = $id"
