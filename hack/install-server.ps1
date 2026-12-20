# Token Client Server 一键安装脚本（Windows / PowerShell）
#
# 用法:
#   irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/install-server.ps1 | iex
#
# 可选环境变量:
#   $env:TOKEN_CLIENT_VERSION = "v0.0.21"         指定版本（默认 latest）
#   $env:TOKEN_CLIENT_INSTALL_DIR = "C:\path"     安装目录（默认 %LOCALAPPDATA%\Programs\token-client\bin）
#   $env:TOKEN_CLIENT_RELEASE_BASE_URL = "..."    自定义下载源（镜像/测试）

$ErrorActionPreference = "Stop"
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
} catch {
}

$Repo = "computeflux/token-client"
$BinName = "token-client-server.exe"
$Asset = "token-client-server-windows-amd64.exe"
$InstallDir = if ($env:TOKEN_CLIENT_INSTALL_DIR) {
    $env:TOKEN_CLIENT_INSTALL_DIR
} else {
    Join-Path $env:LOCALAPPDATA "Programs\token-client\bin"
}
$Version = $env:TOKEN_CLIENT_VERSION
if ($Version -and -not $Version.StartsWith("v")) {
    $Version = "v$Version"
}
if ($env:TOKEN_CLIENT_RELEASE_BASE_URL) {
    $BaseUrl = $env:TOKEN_CLIENT_RELEASE_BASE_URL.TrimEnd("/")
} elseif ($Version) {
    $BaseUrl = "https://github.com/$Repo/releases/download/$Version"
} else {
    $BaseUrl = "https://github.com/$Repo/releases/latest/download"
}

if ($env:PROCESSOR_ARCHITECTURE -and $env:PROCESSOR_ARCHITECTURE -notin @("AMD64", "ARM64")) {
    Write-Warning "Unsupported architecture $env:PROCESSOR_ARCHITECTURE; trying amd64 build."
}

$TmpDir = Join-Path ([IO.Path]::GetTempPath()) ("token-client-server-install-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $TmpDir | Out-Null
try {
    $assetPath = Join-Path $TmpDir $Asset
    $sumsPath = Join-Path $TmpDir "SHA256SUMS"

    Write-Host "==> Downloading $Asset ..."
    Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/$Asset" -OutFile $assetPath
    Write-Host "==> Downloading SHA256SUMS ..."
    Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/SHA256SUMS" -OutFile $sumsPath

    $expected = $null
    foreach ($line in Get-Content -Path $sumsPath) {
        if ($line -match '^\s*([0-9a-fA-F]{64})\s+\*?(.+?)\s*$') {
            $name = $Matches[2] -replace '^\./', ''
            if ($name -eq $Asset) {
                $expected = $Matches[1].ToLowerInvariant()
                break
            }
        }
    }
    if (-not $expected) {
        throw "SHA256SUMS has no entry for $Asset"
    }

    $actual = (Get-FileHash -Algorithm SHA256 -Path $assetPath).Hash.ToLowerInvariant()
    if ($actual -ne $expected) {
        throw "SHA256 mismatch for $Asset`nexpected: $expected`nactual:   $actual"
    }
    Write-Host "==> SHA256 verified"

    New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
    $dest = Join-Path $InstallDir $BinName
    $tmpDest = Join-Path $InstallDir (".$BinName.tmp." + $PID)
    Copy-Item -Force -Path $assetPath -Destination $tmpDest
    Move-Item -Force -Path $tmpDest -Destination $dest

    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    $parts = @()
    if ($userPath) {
        $parts = $userPath.Split(';') | Where-Object { $_ -ne '' }
    }
    if ($parts -notcontains $InstallDir) {
        $newPath = if ($userPath) { "$InstallDir;$userPath" } else { $InstallDir }
        [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
    }
    $env:Path = "$InstallDir;$env:Path"

    Write-Host ""
    Write-Host "==> Installed $BinName to $dest"
    Write-Host "Run: $dest   (default: http://127.0.0.1:8080)"
} finally {
    Remove-Item -Recurse -Force -Path $TmpDir -ErrorAction SilentlyContinue
}
