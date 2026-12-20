# 把本地仓库推送到 GitHub（需要本机已有可用的 GitHub 凭据）
# 用法：powershell -ExecutionPolicy Bypass -File scripts/push-github.ps1 -RemoteUrl https://github.com/<user>/<repo>.git
param(
  [Parameter(Mandatory = $true)][string]$RemoteUrl,
  [string]$Branch = 'main'
)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

git rev-parse --is-inside-work-tree | Out-Null
if ($LASTEXITCODE -ne 0) { throw '当前目录不是 git 仓库' }

$existing = git remote get-url origin 2>$null
if ($LASTEXITCODE -eq 0) {
  git remote set-url origin $RemoteUrl
} else {
  git remote add origin $RemoteUrl
}

git push -u origin $Branch
Write-Host "已推送到 $RemoteUrl（分支 $Branch）"
