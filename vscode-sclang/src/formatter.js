'use strict';

const fs = require('fs');
const compiler = require('./compiler');

function findFormatter(toolchainPath) {
    return compiler.findTool(toolchainPath, 'sclang-format');
}

function isAvailable(toolchainPath) {
    try {
        return fs.existsSync(findFormatter(toolchainPath));
    } catch (error) {
        return false;
    }
}

async function formatText(text, options) {
    const opts = options || {};
    const toolchainPath = opts.toolchainPath;
    const formatterPath = findFormatter(toolchainPath);
    if (!fs.existsSync(formatterPath)) {
        return {
            ok: false,
            code: -1,
            stdout: '',
            stderr: `sclang-format not found: ${formatterPath}`,
            spawnError: new Error(`sclang-format not found: ${formatterPath}`)
        };
    }

    const env = opts.env || compiler.buildEnvironment(toolchainPath, opts.msys2BinPath);
    const result = await compiler.runProcess(formatterPath, opts.args || [], {
        cwd: opts.cwd,
        env,
        input: text
    });

    if (result.code !== 0) {
        return {
            ok: false,
            code: result.code,
            stdout: result.stdout,
            stderr: result.stderr,
            signal: result.signal,
            spawnError: result.spawnError
        };
    }

    return {
        ok: true,
        code: 0,
        text: result.stdout,
        stdout: result.stdout,
        stderr: result.stderr
    };
}

module.exports = {
    findFormatter,
    isAvailable,
    formatText
};
