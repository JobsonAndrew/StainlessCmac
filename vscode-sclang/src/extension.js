'use strict';

const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const compiler = require('./compiler');
const project = require('./project');
const MCUS = require('./mcus');
const avrdude = require('./avrdude');
const formatter = require('./formatter');
const projectTemplate = require('./projectTemplate');
const blockingReport = require('./blockingReport');
const { LanguageClient, TransportKind } = require('vscode-languageclient/node');

const PREFERRED_MCUS = [
    'atmega328pb',
    'atmega328p',
    'atmega168pb',
    'atmega32u4',
    'atmega2560',
    'atmega1284p',
    'attiny85',
    'attiny1614',
    'attiny3217'
];

let outputChannel;
let diagnosticsCollection;
let mcuStatusBar;
let flashStatusBar;
let buildStatusBar;
let rebuildStatusBar;
let cleanStatusBar;
let projectStatusBar;
let isBuilding = false;
let isFlashing = false;
let languageClient;

function getConfiguration(uri) {
    return vscode.workspace.getConfiguration('sclang', uri);
}

function settingsTarget(uri) {
    return vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
}

function resolveSourceUri(argument) {
    if (argument instanceof vscode.Uri) {
        return argument;
    }
    if (argument && argument.fsPath) {
        return vscode.Uri.file(argument.fsPath);
    }
    const editor = vscode.window.activeTextEditor;
    if (editor && editor.document.uri.scheme === 'file') {
        return editor.document.uri;
    }
    return undefined;
}

function isBuildable(uri) {
    return uri && uri.scheme === 'file' &&
        compiler.SOURCE_EXTENSIONS.includes(path.extname(uri.fsPath).toLowerCase());
}

function pathIsDirectory(value) {
    try {
        return fs.statSync(value).isDirectory();
    } catch (error) {
        return false;
    }
}

function projectFileNameFor(uri) {
    const configured = getConfiguration(uri).get('projectFile');
    return String(configured || project.PROJECT_FILE_NAME).trim() || project.PROJECT_FILE_NAME;
}

function findProjectForUri(uri) {
    if (!uri || uri.scheme !== 'file') {
        return undefined;
    }
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(uri);
    const startDirectory = pathIsDirectory(uri.fsPath)
        ? uri.fsPath
        : path.dirname(uri.fsPath);
    return project.findProjectFile(
        startDirectory,
        projectFileNameFor(uri),
        workspaceFolder ? workspaceFolder.uri.fsPath : undefined
    );
}

function findWorkspaceProjectFile() {
    const folders = vscode.workspace.workspaceFolders || [];
    for (const folder of folders) {
        const found = project.findProjectFile(
            folder.uri.fsPath,
            projectFileNameFor(folder.uri),
            folder.uri.fsPath
        );
        if (found) {
            return found;
        }
    }
    return undefined;
}

function formatCommand(command, args) {
    return [command, ...args]
        .map(part => /\s/.test(part) ? `"${part}"` : part)
        .join(' ');
}

function logProcessOutput(result) {
    if (result.stdout && result.stdout.trim()) {
        outputChannel.appendLine(result.stdout.trimEnd());
    }
    if (result.stderr && result.stderr.trim()) {
        outputChannel.appendLine(result.stderr.trimEnd());
    }
}

function applyDiagnostics(result, sourceDir) {
    diagnosticsCollection.clear();
    const text = [result.stderr, result.stdout].filter(Boolean).join('\n');
    const parsed = compiler.parseDiagnostics(text, sourceDir);
    const byFile = new Map();

    for (const item of parsed) {
        const severity =
            item.severity === 'warning' ? vscode.DiagnosticSeverity.Warning :
            item.severity === 'note' ? vscode.DiagnosticSeverity.Information :
            vscode.DiagnosticSeverity.Error;
        const line = item.line - 1;
        const column = item.column - 1;
        const diagnostic = new vscode.Diagnostic(
            new vscode.Range(line, column, line, column + 1),
            item.message,
            severity
        );
        diagnostic.source = 'StainlessC';
        const existing = byFile.get(item.file) || [];
        existing.push(diagnostic);
        byFile.set(item.file, existing);
    }

    for (const [file, diagnostics] of byFile.entries()) {
        diagnosticsCollection.set(vscode.Uri.file(file), diagnostics);
    }
    return parsed;
}

function updateStatusBars() {
    if (!mcuStatusBar || !buildStatusBar || !rebuildStatusBar || !cleanStatusBar || !flashStatusBar) {
        return;
    }

    const editor = vscode.window.activeTextEditor;
    const activeUri = editor && editor.document.uri.scheme === 'file'
        ? editor.document.uri
        : undefined;
    const config = getConfiguration(activeUri);
    const mcu = config.get('mcu') || 'atmega328pb';

    mcuStatusBar.text = `$(circuit-board) ${mcu}`;
    mcuStatusBar.tooltip = `StainlessC: MCU ${mcu} (click to change)`;
    mcuStatusBar.command = 'sclang.selectMcu';
    mcuStatusBar.show();

    if (activeUri && isBuildable(activeUri)) {
        buildStatusBar.text = '$(play) Build';
        buildStatusBar.tooltip = 'StainlessC: build active file (Ctrl+Alt+B)';
        buildStatusBar.command = 'sclang.buildActive';
        buildStatusBar.show();
        cleanStatusBar.text = '$(trash) Clear';
        cleanStatusBar.tooltip = 'StainlessC: clear build output';
        cleanStatusBar.command = 'sclang.clean';
        cleanStatusBar.show();
        rebuildStatusBar.text = '$(refresh) Rebuild';
        rebuildStatusBar.tooltip = 'StainlessC: rebuild active file or project (Ctrl+Alt+R)';
        rebuildStatusBar.command = 'sclang.rebuild';
        rebuildStatusBar.show();
        const programmer = String(config.get('programmer') || '').trim();
        flashStatusBar.text = '$(zap) Flash';
        flashStatusBar.tooltip = programmer
            ? `StainlessC: build and flash (programmer: ${programmer})`
            : 'StainlessC: build and flash';
        flashStatusBar.command = 'sclang.flash';
        flashStatusBar.show();
    } else {
        buildStatusBar.hide();
        cleanStatusBar.hide();
        rebuildStatusBar.hide();
        flashStatusBar.hide();
    }

    const projectFile = activeUri
        ? findProjectForUri(activeUri)
        : findWorkspaceProjectFile();
    if (projectStatusBar) {
        if (projectFile) {
            projectStatusBar.show();
        } else {
            projectStatusBar.hide();
        }
    }
    vscode.commands.executeCommand('setContext', 'sclang.projectAvailable', Boolean(projectFile));
}

function showSettingsAction() {
    return 'Open Settings';
}

async function reportMissingTool(toolPath, setting) {
    const action = await vscode.window.showErrorMessage(
        `StainlessC: tool not found: ${toolPath}. Check the "${setting}" setting.`,
        showSettingsAction()
    );
    if (action === showSettingsAction()) {
        await vscode.commands.executeCommand('workbench.action.openSettings', setting);
    }
}

async function generateImageFile(
    objcopyPath,
    format,
    elfPath,
    outputPath,
    environment,
    cwd,
    progress,
    label
) {
    progress.report({ message: `Generating ${label}...` });
    const objcopyArgs = compiler.buildObjcopyArguments(format, elfPath, outputPath);
    outputChannel.appendLine(formatCommand(objcopyPath, objcopyArgs));
    const result = await compiler.runProcess(
        objcopyPath,
        objcopyArgs,
        { cwd, env: environment }
    );
    logProcessOutput(result);
    if (result.spawnError) {
        const action = await vscode.window.showErrorMessage(
            `StainlessC: cannot start ${objcopyPath}: ${result.spawnError.message}`,
            showSettingsAction()
        );
        if (action === showSettingsAction()) {
            await vscode.commands.executeCommand(
                'workbench.action.openSettings',
                'sclang.toolchainPath'
            );
        }
        return false;
    }
    if (result.code !== 0) {
        outputChannel.show(true);
        vscode.window.showErrorMessage(
            'StainlessC: avr-objcopy failed. See the StainlessC output channel.'
        );
        return false;
    }
    return true;
}

