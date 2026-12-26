<#
.SYNOPSIS
    Собирает установщик StainlessC AVR8 Toolchain (Inno Setup).

.DESCRIPTION
    1. Копирует тулчейн во временный stage-каталог.
    2. Убирает отладочную информацию из .exe (strip --strip-unneeded) и AVR-архивов.
    3. Добавляет runtime DLL MSYS2, обёртки sclang-*.cmd, README, лицензии,
       THIRD-PARTY-NOTICES.md, docs, AVRDUDE 8.3, AVR-GDB 17.2, sclang-format
       и VSIX расширения VS Code (по умолчанию последний StainlessC-*.vsix).
    4. Проверяет, что stage-тулчейн собирает примеры без C:\msys64 в PATH.
    5. Компилирует Inno Setup установщик.

    Требуются: Inno Setup 6+, MSYS2 (strip.exe и runtime DLL), исходный
    тулчейн (по умолчанию C:\sclang-toolchain).

.EXAMPLE
    .\build-installer.ps1
    .\build-installer.ps1 -Toolchain D:\sclang-toolchain -KeepStage
#>
[CmdletBinding()]
param(
    [string]$Toolchain = $(if ($env:SCLANG_TOOLCHAIN) { $env:SCLANG_TOOLCHAIN } else { 'C:\sclang-toolchain' }),
    [string]$Msys2Bin = $(if ($env:MSYS2_BIN) { $env:MSYS2_BIN } else { 'C:\msys64\usr\bin' }),
    [string]$StageDir = '',
    [string]$OutputDir = '',
    [string]$Iscc = '',
    [string]$Vsix = '',
    [string]$AvrdudeZip = '',
    [string]$GdbExe = '',
    [switch]$KeepStage,
    [switch]$SkipSelfTest
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
if (-not $StageDir) { $StageDir = Join-Path $PSScriptRoot 'stage' }
if (-not $OutputDir) { $OutputDir = Join-Path $PSScriptRoot 'dist' }
$Toolchain = [System.IO.Path]::GetFullPath($Toolchain)
$StageDir  = [System.IO.Path]::GetFullPath($StageDir)
$OutputDir = [System.IO.Path]::GetFullPath($OutputDir)

function Assert-Path([string]$path, [string]$what) {
    if (-not (Test-Path -LiteralPath $path)) {
        throw "$what не найден: $path"
    }
}

Assert-Path (Join-Path $Toolchain 'bin\avr-gcc.exe') 'avr-gcc.exe'
Assert-Path (Join-Path $Toolchain 'bin\avr-objcopy.exe') 'avr-objcopy.exe'
Assert-Path (Join-Path $Toolchain 'libexec\gcc\avr\16.2.0\cc1.exe') 'cc1.exe'
Assert-Path (Join-Path $Msys2Bin 'strip.exe') 'MSYS2 strip.exe'
Assert-Path (Join-Path $PSScriptRoot 'sclang-toolchain.iss') 'Inno Setup script'

if (-not $Vsix) {
    $vsixDir = Join-Path $RepoRoot 'vscode-sclang'
    if (Test-Path -LiteralPath $vsixDir) {
        $candidates = Get-ChildItem -LiteralPath $vsixDir -File -Filter 'StainlessC-*.vsix' -ErrorAction SilentlyContinue
        if (-not $candidates) {
            $candidates = Get-ChildItem -LiteralPath $vsixDir -File -Filter 'sclang-*.vsix' -ErrorAction SilentlyContinue
        }
        $candidates = $candidates | Sort-Object LastWriteTime -Descending
        if ($candidates) {
            $Vsix = $candidates[0].FullName
        }
    }
}
if (-not $Vsix -or -not (Test-Path -LiteralPath $Vsix)) {
    throw 'VSIX расширения VS Code не найден. Соберите расширение (StainlessC-*.vsix) или укажите -Vsix <path>.'
}
$Vsix = [System.IO.Path]::GetFullPath($Vsix)
Write-Host ("VSIX расширения: {0}" -f $Vsix)

$AvrdudeVersion = '8.3'
$AvrdudeArchiveName = "avrdude-v$AvrdudeVersion-windows-x64.zip"
$AvrdudeUrl = "https://github.com/avrdudes/avrdude/releases/download/v$AvrdudeVersion/$AvrdudeArchiveName"
$AvrdudeSha256 = '8630C7D8BB9682A1685AAA9AD42550AE1131C9D13528F0D20975368BA615E9B0'
if (-not $AvrdudeZip) {
    $avrdudeCache = Join-Path $PSScriptRoot 'cache'
    New-Item -ItemType Directory -Force -Path $avrdudeCache | Out-Null
    $AvrdudeZip = Join-Path $avrdudeCache $AvrdudeArchiveName
    if (-not (Test-Path -LiteralPath $AvrdudeZip)) {
        Write-Host ("Скачивание AVRDUDE {0}: {1}" -f $AvrdudeVersion, $AvrdudeUrl)
        Invoke-WebRequest -Uri $AvrdudeUrl -OutFile $AvrdudeZip -UseBasicParsing
    }
}
$AvrdudeZip = [System.IO.Path]::GetFullPath($AvrdudeZip)
Assert-Path $AvrdudeZip 'AVRDUDE Windows archive'
$avrdudeHash = (Get-FileHash -LiteralPath $AvrdudeZip -Algorithm SHA256).Hash
if ($avrdudeHash -ne $AvrdudeSha256) {
    throw ("SHA-256 архива AVRDUDE не совпадает. Ожидался {0}, получен {1}. Удалите кэш или укажите официальный -AvrdudeZip." -f $AvrdudeSha256, $avrdudeHash)
}
Write-Host ("AVRDUDE архив: {0}" -f $AvrdudeZip)

if (-not $GdbExe) {
    $GdbExe = Join-Path $PSScriptRoot 'vendor\gdb\avr-gdb.exe'
}
$GdbExe = [System.IO.Path]::GetFullPath($GdbExe)
Assert-Path $GdbExe 'AVR-GDB executable'
Write-Host ("AVR-GDB: {0}" -f $GdbExe)

if ($StageDir -eq $Toolchain) {
    throw 'StageDir не должен совпадать с каталогом исходного тулчейна.'
}
$stageRoot = [System.IO.Path]::GetPathRoot($StageDir).TrimEnd('\')
if ($StageDir.TrimEnd('\') -eq $stageRoot) {
    throw 'StageDir не должен быть корнем диска.'
}
if ($StageDir -eq $RepoRoot) {
    throw 'StageDir не должен совпадать с корнем репозитория.'
}

if (-not $Iscc) {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe'),
        'C:\Program Files\Inno Setup 6\ISCC.exe',
        'C:\Program Files (x86)\Inno Setup 6\ISCC.exe'
    )
    $Iscc = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $Iscc) {
        $cmd = Get-Command iscc.exe -ErrorAction SilentlyContinue
        if ($cmd) { $Iscc = $cmd.Source }
    }
    if (-not $Iscc) {
        throw 'ISCC.exe не найден. Установите Inno Setup 6+ или укажите -Iscc.'
    }
}
Assert-Path $Iscc 'ISCC.exe'

$RuntimeDlls = @(
    'msys-2.0.dll',
    'msys-gcc_s-seh-1.dll',
    'msys-gmp-10.dll',
    'msys-isl-23.dll',
    'msys-mpc-3.dll',
    'msys-mpfr-6.dll',
    'msys-stdc++-6.dll'
)
foreach ($dll in $RuntimeDlls) {
    Assert-Path (Join-Path $Msys2Bin $dll) "runtime DLL $dll"
}

Write-Host "[1/6] Копирование тулчейна в stage: $StageDir"
if (Test-Path -LiteralPath $StageDir) {
    Remove-Item -LiteralPath $StageDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $StageDir | Out-Null
& robocopy.exe $Toolchain $StageDir /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
$robocopyCode = $LASTEXITCODE
if ($robocopyCode -ge 8) {
    throw "robocopy завершился с ошибкой (код $robocopyCode)."
}

Write-Host '[2/6] Удаление отладочной информации (.exe и AVR-архивы)'
$strip = Join-Path $Msys2Bin 'strip.exe'
$exes = Get-ChildItem -LiteralPath $StageDir -Recurse -File -Filter '*.exe'
$i = 0
foreach ($exe in $exes) {
    $i++
    Write-Host ("  STRIP {0}/{1} {2}" -f $i, $exes.Count, $exe.FullName.Substring($StageDir.Length + 1))
    & $strip '--strip-unneeded' $exe.FullName 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "strip завершился с ошибкой: $($exe.FullName)"
    }
}

# libgcc.a из GCC 16 собран ассемблером с DWARF5.  GDB 7.8 из Atmel Studio
# и Microchip XC8 не понимает DWARF5 в compilation unit и отбрасывает отладку
# всего ELF.  Отладочная информация библиотек не нужна; удаляем её, чтобы
# отладка пользовательского кода работала с GDB 7.8.
$avrObjcopy = Join-Path $StageDir 'bin\avr-objcopy.exe'
$avrArchives = Get-ChildItem -LiteralPath $StageDir -Recurse -File -Filter '*.a'
$archiveIndex = 0
$savedPathForStrip = $env:PATH
try {
    # Runtime DLLs ещё не скопированы в stage (это делается на шаге 3).
    $env:PATH = "$Msys2Bin;$env:PATH"
    foreach ($archive in $avrArchives) {
        $archiveIndex++
        & $avrObjcopy '--strip-debug' $archive.FullName 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw "avr-objcopy --strip-debug завершился с ошибкой: $($archive.FullName)"
        }
    }
}
finally {
    $env:PATH = $savedPathForStrip
}
Write-Host ("  Удалена отладочная информация из {0} AVR-архивов." -f $archiveIndex)

