<#
.SYNOPSIS
    Добавляет Windows sclang-format в существующий StainlessC Toolchain.

.DESCRIPTION
    Копирует готовую обёртку sclang-format.exe, статический clang-format.exe
    23.1.8, стиль и лицензию из installer\vendor\sclang-format в каталог
    тулчейна в формате, который ожидает расширение VS Code.

.EXAMPLE
    .\install-sclang-format.ps1
    .\install-sclang-format.ps1 -Toolchain C:\sclang-toolchain
#>
param(
    [string]$Toolchain = 'C:\sclang-toolchain',
    [string]$VendorDir = ''
)

$ErrorActionPreference = 'Stop'

if (-not $VendorDir) {
    $VendorDir = Join-Path (Split-Path -Parent $PSScriptRoot) 'vendor\sclang-format'
}

$Toolchain = [System.IO.Path]::GetFullPath($Toolchain)
$VendorDir = [System.IO.Path]::GetFullPath($VendorDir)

if (-not (Test-Path -LiteralPath $Toolchain)) {
    throw "Каталог тулчейна не найден: $Toolchain"
}

$required = 'sclang-format.exe', 'clang-format.exe', 'sclang-format.yaml', 'LLVM-LICENSE.txt'
foreach ($name in $required) {
    $source = Join-Path $VendorDir $name
    if (-not (Test-Path -LiteralPath $source)) {
        throw "Не найден файл sclang-format: $source"
    }
}

$binDir = Join-Path $Toolchain 'bin'
$engineDir = Join-Path $Toolchain 'libexec\sclang-format'
$styleDir = Join-Path $Toolchain 'share\sclang-format'
$licensesDir = Join-Path $Toolchain 'licenses'

New-Item -ItemType Directory -Force -Path $binDir, $engineDir, $styleDir, $licensesDir | Out-Null

Copy-Item -LiteralPath (Join-Path $VendorDir 'sclang-format.exe') -Destination (Join-Path $binDir 'sclang-format.exe') -Force
Copy-Item -LiteralPath (Join-Path $VendorDir 'clang-format.exe') -Destination (Join-Path $engineDir 'clang-format.exe') -Force
Copy-Item -LiteralPath (Join-Path $VendorDir 'sclang-format.yaml') -Destination (Join-Path $styleDir '.clang-format') -Force
Copy-Item -LiteralPath (Join-Path $VendorDir 'LLVM-LICENSE.txt') -Destination (Join-Path $licensesDir 'LLVM-LICENSE.txt') -Force

Write-Host "sclang-format установлен в $Toolchain"