async function generateListingFile(
    objdumpPath,
    elfPath,
    outputPath,
    environment,
    cwd,
    progress,
    label
) {
    progress.report({ message: `Generating ${label}...` });
    const objdumpArgs = compiler.buildObjdumpArguments(elfPath);
    outputChannel.appendLine(formatCommand(objdumpPath, objdumpArgs));
    const result = await compiler.runProcess(
        objdumpPath,
        objdumpArgs,
        { cwd, env: environment }
    );
    if (result.stderr && result.stderr.trim()) {
        outputChannel.appendLine(result.stderr.trimEnd());
    }
    if (result.spawnError) {
        const action = await vscode.window.showErrorMessage(
            `StainlessC: cannot start ${objdumpPath}: ${result.spawnError.message}`,
            showSettingsAction()
        );
        if (action === showSettingsAction()) {
            await vscode.commands.executeCommand(
                'workbench.action.openSettings',
                'sclang.toolchainPath'
            );
        }
        return false;
    }
    if (result.code !== 0) {
        outputChannel.show(true);
        vscode.window.showErrorMessage(
            'StainlessC: avr-objdump failed. See the StainlessC output channel.'
        );
        return false;
    }
    try {
        fs.writeFileSync(outputPath, result.stdout, 'utf8');
    } catch (error) {
        vscode.window.showErrorMessage(
            `StainlessC: cannot write ${outputPath}: ${error.message}`
        );
        return false;
    }
    return true;
}

async function buildActive(argument, options) {
    const debug = Boolean(options && options.debug);
    if (isBuilding) {
        vscode.window.showInformationMessage('StainlessC: a build is already running.');
        return;
    }
    if (isFlashing) {
        vscode.window.showInformationMessage('StainlessC: flashing is already running.');
        return;
    }

    const sourceUri = resolveSourceUri(argument);
    if (!sourceUri || !isBuildable(sourceUri)) {
        vscode.window.showErrorMessage(
            'StainlessC: open a .c, .scl or .sclang source file first.'
        );
        return;
    }

    const sourcePath = sourceUri.fsPath;
    const sourceDir = path.dirname(sourcePath);
    const config = getConfiguration(sourceUri);
    const toolchainPath = compiler.resolveToolchainPath(config.get('toolchainPath'));
    const msys2BinPath = String(config.get('msys2BinPath') || '').trim();
    const mcu = config.get('mcu') || 'atmega328pb';
    const optimization = debug ? '-O0' : (config.get('optimization') || '-Os');
    const extraFlags = [
        ...(config.get('extraCompilerFlags') || []),
        ...(debug ? ['-g', '-gdwarf-4'] : [])
    ];
    const generateHex = debug
        ? false
        : (options && options.forceHex
            ? true
            : config.get('generateHex') !== false);
    const generateBin = debug
        ? false
        : config.get('generateBin') !== false;
    const generateLss = debug
        ? false
        : config.get('generateLss') !== false;
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(sourceUri);
    const workspaceRoot = workspaceFolder ? workspaceFolder.uri.fsPath : undefined;

    const compilerPath = compiler.findTool(toolchainPath, 'avr-gcc');
    const objcopyPath = compiler.findTool(toolchainPath, 'avr-objcopy');
    const objdumpPath = compiler.findTool(toolchainPath, 'avr-objdump');
    if (!fs.existsSync(compilerPath)) {
        await reportMissingTool(compilerPath, 'sclang.toolchainPath');
        return;
    }
    if ((generateHex || generateBin) && !fs.existsSync(objcopyPath)) {
        await reportMissingTool(objcopyPath, 'sclang.toolchainPath');
        return;
    }
    if (generateLss && !fs.existsSync(objdumpPath)) {
        await reportMissingTool(objdumpPath, 'sclang.toolchainPath');
        return;
    }

    let outputs = compiler.getOutputPaths(
        sourcePath,
        config.get('outputDirectory'),
        workspaceRoot
    );
    if (debug) {
        outputs = {
            ...outputs,
            elfPath: outputs.elfPath.replace(/\.elf$/i, '-debug.elf'),
            hexPath: outputs.hexPath.replace(/\.hex$/i, '-debug.hex'),
            binPath: outputs.binPath.replace(/\.bin$/i, '-debug.bin'),
            lssPath: outputs.lssPath.replace(/\.lss$/i, '-debug.lss')
        };
    }
    try {
        fs.mkdirSync(outputs.outDir, { recursive: true });
    } catch (error) {
        vscode.window.showErrorMessage(
            `StainlessC: cannot create output directory ${outputs.outDir}: ${error.message}`
        );
        return;
    }

    outputChannel.clear();
    outputChannel.appendLine(
        `[StainlessC] ${path.basename(sourcePath)} -> ${mcu} (${optimization})`
    );

    diagnosticsCollection.clear();
    isBuilding = true;
    try {
        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `StainlessC: ${path.basename(sourcePath)} (${mcu})`,
                cancellable: false
            },
            async progress => {
                progress.report({ message: 'Compiling...' });
                const environment = compiler.buildEnvironment(toolchainPath, msys2BinPath);
                const compileArgs = compiler.buildCompilerArguments({
                    mcu,
                    optimization,
                    extraFlags,
                    outputPath: outputs.elfPath,
                    sourcePath
                });

                outputChannel.appendLine(
                    formatCommand(compilerPath, compileArgs)
                );

                const compileResult = await compiler.runProcess(
                    compilerPath,
                    compileArgs,
                    { cwd: sourceDir, env: environment }
                );
                logProcessOutput(compileResult);
                applyDiagnostics(compileResult, sourceDir);

                if (compileResult.spawnError) {
                    const action = await vscode.window.showErrorMessage(
                        `StainlessC: cannot start ${compilerPath}: ${compileResult.spawnError.message}`,
                        showSettingsAction()
                    );
                    if (action === showSettingsAction()) {
                        await vscode.commands.executeCommand(
                            'workbench.action.openSettings',
                            'sclang.toolchainPath'
                        );
                    }
                    return;
                }
                if (compileResult.code !== 0) {
                    outputChannel.show(true);
                    vscode.window.showErrorMessage(
                        'StainlessC: build failed. See Problems and the StainlessC output channel.'
                    );
                    return;
                }

                if (generateHex) {
                    if (!await generateImageFile(
                        objcopyPath, 'ihex', outputs.elfPath, outputs.hexPath,
                        environment, sourceDir, progress, 'HEX'
                    )) {
                        return;
                    }
                }
                if (generateBin) {
                    if (!await generateImageFile(
                        objcopyPath, 'binary', outputs.elfPath, outputs.binPath,
                        environment, sourceDir, progress, 'BIN'
                    )) {
                        return;
                    }
                }
                if (generateLss) {
                    if (!await generateListingFile(
                        objdumpPath, outputs.elfPath, outputs.lssPath,
                        environment, sourceDir, progress, 'LSS'
                    )) {
                        return;
                    }
                }

                outputChannel.appendLine(`[StainlessC] ELF: ${outputs.elfPath}`);
                if (generateHex) {
                    outputChannel.appendLine(`[StainlessC] HEX: ${outputs.hexPath}`);
                }
                if (generateBin) {
                    outputChannel.appendLine(`[StainlessC] BIN: ${outputs.binPath}`);
                }
                if (generateLss) {
                    outputChannel.appendLine(`[StainlessC] LSS: ${outputs.lssPath}`);
                }
                outputChannel.appendLine('[StainlessC] Build finished.');

                const actions = [];
                if (generateHex) {
                    actions.push('Open HEX');
                }
                if (generateBin) {
                    actions.push('Reveal BIN');
                }
                if (generateLss) {
                    actions.push('Open LSS');
                }
                vscode.window
                    .showInformationMessage(
                        `StainlessC: build finished — ${path.basename(sourcePath)} (${mcu})`,
                        ...actions
                    )
                    .then(async action => {
                        if (action === 'Open HEX') {
                            try {
                                const document = await vscode.workspace.openTextDocument(
                                    vscode.Uri.file(outputs.hexPath)
                                );
                                await vscode.window.showTextDocument(document, {
                                    preview: true
                                });
                            } catch (error) {
                                vscode.window.showErrorMessage(
                                    `StainlessC: cannot open ${outputs.hexPath}: ${error.message}`
                                );
                            }
                        } else if (action === 'Reveal BIN') {
                            try {
                                await vscode.commands.executeCommand(
                                    'revealFileInOS',
                                    vscode.Uri.file(outputs.binPath)
                                );
                            } catch (error) {
                                vscode.window.showErrorMessage(
                                    `StainlessC: cannot reveal ${outputs.binPath}: ${error.message}`
                                );
                            }
                        } else if (action === 'Open LSS') {
                            try {
                                const document = await vscode.workspace.openTextDocument(
                                    vscode.Uri.file(outputs.lssPath)
                                );
                                await vscode.window.showTextDocument(document, {
                                    preview: true
                                });
                            } catch (error) {
                                vscode.window.showErrorMessage(
                                    `StainlessC: cannot open ${outputs.lssPath}: ${error.message}`
                                );
                            }
                        }
                    });
            }
        );
    } finally {
        isBuilding = false;
    }
}

