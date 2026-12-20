# Token Client Server 一键卸载脚本（Windows / PowerShell）
#
# 用法:
#   irm https://raw.githubusercontent.com/computeflux/token-client/main/hack/uninstall-server.ps1 | iex
#
# 可选环境变量:
#   $env:TOKEN_CLIENT_INSTALL_DIR = "C:\path"   安装目录（默认 %LOCALAPPDATA%\Programs\token-client\bin）

$ErrorActionPreference = "Stop"

$BinName = "token-client-server.exe"
$InstallDir = if ($env:TOKEN_CLIENT_INSTALL_DIR) {
    $env:TOKEN_CLIENT_INSTALL_DIR
} else {
    Join-Path $env:LOCALAPPDATA "Programs\token-client\bin"
}
$Target = Join-Path $InstallDir $BinName

# 停止正在运行的 server 进程（否则 Windows 无法删除 exe）
Get-Process -ErrorAction SilentlyContinue | ForEach-Object {
    try {
        if ($_.Path -eq $Target) {
            Write-Host "==> Stopping running token-client-server (pid $($_.Id)) ..."
            Stop-Process -Id $_.Id -Force
        }
    } catch {
    }
}
Start-Sleep -Milliseconds 300

if (Test-Path -LiteralPath $Target) {
    Remove-Item -Force -LiteralPath $Target
    Write-Host "==> Removed $Target"
} else {
    Write-Host "==> $BinName is not installed at $Target (nothing to do)"
}

# 清理安装脚本可能遗留的临时文件
Get-ChildItem -Force -LiteralPath $InstallDir -Filter ".$BinName.tmp.*" -ErrorAction SilentlyContinue |
    Remove-Item -Force -ErrorAction SilentlyContinue

# 从用户 PATH 移除安装目录
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath) {
    $parts = @($userPath.Split(';') | Where-Object { $_ -ne '' -and $_ -ne $InstallDir })
    [Environment]::SetEnvironmentVariable("Path", ($parts -join ';'), "User")
    $currentParts = @($env:Path.Split(';') | Where-Object { $_ -ne $InstallDir })
    $env:Path = ($currentParts -join ';')
}

# 清理空目录（仅当目录为空时）
if (Test-Path -LiteralPath $InstallDir) {
    if (-not (Get-ChildItem -Force -LiteralPath $InstallDir -ErrorAction SilentlyContinue)) {
        Remove-Item -Force -LiteralPath $InstallDir -ErrorAction SilentlyContinue
        $parent = Split-Path -Parent $InstallDir
        if ($parent -and (Split-Path -Leaf $parent) -eq "token-client") {
            if (-not (Get-ChildItem -Force -LiteralPath $parent -ErrorAction SilentlyContinue)) {
                Remove-Item -Force -LiteralPath $parent -ErrorAction SilentlyContinue
            }
        }
    }
}
