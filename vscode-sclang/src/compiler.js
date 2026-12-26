'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const childProcess = require('child_process');

const SOURCE_EXTENSIONS = ['.c', '.scl', '.sclang'];
const ANSI_ESCAPE = /\x1b\[[0-9;]*m/g;

function defaultToolchainPath() {
    return process.platform === 'win32'
        ? 'C:\\sclang-toolchain'
        : path.join(os.homedir(), 'sclang-toolchain');
}

function expandHome(value) {
    const text = String(value || '').trim();
    if (!text) {
        return '';
    }
    if (text === '~') {
        return os.homedir();
    }
    if (text.startsWith('~/') || text.startsWith('~\\')) {
        return path.join(os.homedir(), text.slice(2));
    }
    return text;
}

function resolveToolchainPath(value) {
    return expandHome(value) || defaultToolchainPath();
}

function findTool(toolchainPath, toolName) {
    const root = resolveToolchainPath(toolchainPath);
    const executable = process.platform === 'win32' ? `${toolName}.exe` : toolName;
    const candidates = [
        path.join(root, 'bin', executable),
        path.join(root, executable)
    ];
    return candidates.find(candidate => fs.existsSync(candidate)) || candidates[0];
}

function buildEnvironment(toolchainPath, msys2BinPath) {
    const environment = { ...process.env };
    const root = resolveToolchainPath(toolchainPath);
    const pathKey = Object.keys(environment).find(key => key.toLowerCase() === 'path') || 'PATH';
    const entries = [path.join(root, 'bin')];
    if (process.platform === 'win32' && msys2BinPath) {
        entries.push(msys2BinPath);
    }
    if (environment[pathKey]) {
        entries.push(environment[pathKey]);
    }
    environment[pathKey] = entries.filter(Boolean).join(path.delimiter);
    return environment;
}

function runProcess(command, args, options) {
    const { cwd, env, input } = options || {};
    return new Promise(resolve => {
        let child;
        try {
            child = childProcess.spawn(command, args, {
                cwd,
                env,
                windowsHide: true
            });
        } catch (error) {
            resolve({
                code: -1,
                signal: null,
                stdout: '',
                stderr: String(error && error.stack ? error.stack : error),
                spawnError: error
            });
            return;
        }

        let stdout = '';
        let stderr = '';
        let settled = false;
        const finish = result => {
            if (!settled) {
                settled = true;
                resolve(result);
            }
        };

        if (input !== undefined && child.stdin) {
            child.stdin.on('error', () => {});
            child.stdin.end(input);
        }

        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', chunk => {
            stdout += chunk;
        });
        child.stderr.on('data', chunk => {
            stderr += chunk;
        });
        child.on('error', error => {
            finish({
                code: -1,
                signal: null,
                stdout,
                stderr,
                spawnError: error
            });
        });
        child.on('close', (code, signal) => {
            finish({ code, signal, stdout, stderr });
        });
    });
}

function parseDiagnostics(text, cwd) {
    const diagnostics = [];
    const diagnosticPattern =
        /^(.+?):(\d+)(?::(\d+))?:\s*(fatal error|error|warning|note):\s*(.*)$/;
    const lines = String(text || '').replace(ANSI_ESCAPE, '').split(/\r?\n/);

    for (const line of lines) {
        const match = diagnosticPattern.exec(line);
        if (!match) {
            continue;
        }
        let file = match[1].trim();
        if (!path.isAbsolute(file) && cwd) {
            file = path.resolve(cwd, file);
        }
        const severity =
            match[4] === 'warning' ? 'warning' :
            match[4] === 'note' ? 'note' : 'error';
        diagnostics.push({
            file,
            line: Math.max(1, parseInt(match[2], 10)),
            column: Math.max(1, parseInt(match[3] || '1', 10)),
            severity,
            message: match[5].trim()
        });
    }
    return diagnostics;
}

function resolveOutputDirectory(value, sourceDir, workspaceFolder) {
    let directory = (value || 'build').trim() || 'build';
    directory = directory.replace(/\$\{workspaceFolder\}/g, workspaceFolder || sourceDir);
    directory = directory.replace(/\$\{fileDirname\}/g, sourceDir);
    return path.isAbsolute(directory)
        ? path.normalize(directory)
        : path.join(sourceDir, directory);
}

function getOutputPaths(sourcePath, outputDirectory, workspaceFolder) {
    const sourceDir = path.dirname(sourcePath);
    const sourceExt = path.extname(sourcePath);
    const baseName = path.basename(sourcePath, sourceExt);
    const outDir = resolveOutputDirectory(outputDirectory, sourceDir, workspaceFolder);
    return {
        sourceDir,
        outDir,
        elfPath: path.join(outDir, `${baseName}.elf`),
        hexPath: path.join(outDir, `${baseName}.hex`),
        binPath: path.join(outDir, `${baseName}.bin`),
        lssPath: path.join(outDir, `${baseName}.lss`)
    };
}