async function buildDebug(argument) {
    const sourceUri = resolveSourceUri(argument);
    if (!sourceUri || !isBuildable(sourceUri)) {
        vscode.window.showErrorMessage(
            'StainlessC: open a .c, .scl or .sclang source file first.'
        );
        return;
    }
    const manifestPath = findProjectForUri(sourceUri);
    if (manifestPath) {
        await buildProject(sourceUri, { debug: true });
    } else {
        await buildActive(sourceUri, { debug: true });
    }
}

function resolveFlashTarget(uri) {
    if (!uri || uri.scheme !== 'file') {
        return undefined;
    }
    const config = getConfiguration(uri);
    try {
        const projectOutputs = projectOutputsForUri(uri);
        if (projectOutputs) {
            return {
                kind: 'project',
                uri,
                hexPath: projectOutputs.hexPath,
                mcu: projectOutputs.manifest.mcu || config.get('mcu') || 'atmega328pb'
            };
        }
    } catch (error) {
        return undefined;
    }
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(uri);
    const outputs = compiler.getOutputPaths(
        uri.fsPath,
        config.get('outputDirectory'),
        workspaceFolder ? workspaceFolder.uri.fsPath : undefined
    );
    return {
        kind: 'file',
        uri,
        hexPath: outputs.hexPath,
        mcu: config.get('mcu') || 'atmega328pb'
    };
}

async function promptProgrammerPort(uri) {
    const config = getConfiguration(uri);
    const current = String(config.get('programmerPort') || '').trim();
    const portExample = process.platform === 'win32'
        ? 'COM3'
        : '/dev/cu.usbserial-0001';
    const value = await vscode.window.showInputBox({
        prompt: `Serial port for the AVRDUDE programmer (for example ${portExample})`,
        value: current,
        placeHolder: portExample,
        validateInput: input => input.trim() ? undefined : 'Enter a serial port'
    });
    if (value === undefined) {
        return undefined;
    }
    const port = value.trim();
    if (!port) {
        return undefined;
    }
    await config.update('programmerPort', port, settingsTarget(uri));
    return port;
}

async function pickProgrammer(uri) {
    const config = getConfiguration(uri);
    const current = String(config.get('programmer') || '').trim();
    const picks = avrdude.PROGRAMMERS.map(programmer => ({
        label: programmer.value,
        description: programmer.description + (programmer.value === current ? ' (current)' : ''),
        value: programmer.value,
        serial: programmer.serial
    }));
    if (current && !avrdude.PROGRAMMERS.some(programmer => programmer.value === current)) {
        picks.unshift({
            label: current,
            description: 'Custom programmer (current)',
            value: current,
            serial: avrdude.SERIAL_PROGRAMMERS.has(current)
        });
    }
    picks.push({
        label: 'Custom...',
        description: 'Enter another AVRDUDE programmer id',
        value: '__custom__',
        serial: undefined
    });
    const selection = await vscode.window.showQuickPick(picks, {
        placeHolder: current
            ? `Select AVRDUDE programmer (current: ${current})`
            : 'Select AVRDUDE programmer',
        matchOnDescription: true
    });
    if (!selection) {
        return undefined;
    }
    let programmer = selection.value;
    let serial = selection.serial;
    if (programmer === '__custom__') {
        const input = await vscode.window.showInputBox({
            prompt: 'AVRDUDE programmer id (-c)',
            placeHolder: 'usbasp, arduino, avrispmkII, ...'
        });
        if (input === undefined) {
            return undefined;
        }
        programmer = input.trim();
        if (!programmer) {
            return undefined;
        }
        serial = avrdude.SERIAL_PROGRAMMERS.has(programmer);
    }

    const target = settingsTarget(uri);
    await config.update('programmer', programmer, target);
    let port;
    if (serial === false) {
        await config.update('programmerPort', '', target);
        port = '';
    } else if (serial === true) {
        port = String(config.get('programmerPort') || '').trim();
        if (!port) {
            port = await promptProgrammerPort(uri);
            if (port === undefined) {
                return undefined;
            }
        }
    } else {
        port = String(config.get('programmerPort') || '').trim();
    }
    return { programmer, port };
}

async function ensureFlashSettings(uri) {
    const config = getConfiguration(uri);
    let programmer = String(config.get('programmer') || '').trim();
    let port = String(config.get('programmerPort') || '').trim();
    if (!programmer) {
        const picked = await pickProgrammer(uri);
        if (!picked) {
            return undefined;
        }
        programmer = picked.programmer;
        port = picked.port || '';
    } else if (avrdude.SERIAL_PROGRAMMERS.has(programmer) && !port) {
        port = await promptProgrammerPort(uri);
        if (port === undefined) {
            return undefined;
        }
    }
    return { programmer, port };
}

async function selectProgrammer(argument) {
    const sourceUri = resolveSourceUri(argument);
    const picked = await pickProgrammer(sourceUri);
    if (picked) {
        vscode.window.showInformationMessage(
            `StainlessC: programmer set to ${picked.programmer}` +
            (picked.port ? ` (port ${picked.port})` : '') + '.'
        );
    }
}

async function flashTarget(target) {
    if (isBuilding) {
        vscode.window.showInformationMessage('StainlessC: a build is already running.');
        return;
    }
    if (isFlashing) {
        vscode.window.showInformationMessage('StainlessC: flashing is already running.');
        return;
    }
    isFlashing = true;
    try {
        const flashSettings = await ensureFlashSettings(target.uri);
        if (!flashSettings) {
            return;
        }
        const config = getConfiguration(target.uri);
        const avrdudePath = avrdude.findAvrdudePath(
            String(config.get('avrdudePath') || '').trim(),
            compiler.resolveToolchainPath(config.get('toolchainPath')),
            process.env
        );
        if (!avrdudePath || !fs.existsSync(avrdudePath)) {
            const action = await vscode.window.showErrorMessage(
                'StainlessC: avrdude not found. Install the StainlessC toolchain 0.6.0+ or set sclang.avrdudePath.',
                'Open Settings'
            );
            if (action === 'Open Settings') {
                await vscode.commands.executeCommand(
                    'workbench.action.openSettings',
                    'sclang.avrdudePath'
                );
            }
            return;
        }
        const partOverride = String(config.get('avrdudePart') || '').trim();
        const part = partOverride || avrdude.avrdudePartForMcu(target.mcu);
        if (!part) {
            vscode.window.showErrorMessage('StainlessC: cannot determine AVRDUDE part from sclang.mcu.');
            return;
        }
        if (!fs.existsSync(target.hexPath)) {
            vscode.window.showErrorMessage(
                `StainlessC: HEX not found: ${target.hexPath}. Build the file or project first.`
            );
            return;
        }
        let args;
        try {
            args = avrdude.buildAvrdudeArguments({
                avrdudePath,
                programmer: flashSettings.programmer,
                port: flashSettings.port,
                baudRate: String(config.get('baudRate') || '').trim(),
                mcu: target.mcu,
                part: partOverride,
                hexPath: target.hexPath,
                extraArgs: config.get('avrdudeExtraArgs') || []
            });
        } catch (error) {
            vscode.window.showErrorMessage(`StainlessC: ${error.message}`);
            return;
        }
        const environment = compiler.buildEnvironment(
            compiler.resolveToolchainPath(config.get('toolchainPath')),
            String(config.get('msys2BinPath') || '').trim()
        );
        outputChannel.appendLine(`[StainlessC Flash] ${formatCommand(avrdudePath, args)}`);
        const result = await compiler.runProcess(
            avrdudePath,
            args,
            { cwd: path.dirname(target.hexPath), env: environment }
        );
        logProcessOutput(result);
        if (result.spawnError) {
            vscode.window.showErrorMessage(
                `StainlessC: cannot start ${avrdudePath}: ${result.spawnError.message}`
            );
            return;
        }
        if (result.code !== 0) {
            outputChannel.show(true);
            vscode.window.showErrorMessage(
                'StainlessC: flash failed. See the StainlessC output channel.'
            );
            return;
        }
        vscode.window.showInformationMessage(
            `StainlessC: flash complete (${part} via ${flashSettings.programmer}).`
        );
    } finally {
        isFlashing = false;
    }
}

async function buildAndFlash(argument) {
    if (isBuilding) {
        vscode.window.showInformationMessage('StainlessC: a build is already running.');
        return;
    }
    if (isFlashing) {
        vscode.window.showInformationMessage('StainlessC: flashing is already running.');
        return;
    }
    const sourceUri = resolveSourceUri(argument);
    if (!sourceUri || !isBuildable(sourceUri)) {
        vscode.window.showErrorMessage(
            'StainlessC: open a .c, .scl or .sclang source file first.'
        );
        return;
    }
    const target = resolveFlashTarget(sourceUri);
    if (!target) {
        vscode.window.showErrorMessage('StainlessC: cannot resolve the HEX target.');
        return;
    }
    const previousMtime = fs.existsSync(target.hexPath)
        ? fs.statSync(target.hexPath).mtimeMs
        : 0;
    if (target.kind === 'project') {
        await buildProject(sourceUri, { forceHex: true });
    } else {
        await buildActive(sourceUri, { forceHex: true });
    }
    const currentMtime = fs.existsSync(target.hexPath)
        ? fs.statSync(target.hexPath).mtimeMs
        : 0;
    if (!currentMtime || currentMtime <= previousMtime) {
        vscode.window.showErrorMessage(
            'StainlessC: build did not produce a fresh HEX; flashing cancelled.'
        );
        return;
    }
    await flashTarget(target);
}