Write-Host '[3/6] Runtime DLL, обёртки, документация, лицензии, AVRDUDE, AVR-GDB, sclang-format и VSIX расширения'
$stageBin = Join-Path $StageDir 'bin'
foreach ($dll in $RuntimeDlls) {
    Copy-Item -LiteralPath (Join-Path $Msys2Bin $dll) -Destination (Join-Path $stageBin $dll) -Force
}

$avrdudeDir = Join-Path $env:TEMP ('sclang-avrdude-' + [guid]::NewGuid().ToString('N'))
try {
    Expand-Archive -LiteralPath $AvrdudeZip -DestinationPath $avrdudeDir -Force
    $avrdudeExe = Join-Path $avrdudeDir 'avrdude.exe'
    $avrdudeConf = Join-Path $avrdudeDir 'avrdude.conf'
    Assert-Path $avrdudeExe 'avrdude.exe'
    Assert-Path $avrdudeConf 'avrdude.conf'
    Copy-Item -LiteralPath $avrdudeExe -Destination (Join-Path $stageBin 'avrdude.exe') -Force
    Copy-Item -LiteralPath $avrdudeConf -Destination (Join-Path $stageBin 'avrdude.conf') -Force
}
finally {
    Remove-Item -LiteralPath $avrdudeDir -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Host ("  AVRDUDE {0}: bin\avrdude.exe + bin\avrdude.conf" -f $AvrdudeVersion)

Copy-Item -LiteralPath $GdbExe -Destination (Join-Path $stageBin 'avr-gdb.exe') -Force
Write-Host '  AVR-GDB 17.2: bin\avr-gdb.exe'

$wrappersDir = Join-Path $PSScriptRoot 'wrappers'
foreach ($wrapper in Get-ChildItem -LiteralPath $wrappersDir -File -Filter '*.cmd') {
    $destination = if ($wrapper.Name -eq 'sclang-env.cmd') {
        Join-Path $StageDir $wrapper.Name
    } else {
        Join-Path $stageBin $wrapper.Name
    }
    Copy-Item -LiteralPath $wrapper.FullName -Destination $destination -Force
}

Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'toolchain-README.txt') -Destination (Join-Path $StageDir 'README.txt') -Force