function buildObjcopyArguments(format, inputPath, outputPath) {
    return ['-O', format, inputPath, outputPath];
}

function buildObjdumpArguments(elfPath) {
    return ['-h', '-S', elfPath];
}

function buildCompilerArguments(options) {
    const {
        mcu,
        optimization,
        extraFlags,
        outputPath,
        sourcePath
    } = options;
    return [
        '-x', 'c',
        `-mmcu=${mcu}`,
        optimization,
        '-Wall',
        '-fsclang',
        '-fdiagnostics-color=never',
        ...(extraFlags || []),
        '-o', outputPath,
        sourcePath
    ];
}

function buildAssemblyArguments(options) {
    const {
        mcu,
        optimization,
        extraFlags,
        includeDirectories,
        outputPath,
        sourcePath
    } = options;
    return [
        '-x', 'c',
        `-mmcu=${mcu}`,
        optimization,
        '-Wall',
        '-fsclang',
        '-fdiagnostics-color=never',
        ...(includeDirectories || []).map(directory => `-I${directory}`),
        ...(extraFlags || []),
        '-S',
        sourcePath,
        '-o', outputPath
    ];
}

function buildProjectCompileArguments(options) {
    const {
        mcu,
        optimization,
        extraFlags,
        includeDirectories,
        outputPath,
        sourcePath
    } = options;
    return [
        '-x', 'c',
        `-mmcu=${mcu}`,
        optimization,
        '-Wall',
        '-fsclang',
        '-fdiagnostics-color=never',
        ...(includeDirectories || []).map(directory => `-I${directory}`),
        ...(extraFlags || []),
        '-c', sourcePath,
        '-o', outputPath
    ];
}

function buildProjectLinkArguments(options) {
    const {
        mcu,
        optimization,
        extraFlags,
        objectPaths,
        outputPath
    } = options;
    return [
        `-mmcu=${mcu}`,
        optimization,
        ...(extraFlags || []),
        ...(objectPaths || []),
        '-o', outputPath
    ];
}

function buildSyntaxCheckArguments(options) {
    const {
        mcu,
        optimization,
        extraFlags,
        includeDirectories,
        sourcePath
    } = options;
    return [
        '-x', 'c',
        `-mmcu=${mcu}`,
        optimization,
        '-Wall',
        '-fsclang',
        '-fdiagnostics-color=never',
        '-fsyntax-only',
        ...(includeDirectories || []).map(directory => `-I${directory}`),
        ...(extraFlags || []),
        sourcePath
    ];
}

function parseAvrVectorMacros(output) {
    const vectors = {};
    const add = (number, name) => {
        if (!vectors[number]) {
            vectors[number] = name;
        } else if (!vectors[number].split('/').includes(name)) {
            vectors[number] += `/${name}`;
        }
    };

    for (const line of String(output || '').split(/\r?\n/)) {
        let match = /^#define\s+([A-Za-z_][A-Za-z0-9_]*_vect)\s+_VECTOR\s*\(\s*(\d+)\s*\)/.exec(line);
        if (match) {
            add(match[2], match[1]);
            continue;
        }
        match = /^#define\s+([A-Za-z_][A-Za-z0-9_]*)_vect_num\s+(\d+)\b/.exec(line);
        if (match) {
            add(match[2], `${match[1]}_vect`);
        }
    }
    return vectors;
}

async function queryAvrVectorNames(compilerPath, mcu, options) {
    const settings = options || {};
    const result = await runProcess(
        compilerPath,
        [
            `-mmcu=${mcu}`,
            '-E', '-dM',
            '-x', 'c',
            '-include', 'avr/io.h',
            '-'
        ],
        {
            cwd: settings.cwd,
            env: settings.env,
            input: ''
        }
    );
    if (result.spawnError) {
        throw result.spawnError;
    }
    if (result.code !== 0) {
        throw new Error(
            String(result.stderr || '').trim() ||
            `avr-gcc exited with code ${result.code} while querying vectors`
        );
    }
    return parseAvrVectorMacros(result.stdout);
}

module.exports = {
    SOURCE_EXTENSIONS,
    defaultToolchainPath,
    expandHome,
    resolveToolchainPath,
    findTool,
    buildEnvironment,
    runProcess,
    parseDiagnostics,
    resolveOutputDirectory,
    getOutputPaths,
    buildObjcopyArguments,
    buildObjdumpArguments,
    buildCompilerArguments,
    buildAssemblyArguments,
    buildProjectCompileArguments,
    buildProjectLinkArguments,
    buildSyntaxCheckArguments,
    parseAvrVectorMacros,
    queryAvrVectorNames
};