async function flashHex(argument) {
    if (isBuilding) {
        vscode.window.showInformationMessage('StainlessC: a build is already running.');
        return;
    }
    if (isFlashing) {
        vscode.window.showInformationMessage('StainlessC: flashing is already running.');
        return;
    }
    const sourceUri = resolveSourceUri(argument);
    if (!sourceUri || !isBuildable(sourceUri)) {
        vscode.window.showErrorMessage(
            'StainlessC: open a .c, .scl or .sclang source file first.'
        );
        return;
    }
    const target = resolveFlashTarget(sourceUri);
    if (!target) {
        vscode.window.showErrorMessage('StainlessC: cannot resolve the HEX target.');
        return;
    }
    if (!fs.existsSync(target.hexPath)) {
        vscode.window.showErrorMessage(
            `StainlessC: HEX not found: ${target.hexPath}. Run Build first.`
        );
        return;
    }
    await flashTarget(target);
}

async function buildProject(argument, options) {
    const debug = Boolean(options && options.debug);
    if (isBuilding) {
        vscode.window.showInformationMessage('StainlessC: a build is already running.');
        return;
    }
    if (isFlashing) {
        vscode.window.showInformationMessage('StainlessC: flashing is already running.');
        return;
    }

    const argumentUri = argument instanceof vscode.Uri ? argument : undefined;
    const activeUri = argumentUri || (vscode.window.activeTextEditor &&
        vscode.window.activeTextEditor.document.uri.scheme === 'file'
        ? vscode.window.activeTextEditor.document.uri
        : undefined);

    let startDirectory;
    if (activeUri) {
        startDirectory = pathIsDirectory(activeUri.fsPath)
            ? activeUri.fsPath
            : path.dirname(activeUri.fsPath);
    } else if (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0) {
        startDirectory = vscode.workspace.workspaceFolders[0].uri.fsPath;
    }
    if (!startDirectory) {
        vscode.window.showErrorMessage(
            'StainlessC: open a project folder or a source file first.'
        );
        return;
    }

    const baseUri = activeUri || vscode.Uri.file(startDirectory);
    const config = getConfiguration(baseUri);
    const projectFileName = projectFileNameFor(baseUri);
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(baseUri);
    const manifestPath = project.findProjectFile(
        startDirectory,
        projectFileName,
        workspaceFolder ? workspaceFolder.uri.fsPath : undefined
    );
    if (!manifestPath) {
        vscode.window.showErrorMessage(
            `StainlessC: ${projectFileName} not found for ${startDirectory}.`
        );
        return;
    }

    let manifest;
    try {
        manifest = project.loadManifest(manifestPath);
    } catch (error) {
        vscode.window.showErrorMessage(`StainlessC: ${error.message}`);
        return;
    }

    const manifestUri = vscode.Uri.file(manifestPath);
    const projectConfig = getConfiguration(manifestUri);
    const projectWorkspace = vscode.workspace.getWorkspaceFolder(manifestUri);
    const workspaceRoot = projectWorkspace ? projectWorkspace.uri.fsPath : undefined;
    const projectDirectory = manifest.directory;
    const toolchainPath = compiler.resolveToolchainPath(projectConfig.get('toolchainPath'));
    const msys2BinPath = String(projectConfig.get('msys2BinPath') || '').trim();
    const mcu = manifest.mcu || projectConfig.get('mcu') || 'atmega328pb';
    const optimization = debug
        ? '-O0'
        : (manifest.optimization || projectConfig.get('optimization') || '-Os');
    const extraFlags = [
        ...(projectConfig.get('extraCompilerFlags') || []),
        ...manifest.compilerFlags,
        ...(debug ? ['-g', '-gdwarf-4'] : [])
    ];
    const generateHex = debug
        ? false
        : (options && options.forceHex
            ? true
            : (manifest.generateHex !== undefined
                ? manifest.generateHex
                : projectConfig.get('generateHex') !== false));
    const generateBin = debug
        ? false
        : (manifest.generateBin !== undefined
            ? manifest.generateBin
            : projectConfig.get('generateBin') !== false);
    const generateLss = debug
        ? false
        : (manifest.generateLss !== undefined
            ? manifest.generateLss
            : projectConfig.get('generateLss') !== false);

    const compilerPath = compiler.findTool(toolchainPath, 'avr-gcc');
    const objcopyPath = compiler.findTool(toolchainPath, 'avr-objcopy');
    const objdumpPath = compiler.findTool(toolchainPath, 'avr-objdump');
    if (!fs.existsSync(compilerPath)) {
        await reportMissingTool(compilerPath, 'sclang.toolchainPath');
        return;
    }
    if ((generateHex || generateBin) && !fs.existsSync(objcopyPath)) {
        await reportMissingTool(objcopyPath, 'sclang.toolchainPath');
        return;
    }
    if (generateLss && !fs.existsSync(objdumpPath)) {
        await reportMissingTool(objdumpPath, 'sclang.toolchainPath');
        return;
    }

    let sources;
    try {
        sources = project.expandSources(projectDirectory, manifest.sources);
    } catch (error) {
        vscode.window.showErrorMessage(`StainlessC: ${error.message}`);
        return;
    }

    const outDir = compiler.resolveOutputDirectory(
        manifest.outputDirectory !== undefined
            ? manifest.outputDirectory
            : projectConfig.get('outputDirectory'),
        projectDirectory,
        workspaceRoot
    );
    const objDir = path.join(outDir, 'obj');
    const outputBase = `${manifest.outputName}${debug ? '-debug' : ''}`;
    const elfPath = path.join(outDir, `${outputBase}.elf`);
    const hexPath = path.join(outDir, `${outputBase}.hex`);
    const binPath = path.join(outDir, `${outputBase}.bin`);
    const lssPath = path.join(outDir, `${outputBase}.lss`);
    const includeDirectories = manifest.includeDirectories
        .map(directory => path.resolve(projectDirectory, directory));

    try {
        fs.mkdirSync(outDir, { recursive: true });
    } catch (error) {
        vscode.window.showErrorMessage(
            `StainlessC: cannot create output directory ${outDir}: ${error.message}`
        );
        return;
    }

    outputChannel.clear();
    outputChannel.appendLine(
        `[StainlessC] project ${manifest.name}: ${sources.length} source(s) -> ${mcu} (${optimization})`
    );
    outputChannel.appendLine(`[StainlessC] project file: ${manifestPath}`);

    diagnosticsCollection.clear();
    isBuilding = true;
    try {
        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `StainlessC: ${manifest.name} (${mcu})`,
                cancellable: false
            },
            async progress => {
                const environment = compiler.buildEnvironment(toolchainPath, msys2BinPath);
                const objectPaths = [];
                const compileOutput = { stdout: '', stderr: '' };
                let failure = false;
                let spawnError;

                for (let index = 0; index < sources.length; index++) {
                    const sourcePath = sources[index];
                    const objectPath = path.join(
                        objDir,
                        project.getObjectRelativePath(projectDirectory, sourcePath)
                    );
                    objectPaths.push(objectPath);

                    try {
                        fs.mkdirSync(path.dirname(objectPath), { recursive: true });
                    } catch (error) {
                        failure = true;
                        outputChannel.appendLine(
                            `[StainlessC] cannot create ${objectPath}: ${error.message}`
                        );
                        break;
                    }

                    progress.report({
                        message: `Compiling ${index + 1}/${sources.length}: ${path.basename(sourcePath)}`
                    });
                    const compileArgs = compiler.buildProjectCompileArguments({
                        mcu,
                        optimization,
                        extraFlags,
                        includeDirectories,
                        outputPath: objectPath,
                        sourcePath
                    });
                    outputChannel.appendLine(formatCommand(compilerPath, compileArgs));
                    const compileResult = await compiler.runProcess(
                        compilerPath,
                        compileArgs,
                        { cwd: projectDirectory, env: environment }
                    );
                    logProcessOutput(compileResult);
                    compileOutput.stdout += compileResult.stdout || '';
                    compileOutput.stderr += compileResult.stderr || '';
                    if (compileResult.spawnError) {
                        spawnError = compileResult.spawnError;
                        failure = true;
                        break;
                    }
                    if (compileResult.code !== 0) {
                        failure = true;
                    }
                }

                applyDiagnostics(compileOutput, projectDirectory);
                if (spawnError) {
                    await vscode.window.showErrorMessage(
                        `StainlessC: cannot start ${compilerPath}: ${spawnError.message}`,
                        showSettingsAction()
                    );
                    return;
                }
                if (failure) {
                    outputChannel.show(true);
                    vscode.window.showErrorMessage(
                        'StainlessC: project build failed. See Problems and the StainlessC output channel.'
                    );
                    return;
                }

                progress.report({ message: 'Linking...' });
                const linkArgs = compiler.buildProjectLinkArguments({
                    mcu,
                    optimization,
                    extraFlags: manifest.linkerFlags,
                    objectPaths,
                    outputPath: elfPath
                });
                outputChannel.appendLine(formatCommand(compilerPath, linkArgs));
                const linkResult = await compiler.runProcess(
                    compilerPath,
                    linkArgs,
                    { cwd: projectDirectory, env: environment }
                );
                logProcessOutput(linkResult);
                if (linkResult.spawnError) {
                    await vscode.window.showErrorMessage(
                        `StainlessC: cannot start ${compilerPath}: ${linkResult.spawnError.message}`,
                        showSettingsAction()
                    );
                    return;
                }
                if (linkResult.code !== 0) {
                    applyDiagnostics(linkResult, projectDirectory);
                    outputChannel.show(true);
                    vscode.window.showErrorMessage(
                        'StainlessC: project link failed. See the StainlessC output channel.'
                    );
                    return;
                }

                if (generateHex) {
                    if (!await generateImageFile(
                        objcopyPath, 'ihex', elfPath, hexPath,
                        environment, projectDirectory, progress, 'HEX'
                    )) {
                        return;
                    }
                }
                if (generateBin) {
                    if (!await generateImageFile(
                        objcopyPath, 'binary', elfPath, binPath,
                        environment, projectDirectory, progress, 'BIN'
                    )) {
                        return;
                    }
                }
                if (generateLss) {
                    if (!await generateListingFile(
                        objdumpPath, elfPath, lssPath,
                        environment, projectDirectory, progress, 'LSS'
                    )) {
                        return;
                    }
                }

                outputChannel.appendLine(`[StainlessC] ELF: ${elfPath}`);
                if (generateHex) {
                    outputChannel.appendLine(`[StainlessC] HEX: ${hexPath}`);
                }
                if (generateBin) {
                    outputChannel.appendLine(`[StainlessC] BIN: ${binPath}`);
                }
                if (generateLss) {
                    outputChannel.appendLine(`[StainlessC] LSS: ${lssPath}`);
                }
                outputChannel.appendLine('[StainlessC] Project build finished.');

                const actions = [];
                if (generateHex) {
                    actions.push('Open HEX');
                }
                if (generateBin) {
                    actions.push('Reveal BIN');
                }
                if (generateLss) {
                    actions.push('Open LSS');
                }
                vscode.window
                    .showInformationMessage(
                        `StainlessC: project build finished — ${manifest.name} (${mcu})`,
                        ...actions
                    )
                    .then(async action => {
                        if (action === 'Open HEX') {
                            try {
                                const document = await vscode.workspace.openTextDocument(
                                    vscode.Uri.file(hexPath)
                                );
                                await vscode.window.showTextDocument(document, {
                                    preview: true
                                });
                            } catch (error) {
                                vscode.window.showErrorMessage(
                                    `StainlessC: cannot open ${hexPath}: ${error.message}`
                                );
                            }
                        } else if (action === 'Reveal BIN') {
                            try {
                                await vscode.commands.executeCommand(
                                    'revealFileInOS',
                                    vscode.Uri.file(binPath)
                                );
                            } catch (error) {
                                vscode.window.showErrorMessage(
                                    `StainlessC: cannot reveal ${binPath}: ${error.message}`
                                );
                            }
                        } else if (action === 'Open LSS') {
                            try {
                                const document = await vscode.workspace.openTextDocument(
                                    vscode.Uri.file(lssPath)
                                );
                                await vscode.window.showTextDocument(document, {
                                    preview: true
                                });
                            } catch (error) {
                                vscode.window.showErrorMessage(
                                    `StainlessC: cannot open ${lssPath}: ${error.message}`
                                );
                            }
                        }
                    });
            }
        );
    } finally {
        isBuilding = false;
    }
}