$extensionDir = Join-Path $StageDir 'extension'
New-Item -ItemType Directory -Force -Path $extensionDir | Out-Null
$stageVsix = Join-Path $extensionDir 'StainlessC.vsix'
Copy-Item -LiteralPath $Vsix -Destination $stageVsix -Force
Write-Host ("  VSIX расширения VS Code: {0} -> extension\StainlessC.vsix" -f $Vsix)

$docsDir = Join-Path $StageDir 'docs'
New-Item -ItemType Directory -Force -Path $docsDir | Out-Null
foreach ($doc in 'STAINLESSC.md', 'STAINLESSC-DIFFERENCES.md', 'README.md') {
    $source = Join-Path $RepoRoot $doc
    if (Test-Path -LiteralPath $source) {
        Copy-Item -LiteralPath $source -Destination (Join-Path $docsDir $doc) -Force
    }
}

$licensesDir = Join-Path $StageDir 'licenses'
New-Item -ItemType Directory -Force -Path $licensesDir | Out-Null
$gccLicenses = @{
    'COPYING'         = 'GPL-2.0.txt'
    'COPYING3'        = 'GPL-3.0.txt'
    'COPYING.LIB'     = 'LGPL-2.1.txt'
    'COPYING3.LIB'    = 'LGPL-3.0.txt'
    'COPYING.RUNTIME' = 'GCC-RUNTIME-EXCEPTION.txt'
}
foreach ($entry in $gccLicenses.GetEnumerator()) {
    $source = Join-Path $RepoRoot $entry.Key
    if (Test-Path -LiteralPath $source) {
        Copy-Item -LiteralPath $source -Destination (Join-Path $licensesDir $entry.Value) -Force
    }
}
$extraLicenses = @(
    @{ Source = (Join-Path (Split-Path -Parent $Msys2Bin) 'share\doc\Cygwin\COPYING');      Name = 'MSYS2-runtime-COPYING.txt' },
    @{ Source = (Join-Path (Split-Path -Parent $Msys2Bin) 'share\licenses\isl\LICENSE');    Name = 'isl-LICENSE.txt' },
    @{ Source = (Join-Path (Split-Path -Parent $Msys2Bin) 'share\doc\mpfr\COPYING');        Name = 'mpfr-COPYING.txt' },
    @{ Source = (Join-Path (Split-Path -Parent $Msys2Bin) 'share\doc\mpfr\COPYING.LESSER'); Name = 'mpfr-COPYING.LESSER.txt' }
)
foreach ($item in $extraLicenses) {
    if (Test-Path -LiteralPath $item.Source) {
        Copy-Item -LiteralPath $item.Source -Destination (Join-Path $licensesDir $item.Name) -Force
    }
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'licenses-README.txt') -Destination (Join-Path $licensesDir 'README.txt') -Force
$notices = Join-Path $RepoRoot 'THIRD-PARTY-NOTICES.md'
if (Test-Path -LiteralPath $notices) {
    Copy-Item -LiteralPath $notices -Destination (Join-Path $licensesDir 'THIRD-PARTY-NOTICES.md') -Force
}

