'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const extensionRoot = path.resolve(__dirname, '..');
const serverPath = path.join(extensionRoot, 'server', 'server.js');

function fileUri(filePath) {
    return 'file:///' + filePath.replace(/\\/g, '/').replace(/^\/+/, '');
}

function positionOf(text, needle, occurrence) {
    let index = -1;
    for (let i = 0; i <= (occurrence || 0); i++) {
        index = text.indexOf(needle, index + 1);
        if (index < 0) {
            throw new Error(`Needle not found: ${needle}`);
        }
    }
    const before = text.slice(0, index);
    const lines = before.split('\n');
    return {
        index,
        position: {
            line: lines.length - 1,
            character: lines[lines.length - 1].length
        }
    };
}

function createRpcClient(child) {
    let buffer = Buffer.alloc(0);
    let nextId = 1;
    const pending = new Map();
    const notifications = [];

    const send = message => {
        const body = Buffer.from(JSON.stringify(message), 'utf8');
        child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
        child.stdin.write(body);
    };

    const respond = (id, result) => {
        send({ jsonrpc: '2.0', id, result });
    };

    child.stdout.on('data', chunk => {
        buffer = Buffer.concat([buffer, chunk]);
        for (;;) {
            const headerIndex = buffer.indexOf('\r\n\r\n');
            if (headerIndex < 0) break;
            const header = buffer.slice(0, headerIndex).toString('ascii');
            const match = /Content-Length: (\d+)/i.exec(header);
            if (!match) {
                buffer = buffer.slice(headerIndex + 4);
                continue;
            }
            const length = parseInt(match[1], 10);
            if (buffer.length < headerIndex + 4 + length) break;
            const body = buffer.slice(headerIndex + 4, headerIndex + 4 + length).toString('utf8');
            buffer = buffer.slice(headerIndex + 4 + length);
            const message = JSON.parse(body);
            if (message.id !== undefined && message.method === 'workspace/configuration') {
                respond(
                    message.id,
                    (message.params.items || []).map(() => ({
                        toolchainPath: path.join(os.tmpdir(), 'sclang-lsp-missing-toolchain'),
                        msys2BinPath: '',
                        projectFile: 'sclang.project.json'
                    }))
                );
            } else if (message.id !== undefined && pending.has(message.id)) {
                const entry = pending.get(message.id);
                pending.delete(message.id);
                if (message.error) {
                    entry.reject(new Error(JSON.stringify(message.error)));
                } else {
                    entry.resolve(message.result);
                }
            } else if (message.id !== undefined) {
                respond(message.id, null);
            } else {
                notifications.push(message);
            }
        }
    });

    const request = (method, params) => new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        send({ jsonrpc: '2.0', id, method, params });
    });

    const notify = (method, params) => {
        send({ jsonrpc: '2.0', method, params });
    };

    return { request, notify, notifications };
}

function wait(milliseconds) {
    return new Promise(resolve => setTimeout(resolve, milliseconds));
}

async function testLanguageServerProtocol() {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sclang-lsp-'));
    const sourcePath = path.join(tempRoot, 'app.scl');
    const sourceText = [
        'typedef struct Point_t {',
        '    int x;',
        '    int sum(void);',
        '} Point_t;',
        '',
        'Point_t point;',
        '',
        'int Point_t::sum(void)',
        '{',
        '    return self->x;',
        '}',
        '',
        'int main(void)',
        '{',
        '    return point.sum();',
        '}',
        ''
    ].join('\n');
    fs.writeFileSync(sourcePath, sourceText);
    const uri = fileUri(sourcePath);

    const child = spawn(process.execPath, [serverPath, '--stdio'], {
        cwd: extensionRoot,
        stdio: ['pipe', 'pipe', 'pipe']
    });
    const stderr = [];
    child.stderr.on('data', chunk => stderr.push(chunk.toString()));
    const rpc = createRpcClient(child);

    try {
        const initialize = await rpc.request('initialize', {
            processId: process.pid,
            rootUri: fileUri(tempRoot),
            capabilities: {
                workspace: {
                    configuration: true,
                    workspaceFolders: true
                }
            },
            workspaceFolders: [{ uri: fileUri(tempRoot), name: 'lsp-test' }]
        });
        assert.ok(initialize.capabilities.completionProvider);
        assert.strictEqual(initialize.capabilities.hoverProvider, true);
        assert.strictEqual(initialize.capabilities.definitionProvider, true);
        rpc.notify('initialized', {});
        rpc.notify('textDocument/didOpen', {
            textDocument: {
                uri,
                languageId: 'sclang',
                version: 1,
                text: sourceText
            }
        });
        await wait(100);

        const selfMember = positionOf(sourceText, 'self->x');
        const completion = await rpc.request('textDocument/completion', {
            textDocument: { uri },
            position: {
                line: selfMember.position.line,
                character: selfMember.position.character + 'self->'.length
            }
        });
        const items = Array.isArray(completion) ? completion : completion.items;
        assert.ok(items.some(item => item.label === 'x'));

        const hover = await rpc.request('textDocument/hover', {
            textDocument: { uri },
            position: {
                line: selfMember.position.line,
                character: selfMember.position.character + 'self->'.length
            }
        });
        assert.ok(hover && hover.contents.value.includes('int'));
        assert.ok(hover.contents.value.includes('x'));

        const call = positionOf(sourceText, 'point.sum');
        const definition = await rpc.request('textDocument/definition', {
            textDocument: { uri },
            position: {
                line: call.position.line,
                character: call.position.character + 'point.'.length
            }
        });
        assert.ok(Array.isArray(definition) && definition.length >= 1);
        assert.strictEqual(definition[0].uri, uri);

        const symbols = await rpc.request('textDocument/documentSymbol', {
            textDocument: { uri }
        });
        assert.ok(symbols.some(symbol => symbol.name === 'Point_t'));
        assert.ok(symbols.some(symbol => symbol.name === 'sum'));

        await rpc.request('shutdown', null);
        rpc.notify('exit', null);
        await wait(100);
    } finally {
        if (!child.killed) {
            child.kill();
        }
        fs.rmSync(tempRoot, { recursive: true, force: true });
    }
    if (stderr.length) {
        // Keep diagnostics visible if a protocol test fails on a future Node/OS.
        process.stderr.write(stderr.join(''));
    }
}

testLanguageServerProtocol().then(() => {
    console.log('StainlessC language server smoke test passed.');
}).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