async function rebuildFirmware(argument) {
    if (isBuilding) {
        vscode.window.showInformationMessage('StainlessC: a build is already running.');
        return;
    }
    if (isFlashing) {
        vscode.window.showInformationMessage('StainlessC: flashing is already running.');
        return;
    }

    const sourceUri = resolveSourceUri(argument);
    if (!sourceUri || !isBuildable(sourceUri)) {
        vscode.window.showErrorMessage(
            'StainlessC: open a .c, .scl or .sclang source file first.'
        );
        return;
    }

    try {
        if (findProjectForUri(sourceUri)) {
            const target = projectOutputsForUri(sourceUri);
            if (!target) {
                vscode.window.showErrorMessage('StainlessC: cannot resolve project build outputs.');
                return;
            }
            for (const file of [target.elfPath, target.hexPath, target.binPath, target.lssPath]) {
                if (fs.existsSync(file)) {
                    fs.rmSync(file, { force: true });
                }
            }
            const objDir = path.join(target.outDir, 'obj');
            if (fs.existsSync(objDir)) {
                fs.rmSync(objDir, { recursive: true, force: true });
            }
            await buildProject(sourceUri);
        } else {
            const config = getConfiguration(sourceUri);
            const workspaceFolder = vscode.workspace.getWorkspaceFolder(sourceUri);
            const outputs = compiler.getOutputPaths(
                sourceUri.fsPath,
                config.get('outputDirectory'),
                workspaceFolder ? workspaceFolder.uri.fsPath : undefined
            );
            for (const file of [outputs.elfPath, outputs.hexPath, outputs.binPath, outputs.lssPath]) {
                if (fs.existsSync(file)) {
                    fs.rmSync(file, { force: true });
                }
            }
            await buildActive(sourceUri);
        }
    } catch (error) {
        vscode.window.showErrorMessage(`StainlessC: rebuild failed: ${error.message}`);
    }
}

async function runSimulator(argument) {
    if (isBuilding) {
        vscode.window.showInformationMessage('StainlessC: a build is already running.');
        return;
    }
    if (isFlashing) {
        vscode.window.showInformationMessage('StainlessC: flashing is already running.');
        return;
    }

    const sourceUri = resolveSourceUri(argument);
    if (!sourceUri || !isBuildable(sourceUri)) {
        vscode.window.showErrorMessage(
            'StainlessC: open a .c, .scl or .sclang source file first.'
        );
        return;
    }

    if (!vscode.workspace.isTrusted) {
        const action = await vscode.window.showErrorMessage(
            'StainlessC: the workspace is not trusted. Trust the workspace to run the AVR-GDB simulator.',
            'Manage Workspace Trust'
        );
        if (action === 'Manage Workspace Trust') {
            await vscode.commands.executeCommand('workbench.trust.manage');
        }
        return;
    }

    const program = debugProgramForUri(sourceUri);
    if (!program) {
        vscode.window.showErrorMessage('StainlessC: cannot resolve the debug ELF path.');
        return;
    }
    const previousMtime = fs.existsSync(program) ? fs.statSync(program).mtimeMs : 0;

    await buildDebug(sourceUri);

    const currentMtime = fs.existsSync(program) ? fs.statSync(program).mtimeMs : 0;
    if (!currentMtime || currentMtime <= previousMtime) {
        vscode.window.showErrorMessage(
            'StainlessC: debug build did not produce a fresh ELF; simulator launch cancelled.'
        );
        return;
    }

    let cwd = path.dirname(sourceUri.fsPath);
    try {
        const manifestPath = findProjectForUri(sourceUri);
        if (manifestPath) {
            cwd = project.loadManifest(manifestPath).directory;
        }
    } catch (error) {
        // Fall back to the source directory.
    }

    const workspaceFolder = vscode.workspace.getWorkspaceFolder(sourceUri);
    outputChannel.appendLine(`[StainlessC] simulator: ${program}`);
    outputChannel.appendLine(`[StainlessC] simulator cwd: ${cwd}`);
    outputChannel.appendLine(`[StainlessC] workspace trusted: ${vscode.workspace.isTrusted}`);
    try {
        const started = await vscode.debug.startDebugging(workspaceFolder, {
            type: 'sclang',
            request: 'launch',
            name: 'StainlessC: AVR-GDB Simulator',
            target: 'simulator',
            stopAtEntry: true,
            program,
            cwd
        });
        if (!started) {
            outputChannel.appendLine(
                '[StainlessC] debug.startDebugging returned false. See Output > StainlessC and the Debug Console.'
            );
            outputChannel.show(true);
            vscode.window.showErrorMessage(
                'StainlessC: could not start the AVR-GDB simulator. See Output > StainlessC for details.'
            );
        }
    } catch (error) {
        outputChannel.appendLine(
            `[StainlessC] simulator start failed: ${error && error.stack ? error.stack : error}`
        );
        outputChannel.show(true);
        vscode.window.showErrorMessage(
            `StainlessC: could not start the AVR-GDB simulator: ${error.message}`
        );
    }
}