$formatterInstall = Join-Path $PSScriptRoot 'tools\install-sclang-format.ps1'
& $formatterInstall -Toolchain $StageDir
Assert-Path (Join-Path $stageBin 'sclang-format.exe') 'bin\sclang-format.exe'
Assert-Path (Join-Path $StageDir 'libexec\sclang-format\clang-format.exe') 'libexec\sclang-format\clang-format.exe'
Assert-Path (Join-Path $StageDir 'share\sclang-format\.clang-format') 'share\sclang-format\.clang-format'
Assert-Path (Join-Path $licensesDir 'GPL-3.0.txt') 'GPL-3.0.txt для LicenseFile'
Assert-Path (Join-Path $licensesDir 'THIRD-PARTY-NOTICES.md') 'THIRD-PARTY-NOTICES.md'
Assert-Path (Join-Path $licensesDir 'LLVM-LICENSE.txt') 'LLVM-LICENSE.txt'

Write-Host '[4/6] Проверка stage-тулчейна без C:\msys64 в PATH'
if (-not $SkipSelfTest) {
    $testDir = Join-Path $env:TEMP ('sclang-installer-selftest-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $testDir | Out-Null
    $savedPath = $env:PATH
    try {
        $env:PATH = "$stageBin;$env:SystemRoot\System32;$env:SystemRoot"

        $compilerVersion = (& (Join-Path $stageBin 'avr-gcc.exe') '--version' | Select-Object -First 1 | Out-String).Trim()
        if ($compilerVersion -notmatch 'StainlessC') {
            throw ("Self-test: компилятор не идентифицирует себя как StainlessC (получено: '{0}')." -f $compilerVersion)
        }

        # Прямой вызов avr-gcc.exe — так работает VS Code-расширение.
        & (Join-Path $stageBin 'avr-gcc.exe') '-mmcu=atmega328pb' '-Os' (Join-Path $StageDir 'examples\led_counter.scl') '-o' (Join-Path $testDir 'led_counter.elf')
        if ($LASTEXITCODE -ne 0) { throw 'Self-test: avr-gcc.exe не собрал led_counter.scl.' }
        & (Join-Path $stageBin 'avr-objcopy.exe') '-O' 'ihex' (Join-Path $testDir 'led_counter.elf') (Join-Path $testDir 'led_counter.hex')
        if ($LASTEXITCODE -ne 0) { throw 'Self-test: avr-objcopy.exe не создал HEX.' }

        # AVRDUDE dryrun проверяет exe, avrdude.conf, m328pb и U flash:w:<hex>:i.
        # AVRDUDE пишет прогресс в stderr; при ErrorActionPreference=Stop
        # PowerShell 5.1 считает такие строки ошибками, поэтому временно
        # переключаем режим и объединяем потоки.
        $savedErrorAction = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        & (Join-Path $stageBin 'avrdude.exe') '-p' 'm328pb' '-c' 'dryrun' '-U' ("flash:w:{0}:i" -f (Join-Path $testDir 'led_counter.hex')) 2>&1 | Out-Null
        $avrdudeExitCode = $LASTEXITCODE
        $ErrorActionPreference = $savedErrorAction
        if ($avrdudeExitCode -ne 0) { throw 'Self-test: avrdude.exe dryrun не прошёл.' }

        # AVR-GDB должен запускаться без MSYS2 в PATH и подключаться к симулятору.
        $savedErrorAction = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        & (Join-Path $stageBin 'avr-gdb.exe') '-batch' '-ex' 'target sim' '-ex' 'quit' 2>&1 | Out-Null
        $gdbExitCode = $LASTEXITCODE
        $ErrorActionPreference = $savedErrorAction
        if ($gdbExitCode -ne 0) { throw 'Self-test: avr-gdb.exe (target sim) не прошёл.' }

        # sclang-format должен работать без MSYS2 в PATH: обёртка находит
        # статический clang-format и стиль внутри stage.
        $formatter = Join-Path $stageBin 'sclang-format.exe'
        $formatterVersion = (& $formatter '--version' 2>&1 | Out-String).Trim()
        if ($LASTEXITCODE -ne 0 -or $formatterVersion -notmatch 'clang-format version 23\.1\.8') {
            throw ("Self-test: sclang-format не прошёл проверку версии (получено: '{0}')." -f $formatterVersion)
        }
        $formattedSource = Join-Path $testDir 'atomic.scl'
        Copy-Item -LiteralPath (Join-Path $StageDir 'examples\atomic.scl') -Destination $formattedSource -Force
        & $formatter '-i' $formattedSource
        if ($LASTEXITCODE -ne 0) { throw 'Self-test: sclang-format не отформатировал atomic.scl.' }
        $formattedHash1 = (Get-FileHash -LiteralPath $formattedSource -Algorithm SHA256).Hash
        & $formatter '-i' $formattedSource
        if ($LASTEXITCODE -ne 0) { throw 'Self-test: повторный вызов sclang-format завершился ошибкой.' }
        $formattedHash2 = (Get-FileHash -LiteralPath $formattedSource -Algorithm SHA256).Hash
        if ($formattedHash1 -ne $formattedHash2) { throw 'Self-test: sclang-format не идемпотентен.' }
        & (Join-Path $stageBin 'avr-gcc.exe') '-mmcu=atmega328pb' '-Os' $formattedSource '-o' (Join-Path $testDir 'atomic_formatted.elf')
        if ($LASTEXITCODE -ne 0) { throw 'Self-test: отформатированный atomic.scl не собрался.' }
        Assert-Path (Join-Path $testDir 'atomic_formatted.elf') 'atomic_formatted.elf'

        # Вызов через обёртку при PATH без stage\bin: обёртка сама добавляет свой bin.
        $env:PATH = "$env:SystemRoot\System32;$env:SystemRoot"
        $wrapper = Join-Path $stageBin 'sclang-gcc.cmd'
        & $wrapper '-mmcu=atmega328pb' '-Os' (Join-Path $StageDir 'examples\atomic.scl') '-o' (Join-Path $testDir 'atomic.elf')
        if ($LASTEXITCODE -ne 0) { throw 'Self-test: sclang-gcc.cmd не собрал atomic.scl.' }

        Assert-Path (Join-Path $testDir 'led_counter.hex') 'led_counter.hex'
        Assert-Path (Join-Path $testDir 'atomic.elf') 'atomic.elf'
        Write-Host '  Self-test пройден: avr-gcc.exe, wrapper sclang-gcc.cmd, sclang-format, avrdude dryrun и avr-gdb target sim работают без MSYS2 в PATH.'
    }
    finally {
        $env:PATH = $savedPath
        Remove-Item -LiteralPath $testDir -Recurse -Force -ErrorAction SilentlyContinue
    }
} else {
    Write-Host '  Self-test пропущен (-SkipSelfTest).'
}

Write-Host '[5/6] Компиляция установщика Inno Setup'
if (-not (Test-Path -LiteralPath $OutputDir)) {
    New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
}
$iss = Join-Path $PSScriptRoot 'sclang-toolchain.iss'
$isccArgs = @('/Qp', "/DStageDir=$StageDir", "/DOutputDir=$OutputDir", $iss)
& $Iscc @isccArgs 2>&1 | ForEach-Object { $_ }
if ($LASTEXITCODE -ne 0) {
    throw "ISCC завершился с ошибкой (код $LASTEXITCODE)."
}

$installer = Get-ChildItem -LiteralPath $OutputDir -File -Filter 'StainlessC-Toolchain-*-setup.exe' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $installer) {
    throw 'ISCC не создал установщик.'
}
$hash = (Get-FileHash -LiteralPath $installer.FullName -Algorithm SHA256).Hash
$hashFile = $installer.FullName + '.sha256'
[System.IO.File]::WriteAllText(
    $hashFile,
    ("{0}  {1}`n" -f $hash, $installer.Name),
    [System.Text.Encoding]::ASCII
)

Write-Host ''
Write-Host ("Готово: {0}" -f $installer.FullName)
Write-Host ("Размер: {0:N1} MB" -f ($installer.Length / 1MB))
Write-Host ("SHA256: {0}" -f $hash)
Write-Host ("Хеш-файл: {0}" -f $hashFile)

if (-not $KeepStage) {
    Write-Host "[6/6] Удаление stage-каталога (используйте -KeepStage, чтобы сохранить)"
    Remove-Item -LiteralPath $StageDir -Recurse -Force
} else {
    Write-Host "[6/6] Stage сохранён: $StageDir"
}