async function selectMcu(argument) {
    const sourceUri = resolveSourceUri(argument);
    const config = getConfiguration(sourceUri);
    const current = config.get('mcu') || 'atmega328pb';

    const ordered = [];
    for (const name of PREFERRED_MCUS) {
        if (MCUS.includes(name)) {
            ordered.push(name);
        }
    }
    for (const name of MCUS) {
        if (!ordered.includes(name)) {
            ordered.push(name);
        }
    }
    if (!ordered.includes(current)) {
        ordered.unshift(current);
    }

    const picks = ordered.map(name => ({
        label: name,
        description: name === current ? 'current' : ''
    }));
    const selection = await vscode.window.showQuickPick(picks, {
        placeHolder: `Select AVR8 MCU (current: ${current})`,
        matchOnDescription: true
    });
    if (!selection) {
        return;
    }

    const target = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
    await config.update('mcu', selection.label, target);
    updateStatusBars();
}

function projectNameError(name, parentDirectory) {
    const trimmed = String(name || '').trim();
    if (!trimmed) {
        return 'Enter a project name.';
    }
    if (trimmed === '.' || trimmed === '..') {
        return 'Invalid project name.';
    }
    if (/[<>:"/\\|?*\u0000-\u001f]/.test(trimmed)) {
        return 'The name contains characters that are not allowed in a folder name.';
    }
    if (/[. ]$/.test(trimmed)) {
        return 'The name must not end with a dot or a space.';
    }
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(trimmed)) {
        return 'This name is reserved on Windows.';
    }
    if (fs.existsSync(path.join(parentDirectory, trimmed))) {
        return 'A file or folder with this name already exists.';
    }
    return undefined;
}

async function requestProjectLocation(dialogTitle) {
    const parentSelection = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        openLabel: 'Select Parent Folder',
        title: dialogTitle
    });
    if (!parentSelection || parentSelection.length === 0) {
        return undefined;
    }
    const parentDirectory = parentSelection[0].fsPath;
    const name = await vscode.window.showInputBox({
        prompt: 'Project name',
        value: 'avr8-project',
        validateInput: value => projectNameError(value, parentDirectory)
    });
    if (name === undefined) {
        return undefined;
    }
    const projectName = name.trim();
    const nameError = projectNameError(projectName, parentDirectory);
    if (nameError) {
        vscode.window.showErrorMessage(`StainlessC: ${nameError}`);
        return undefined;
    }
    return {
        parentDirectory,
        projectName,
        projectDirectory: path.join(parentDirectory, projectName)
    };
}

async function showCreatedProject(projectName, projectDirectory, mainSourcePath, kind) {
    const mainFileName = path.basename(mainSourcePath);
    const action = await vscode.window.showInformationMessage(
        `StainlessC: ${kind} "${projectName}" created at ${projectDirectory}`,
        'Open Project',
        `Open ${mainFileName}`
    );
    if (action === 'Open Project') {
        await vscode.commands.executeCommand(
            'vscode.openFolder',
            vscode.Uri.file(projectDirectory),
            true
        );
    } else if (action === `Open ${mainFileName}`) {
        try {
            const document = await vscode.workspace.openTextDocument(
                vscode.Uri.file(mainSourcePath)
            );
            await vscode.window.showTextDocument(document);
        } catch (error) {
            vscode.window.showErrorMessage(
                `StainlessC: cannot open ${mainFileName}: ${error.message}`
            );
        }
    }
}

async function createProjectWithSource(dialogTitle, kind, mainSource) {
    const location = await requestProjectLocation(dialogTitle);
    if (!location) {
        return;
    }
    const { parentDirectory, projectName, projectDirectory } = location;
    const sourceDirectory = path.join(projectDirectory, 'src');
    const mainSourcePath = path.join(sourceDirectory, projectTemplate.MAIN_FILE_NAME);
    const mcu = String(
        getConfiguration(vscode.Uri.file(parentDirectory)).get('mcu') ||
        projectTemplate.DEFAULT_MCU
    ).trim() || projectTemplate.DEFAULT_MCU;

    let created = false;
    try {
        fs.mkdirSync(projectDirectory);
        created = true;
        fs.mkdirSync(sourceDirectory);
        fs.writeFileSync(
            path.join(projectDirectory, 'sclang.project.json'),
            projectTemplate.createManifest({ name: projectName, mcu }),
            'utf8'
        );
        fs.writeFileSync(mainSourcePath, mainSource, 'utf8');
        fs.writeFileSync(
            path.join(projectDirectory, 'README.md'),
            projectTemplate.createReadme({ name: projectName, mcu }),
            'utf8'
        );
        fs.writeFileSync(
            path.join(projectDirectory, '.gitignore'),
            projectTemplate.createGitignore(),
            'utf8'
        );
    } catch (error) {
        if (created) {
            try {
                fs.rmSync(projectDirectory, { recursive: true, force: true });
            } catch (cleanupError) {
                // Ignore cleanup errors and report the original failure.
            }
        }
        vscode.window.showErrorMessage(
            `StainlessC: cannot create ${kind}: ${error.message}`
        );
        return;
    }

    await showCreatedProject(projectName, projectDirectory, mainSourcePath, kind);
}

async function createProject() {
    await createProjectWithSource(
        'StainlessC: Select Parent Folder for New Project',
        'project',
        projectTemplate.createMainSource()
    );
}

async function createEmptyProject() {
    await createProjectWithSource(
        'StainlessC: Select Parent Folder for Empty Project',
        'empty project',
        projectTemplate.createEmptyMainSource()
    );
}

function resolveBlockingReportTarget(argument) {
    const activeUri = resolveSourceUri(argument);
    const activeBuildable = Boolean(activeUri && isBuildable(activeUri));
    const manifestPath = activeBuildable
        ? findProjectForUri(activeUri)
        : findWorkspaceProjectFile();

    if (manifestPath) {
        let manifest;
        try {
            manifest = project.loadManifest(manifestPath);
        } catch (error) {
            vscode.window.showErrorMessage(`StainlessC: ${error.message}`);
            return undefined;
        }

        const manifestUri = vscode.Uri.file(manifestPath);
        const config = getConfiguration(manifestUri);
        const sources = (() => {
            try {
                return project.expandSources(manifest.directory, manifest.sources);
            } catch (error) {
                vscode.window.showErrorMessage(`StainlessC: ${error.message}`);
                return undefined;
            }
        })();
        if (!sources) {
            return undefined;
        }

        const flagEntries = [
            ...(config.get('extraCompilerFlags') || []).map(value => ({
                value,
                source: 'sclang.extraCompilerFlags'
            })),
            ...(manifest.compilerFlags || []).map(value => ({
                value,
                source: 'sclang.project.json'
            }))
        ];

        return {
            kind: 'project',
            label: `project "${manifest.name}" (${sources.length} source${sources.length === 1 ? '' : 's'})`,
            projectName: manifest.name,
            mcu: manifest.mcu || config.get('mcu') || 'atmega328pb',
            optimization: manifest.optimization || config.get('optimization') || '-Os',
            flagEntries,
            extraFlags: flagEntries.map(entry => entry.value),
            includeDirectories: (manifest.includeDirectories || [])
                .map(directory => path.resolve(manifest.directory, directory)),
            sources,
            cwd: manifest.directory,
            toolchainPath: compiler.resolveToolchainPath(config.get('toolchainPath')),
            msys2BinPath: String(config.get('msys2BinPath') || '').trim()
        };
    }

    if (!activeBuildable) {
        vscode.window.showErrorMessage(
            'StainlessC: open a .sclang/.scl/.c source file or a project with ' +
            'sclang.project.json first.'
        );
        return undefined;
    }

    const sourcePath = activeUri.fsPath;
    const config = getConfiguration(activeUri);
    const flagEntries = (config.get('extraCompilerFlags') || []).map(value => ({
        value,
        source: 'sclang.extraCompilerFlags'
    }));

    return {
        kind: 'file',
        label: path.basename(sourcePath),
        mcu: config.get('mcu') || 'atmega328pb',
        optimization: config.get('optimization') || '-Os',
        flagEntries,
        extraFlags: flagEntries.map(entry => entry.value),
        includeDirectories: [],
        sources: [sourcePath],
        cwd: path.dirname(sourcePath),
        toolchainPath: compiler.resolveToolchainPath(config.get('toolchainPath')),
        msys2BinPath: String(config.get('msys2BinPath') || '').trim()
    };
}

async function runBlockingReport(argument) {
    if (isBuilding) {
        vscode.window.showInformationMessage('StainlessC: a build is already running.');
        return;
    }
    if (isFlashing) {
        vscode.window.showInformationMessage('StainlessC: flashing is already running.');
        return;
    }

    const target = resolveBlockingReportTarget(argument);
    if (!target) {
        return;
    }

    const compilerPath = compiler.findTool(target.toolchainPath, 'avr-gcc');
    if (!fs.existsSync(compilerPath)) {
        await reportMissingTool(compilerPath, 'sclang.toolchainPath');
        return;
    }

    const fCpuInfo = blockingReport.extractFcpu(target.flagEntries);
    const environment = compiler.buildEnvironment(target.toolchainPath, target.msys2BinPath);
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sclang-blocking-'));
    const assemblies = [];
    let failed = false;

    try {
        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: 'StainlessC: Blocking Report',
                cancellable: false
            },
            async progress => {
                for (let index = 0; index < target.sources.length; index++) {
                    const sourcePath = target.sources[index];
                    progress.report({
                        message: `Analyzing ${index + 1}/${target.sources.length}: ${path.basename(sourcePath)}`
                    });
                    const outputPath = path.join(tempDir, `source-${index}.s`);
                    const result = await compiler.runProcess(
                        compilerPath,
                        compiler.buildAssemblyArguments({
                            mcu: target.mcu,
                            optimization: target.optimization,
                            extraFlags: [...target.extraFlags, '-g1'],
                            includeDirectories: target.includeDirectories,
                            outputPath,
                            sourcePath
                        }),
                        { cwd: target.cwd, env: environment }
                    );

                    if (result.spawnError) {
                        outputChannel.clear();
                        outputChannel.appendLine(
                            `[StainlessC] Blocking report: cannot start ${compilerPath}`
                        );
                        outputChannel.appendLine(result.spawnError.message);
                        outputChannel.show(true);
                        failed = true;
                        return;
                    }

                    if (result.code !== 0) {
                        outputChannel.clear();
                        outputChannel.appendLine(
                            `[StainlessC] Blocking report: compilation failed for ${sourcePath}`
                        );
                        logProcessOutput(result);
                        outputChannel.show(true);
                        applyDiagnostics(result, target.cwd);
                        failed = true;
                        return;
                    }

                    assemblies.push({
                        file: sourcePath,
                        text: fs.readFileSync(outputPath, 'utf8')
                    });
                }
            }
        );

        if (failed) {
            return;
        }

        const analysis = blockingReport.analyzeBlockingFiles(assemblies, { fCpuInfo });
        let vectorNames;
        if (analysis.regions.some(region =>
            /^__vector_\d+(?:\..*)?$/.test(region.functionName)
        )) {
            try {
                vectorNames = await compiler.queryAvrVectorNames(
                    compilerPath,
                    target.mcu,
                    {
                        cwd: target.cwd,
                        env: environment
                    }
                );
            } catch (error) {
                vectorNames = undefined;
            }
        }
        const lines = blockingReport.formatBlockingReport(analysis, {
            target: `${target.mcu}, ${target.optimization}`,
            label: target.label,
            prefix: '[StainlessC]',
            baseDirectory: target.cwd,
            vectorNames
        });

        outputChannel.clear();
        for (const line of lines) {
            outputChannel.appendLine(line);
        }
        outputChannel.show(true);
    } catch (error) {
        vscode.window.showErrorMessage(
            `StainlessC: blocking report failed: ${error.message}`
        );
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
}

async function cleanOutput(argument) {
    const sourceUri = resolveSourceUri(argument);
    if (!sourceUri || !isBuildable(sourceUri)) {
        vscode.window.showErrorMessage(
            'StainlessC: open a .c, .scl or .sclang source file first.'
        );
        return;
    }

    let files;
    let objDirectory;
    try {
        if (findProjectForUri(sourceUri)) {
            const target = projectOutputsForUri(sourceUri);
            if (!target) {
                vscode.window.showErrorMessage(
                    'StainlessC: cannot resolve project build outputs.'
                );
                return;
            }
            files = [target.elfPath, target.hexPath, target.binPath, target.lssPath];
            objDirectory = path.join(target.outDir, 'obj');
        } else {
            const config = getConfiguration(sourceUri);
            const workspaceFolder = vscode.workspace.getWorkspaceFolder(sourceUri);
            const outputs = compiler.getOutputPaths(
                sourceUri.fsPath,
                config.get('outputDirectory'),
                workspaceFolder ? workspaceFolder.uri.fsPath : undefined
            );
            files = [outputs.elfPath, outputs.hexPath, outputs.binPath, outputs.lssPath];
        }
    } catch (error) {
        vscode.window.showErrorMessage(
            `StainlessC: cannot resolve build outputs: ${error.message}`
        );
        return;
    }

    let removedFiles = 0;
    for (const file of files) {
        if (!fs.existsSync(file)) {
            continue;
        }
        try {
            fs.rmSync(file, { force: true });
            removedFiles++;
        } catch (error) {
            vscode.window.showErrorMessage(
                `StainlessC: cannot remove ${file}: ${error.message}`
            );
            return;
        }
    }

    let removedObjectDirectory = false;
    if (objDirectory && fs.existsSync(objDirectory)) {
        try {
            fs.rmSync(objDirectory, { recursive: true, force: true });
            removedObjectDirectory = true;
        } catch (error) {
            vscode.window.showErrorMessage(
                `StainlessC: cannot remove ${objDirectory}: ${error.message}`
            );
            return;
        }
    }

    const removed = [];
    if (removedFiles > 0) {
        removed.push(`${removedFiles} file(s)`);
    }
    if (removedObjectDirectory) {
        removed.push('obj directory');
    }
    if (removed.length > 0) {
        vscode.window.showInformationMessage(
            `StainlessC: cleared ${removed.join(' and ')}.`
        );
    } else {
        vscode.window.showInformationMessage('StainlessC: no build output to clear.');
    }
}

function fullDocumentRange(document) {
    return new vscode.Range(
        new vscode.Position(0, 0),
        document.positionAt(document.getText().length)
    );
}

async function formatDocumentText(document) {
    const settings = getConfiguration(document.uri);
    const toolchainPath = compiler.resolveToolchainPath(settings.get('toolchainPath'));
    const formatterPath = formatter.findFormatter(toolchainPath);
    if (!formatterPath || !fs.existsSync(formatterPath)) {
        vscode.window.showErrorMessage(
            `StainlessC: sclang-format not found: ${formatterPath}. ` +
            'Install or update the toolchain, or check sclang.toolchainPath.'
        );
        return undefined;
    }

    const env = compiler.buildEnvironment(
        toolchainPath,
        settings.get('msys2BinPath')
    );
    const cwd = document.uri && document.uri.scheme === 'file'
        ? path.dirname(document.uri.fsPath)
        : undefined;
    let result;
    try {
        result = await formatter.formatText(document.getText(), {
            toolchainPath,
            env,
            cwd
        });
    } catch (error) {
        outputChannel.appendLine(`[StainlessC Format] ${formatterPath}`);
        outputChannel.appendLine(String(error));
        vscode.window.showErrorMessage(
            'StainlessC: formatting failed. See Output > StainlessC for details.'
        );
        return undefined;
    }

    if (!result.ok) {
        outputChannel.appendLine(`[StainlessC Format] ${formatterPath}`);
        if (result.stderr) {
            outputChannel.appendLine(result.stderr.trimEnd());
        }
        if (result.spawnError && !result.stderr) {
            outputChannel.appendLine(String(result.spawnError));
        }
        vscode.window.showErrorMessage(
            'StainlessC: formatting failed. See Output > StainlessC for details.'
        );
        return undefined;
    }

    return result.text;
}

async function formatDocumentEdits(document) {
    const formatted = await formatDocumentText(document);
    if (formatted === undefined || formatted === document.getText()) {
        return [];
    }
    return [vscode.TextEdit.replace(fullDocumentRange(document), formatted)];
}

async function formatActiveDocument() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        vscode.window.showInformationMessage('StainlessC: no active editor.');
        return;
    }

    const document = editor.document;
    const extension = document.uri && document.uri.scheme === 'file'
        ? path.extname(document.uri.fsPath).toLowerCase()
        : '';
    if (document.languageId !== 'sclang' &&
        document.languageId !== 'c' &&
        document.languageId !== 'cpp' &&
        !compiler.SOURCE_EXTENSIONS.includes(extension)) {
        vscode.window.showInformationMessage(
            'StainlessC: the active file is not a StainlessC source file.'
        );
        return;
    }

    const formatted = await formatDocumentText(document);
    if (formatted === undefined) {
        return;
    }
    if (formatted === document.getText()) {
        vscode.window.showInformationMessage(
            'StainlessC: document is already formatted.'
        );
        return;
    }

    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, fullDocumentRange(document), formatted);
    if (!await vscode.workspace.applyEdit(edit)) {
        vscode.window.showErrorMessage(
            'StainlessC: could not apply formatting edits.'
        );
    }
}

function startLanguageServer(context) {
    const serverModule = context.asAbsolutePath(path.join('out', 'server.js'));
    const serverOptions = {
        run: {
            module: serverModule,
            transport: TransportKind.ipc
        },
        debug: {
            module: serverModule,
            transport: TransportKind.ipc,
            options: {
                execArgv: ['--nolazy', '--inspect=6009']
            }
        }
    };
    const clientOptions = {
        documentSelector: [
            { scheme: 'file', language: 'sclang' }
        ],
        synchronize: {
            configurationSection: 'sclang'
        },
        outputChannel
    };
    languageClient = new LanguageClient(
        'sclang',
        'StainlessC Language Server',
        serverOptions,
        clientOptions
    );
    context.subscriptions.push(languageClient);
    languageClient.start().catch(error => {
        outputChannel.appendLine(`[StainlessC LSP] ${error && error.stack ? error.stack : error}`);
    });
}

function projectOutputsForUri(uri) {
    if (!uri || uri.scheme !== 'file') {
        return undefined;
    }
    const manifestPath = findProjectForUri(uri);
    if (!manifestPath) {
        return undefined;
    }
    const manifest = project.loadManifest(manifestPath);
    const config = getConfiguration(uri);
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(uri);
    const outDir = compiler.resolveOutputDirectory(
        manifest.outputDirectory !== undefined
            ? manifest.outputDirectory
            : config.get('outputDirectory'),
        manifest.directory,
        workspaceFolder ? workspaceFolder.uri.fsPath : undefined
    );
    return {
        manifestPath,
        manifest,
        outDir,
        elfPath: path.join(outDir, `${manifest.outputName}.elf`),
        hexPath: path.join(outDir, `${manifest.outputName}.hex`),
        binPath: path.join(outDir, `${manifest.outputName}.bin`),
        lssPath: path.join(outDir, `${manifest.outputName}.lss`)
    };
}

function debugProgramForUri(uri) {
    if (!uri || uri.scheme !== 'file') {
        return undefined;
    }
    try {
        const projectOutputs = projectOutputsForUri(uri);
        if (projectOutputs) {
            return projectOutputs.elfPath.replace(/\.elf$/i, '-debug.elf');
        }
    } catch (error) {
        // Fall through to single-file path.
    }
    const config = getConfiguration(uri);
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(uri);
    const outputs = compiler.getOutputPaths(
        uri.fsPath,
        config.get('outputDirectory'),
        workspaceFolder ? workspaceFolder.uri.fsPath : undefined
    );
    return outputs.elfPath.replace(/\.elf$/i, '-debug.elf');
}

class SclangDebugConfigurationProvider {
    provideDebugConfigurations(folder, token) {
        return [
            {
                type: 'sclang',
                request: 'launch',
                name: 'StainlessC: AVR-GDB Simulator',
                target: 'simulator',
                stopAtEntry: true
            },
            {
                type: 'sclang',
                request: 'launch',
                name: 'StainlessC: AVR-GDB Remote',
                target: 'remote',
                remote: 'localhost:1234',
                stopAtEntry: true
            }
        ];
    }

    resolveDebugConfiguration(folder, config, token) {
        const editor = vscode.window.activeTextEditor;
        const activeUri = editor && editor.document.uri.scheme === 'file'
            ? editor.document.uri
            : undefined;
        if (!config.type && !config.request && !config.name) {
            config.type = 'sclang';
            config.request = 'launch';
            config.name = 'StainlessC: Debug Active File';
            config.target = 'simulator';
            config.stopAtEntry = true;
        }
        if (!config.program) {
            config.program = debugProgramForUri(activeUri);
        }
        if (config.program && activeUri) {
            const settings = getConfiguration(activeUri);
            if (!config.gdbPath) {
                const configuredGdb = String(settings.get('gdbPath') || '').trim();
                if (configuredGdb) {
                    config.gdbPath = configuredGdb;
                } else {
                    const toolchainPath = compiler.resolveToolchainPath(settings.get('toolchainPath'));
                    const bundledGdb = compiler.findTool(toolchainPath, 'avr-gdb');
                    if (bundledGdb && fs.existsSync(bundledGdb)) {
                        config.gdbPath = bundledGdb;
                    }
                }
            }
            if (!config.cwd && activeUri) {
                config.cwd = path.dirname(activeUri.fsPath);
            }
        }
        return config;
    }
}

class SclangDebugAdapterFactory {
    constructor(context) {
        this.context = context;
    }

    createDebugAdapterDescriptor(session, executable) {
        const adapterPath = this.context.asAbsolutePath(
            path.join('out', 'debugAdapter.js')
        );
        return new vscode.DebugAdapterExecutable(
            process.execPath,
            [adapterPath],
            {
                env: {
                    ...process.env,
                    ELECTRON_RUN_AS_NODE: '1'
                }
            }
        );
    }
}

function activate(context) {
    outputChannel = vscode.window.createOutputChannel('StainlessC');
    diagnosticsCollection = vscode.languages.createDiagnosticCollection('sclang');

    mcuStatusBar = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Right,
        100
    );
    flashStatusBar = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Right,
        99
    );
    flashStatusBar.text = '$(zap) Flash';
    flashStatusBar.tooltip = 'StainlessC: build and flash';
    flashStatusBar.command = 'sclang.flash';
    buildStatusBar = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Right,
        101
    );
    cleanStatusBar = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Right,
        100.75
    );
    cleanStatusBar.text = '$(trash) Clear';
    cleanStatusBar.tooltip = 'StainlessC: clear build output';
    cleanStatusBar.command = 'sclang.clean';
    rebuildStatusBar = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Right,
        100.5
    );
    rebuildStatusBar.text = '$(refresh) Rebuild';
    rebuildStatusBar.tooltip = 'StainlessC: rebuild active file or project (Ctrl+Alt+R)';
    rebuildStatusBar.command = 'sclang.rebuild';
    projectStatusBar = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Right,
        102
    );
    projectStatusBar.text = '$(rocket) Project';
    projectStatusBar.tooltip = 'StainlessC: build project (sclang.project.json)';
    projectStatusBar.command = 'sclang.buildProject';

    context.subscriptions.push(
        outputChannel,
        diagnosticsCollection,
        mcuStatusBar,
        flashStatusBar,
        buildStatusBar,
        cleanStatusBar,
        rebuildStatusBar,
        projectStatusBar,
        vscode.commands.registerCommand('sclang.createProject', createProject),
        vscode.commands.registerCommand('sclang.createEmptyProject', createEmptyProject),
        vscode.commands.registerCommand('sclang.buildActive', buildActive),
        vscode.commands.registerCommand('sclang.buildDebug', buildDebug),
        vscode.commands.registerCommand('sclang.buildProject', buildProject),
        vscode.commands.registerCommand('sclang.rebuild', rebuildFirmware),
        vscode.commands.registerCommand('sclang.blockingReport', runBlockingReport),
        vscode.commands.registerCommand('sclang.flash', buildAndFlash),
        vscode.commands.registerCommand('sclang.flashHex', flashHex),
        vscode.commands.registerCommand('sclang.simulate', runSimulator),
        vscode.commands.registerCommand('sclang.selectProgrammer', selectProgrammer),
        vscode.debug.registerDebugConfigurationProvider(
            'sclang',
            new SclangDebugConfigurationProvider()
        ),
        vscode.debug.registerDebugAdapterDescriptorFactory(
            'sclang',
            new SclangDebugAdapterFactory(context)
        ),
        vscode.commands.registerCommand('sclang.selectMcu', selectMcu),
        vscode.commands.registerCommand('sclang.clean', cleanOutput),
        vscode.commands.registerCommand('sclang.formatDocument', formatActiveDocument),
        vscode.languages.registerDocumentFormattingEditProvider(
            { language: 'sclang' },
            {
                provideDocumentFormattingEdits(document) {
                    return formatDocumentEdits(document);
                }
            }
        ),
        vscode.window.onDidChangeActiveTextEditor(updateStatusBars),
        vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration('sclang')) {
                updateStatusBars();
            }
        })
    );

    startLanguageServer(context);

    updateStatusBars();
}

function deactivate() {
    // Resources are disposed through context.subscriptions.
}

module.exports = { activate, deactivate };
