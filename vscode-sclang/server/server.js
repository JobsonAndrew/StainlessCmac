'use strict';

const fs = require('fs');
const path = require('path');
const { fileURLToPath, pathToFileURL } = require('url');
const {
    createConnection,
    TextDocuments,
    TextDocumentSyncKind,
    ProposedFeatures,
    CompletionItemKind,
    DiagnosticSeverity,
    MarkupKind,
    SymbolKind
} = require('vscode-languageserver/node');
const { TextDocument } = require('vscode-languageserver-textdocument');
const compiler = require('../src/compiler');
const project = require('../src/project');
const model = require('./sclangModel');
const { SourceIndex, canonicalKey, MAX_FILES } = require('./workspaceIndex');

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);

const DEFAULT_SETTINGS = {
    toolchainPath: '',
    msys2BinPath: 'C:\\msys64\\usr\\bin',
    mcu: 'atmega328pb',
    optimization: '-Os',
    extraCompilerFlags: [],
    outputDirectory: 'build',
    generateHex: true,
    generateBin: true,
    projectFile: 'sclang.project.json'
};

const DEFAULT_COMPILER_FLAGS = [];
const MAX_SYMBOL_RESULTS = 200;
const KEYWORDS = [
    'auto', 'break', 'case', 'char', 'const', 'continue', 'default', 'do',
    'double', 'else', 'enum', 'extern', 'float', 'for', 'goto', 'if', 'inline',
    'int', 'long', 'register', 'restrict', 'return', 'short', 'signed',
    'sizeof', 'static', 'struct', 'switch', 'typedef', 'union', 'unsigned',
    'void', 'volatile', 'while', 'true', 'false', 'NULL', 'self',
    'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t', 'int8_t', 'int16_t',
    'int32_t', 'int64_t', 'size_t'
];

let workspaceFolderPaths = [];
const indexes = new Map();
const settingsCache = new Map();
const validationStates = new Map();

function filePathFromUri(uri) {
    try {
        return fileURLToPath(uri);
    } catch (error) {
        return undefined;
    }
}

function uriFromFilePath(filePath) {
    return pathToFileURL(filePath).toString();
}

function isUnder(rootDirectory, filePath) {
    const relative = path.relative(rootDirectory, filePath);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function workspaceRootFor(filePath) {
    let best;
    for (const folder of workspaceFolderPaths) {
        if (!isUnder(folder, filePath)) {
            continue;
        }
        if (!best || folder.length > best.length) {
            best = folder;
        }
    }
    return best;
}

async function getSettings(uri) {
    const key = uri || '';
    if (settingsCache.has(key)) {
        return settingsCache.get(key);
    }
    let value = {};
    try {
        value = await connection.workspace.getConfiguration({
            section: 'sclang',
            scopeUri: uri || undefined
        }) || {};
    } catch (error) {
        value = {};
    }
    const merged = { ...DEFAULT_SETTINGS, ...value };
    if (!Array.isArray(merged.extraCompilerFlags)) {
        merged.extraCompilerFlags = [];
    }
    settingsCache.set(key, merged);
    return merged;
}

function findProjectInfo(filePath, settings) {
    const projectFileName = String(settings.projectFile || project.PROJECT_FILE_NAME).trim() ||
        project.PROJECT_FILE_NAME;
    const workspaceRoot = workspaceRootFor(filePath);
    const manifestPath = project.findProjectFile(
        path.dirname(filePath),
        projectFileName,
        workspaceRoot
    );
    if (manifestPath) {
        try {
            const manifest = project.loadManifest(manifestPath);
            return {
                rootDirectory: manifest.directory,
                recursive: true,
                manifest,
                manifestPath,
                workspaceRoot
            };
        } catch (error) {
            connection.console.warn(`StainlessC: cannot load ${manifestPath}: ${error.message}`);
        }
    }
    return {
        rootDirectory: path.dirname(filePath),
        recursive: false,
        manifest: undefined,
        manifestPath: undefined,
        workspaceRoot
    };
}

function getIndexForDocument(document, settings) {
    const filePath = filePathFromUri(document.uri);
    if (!filePath) {
        return undefined;
    }
    const info = findProjectInfo(filePath, settings);
    const rootKey = canonicalKey(info.rootDirectory) + (info.recursive ? '|r' : '|d');
    let index = indexes.get(rootKey);
    if (!index) {
        index = new SourceIndex(info.rootDirectory, info.recursive);
        const scanned = index.scan();
        if (scanned >= MAX_FILES) {
            connection.console.warn(
                `StainlessC: indexed ${scanned} files under ${info.rootDirectory} (limit ${MAX_FILES}).`
            );
        }
        for (const openDocument of documents.all()) {
            const openPath = filePathFromUri(openDocument.uri);
            if (!openPath) continue;
            if (info.recursive ? isUnder(info.rootDirectory, openPath)
                : canonicalKey(path.dirname(openPath)) === canonicalKey(info.rootDirectory)) {
                index.setFile(openPath, openDocument.getText());
            }
        }
        indexes.set(rootKey, index);
    }
    const key = canonicalKey(filePath);
    const existing = index.files.get(key);
    if (!existing || existing.text !== document.getText()) {
        index.setFile(filePath, document.getText());
    }
    return { index, info, filePath };
}

function lineStartsOf(document) {
    return model.createLineStarts(document.getText());
}

function offsetOfPosition(document, position) {
    try {
        return document.offsetAt(position);
    } catch (error) {
        return 0;
    }
}

function symbolRange(symbol) {
    const line = symbol.nameLine;
    const character = symbol.nameChar;
    return {
        start: { line, character },
        end: { line, character: character + (symbol.name ? symbol.name.length : 1) }
    };
}

function fullRange(symbol) {
    if (typeof symbol.startLine === 'number' && typeof symbol.startChar === 'number' &&
        typeof symbol.endLine === 'number' && typeof symbol.endChar === 'number') {
        return {
            start: { line: symbol.startLine, character: symbol.startChar },
            end: { line: symbol.endLine, character: symbol.endChar }
        };
    }
    return symbolRange(symbol);
}

function locationOf(symbol) {
    return {
        uri: symbol.uri,
        range: symbolRange(symbol)
    };
}

function findEnclosing(parsed, offset) {
    let best;
    for (const candidate of [...parsed.methods, ...parsed.functions]) {
        if (!candidate.isDefinition ||
            typeof candidate.bodyStartOffset !== 'number' ||
            typeof candidate.bodyEndOffset !== 'number') {
            continue;
        }
        if (candidate.bodyStartOffset <= offset && offset <= candidate.bodyEndOffset) {
            if (!best ||
                candidate.bodyEndOffset - candidate.bodyStartOffset <
                best.bodyEndOffset - best.bodyStartOffset) {
                best = candidate;
            }
        }
    }
    return best;
}

function findVariableType(parsed, index, filePath, offset, name) {
    const enclosing = findEnclosing(parsed, offset);
    if (name === 'self' && enclosing && enclosing.kind === 'method') {
        return enclosing.container;
    }
    if (enclosing && parsed.code) {
        for (const parameter of enclosing.params || []) {
            if (parameter.name === name) {
                return parameter.type;
            }
        }
        const prefix = parsed.code.slice(enclosing.bodyStartOffset, offset);
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const declarationRegex = new RegExp(
            `(?:^|[;{}\\n])\\s*((?:const\\s+|volatile\\s+|static\\s+|struct\\s+)*[A-Za-z_]\\w*(?:\\s+[A-Za-z_]\\w*)*\\s*\\*?)\\s+${escaped}\\b`,
            'g'
        );
        let match;
        let foundType;
        while ((match = declarationRegex.exec(prefix)) !== null) {
            foundType = match[1].trim();
        }
        if (foundType) {
            return foundType;
        }
    }
    const global = index.findGlobal(name, filePath);
    if (global) {
        return global.type;
    }
    return undefined;
}

function receiverContext(document, parsed, index, filePath, offset) {
    const lineStart = model.createLineStarts(document.getText());
    const position = document.positionAt(offset);
    const startOffset = lineStart[position.line] || 0;
    const prefix = parsed.code.slice(startOffset, offset);
    const member = prefix.match(/([A-Za-z_]\w*)\s*(?:->|\.)\s*([A-Za-z_]\w*)?$/);
    if (member) {
        const receiver = member[1];
        const type = receiver === 'self'
            ? findVariableType(parsed, index, filePath, offset, receiver)
            : findVariableType(parsed, index, filePath, offset, receiver);
        return {
            kind: 'member',
            receiver,
            typedPrefix: member[2] || '',
            type,
            struct: type ? index.resolveStruct(type, filePath) : undefined
        };
    }
    const qualified = prefix.match(/([A-Za-z_]\w*)\s*::\s*([A-Za-z_]\w*)?$/);
    if (qualified) {
        return {
            kind: 'qualified',
            receiver: qualified[1],
            typedPrefix: qualified[2] || '',
            type: qualified[1],
            struct: index.resolveStruct(qualified[1], filePath)
        };
    }
    const word = prefix.match(/([A-Za-z_]\w*)$/);
    return {
        kind: 'general',
        typedPrefix: word ? word[1] : ''
    };
}

function identifierAt(document, parsed, offset) {
    let start = offset;
    let end = offset;
    while (start > 0 && /[A-Za-z0-9_]/.test(document.getText()[start - 1])) {
        start--;
    }
    while (end < document.getText().length && /[A-Za-z0-9_]/.test(document.getText()[end])) {
        end++;
    }
    if (end <= start) {
        return undefined;
    }
    const name = document.getText().slice(start, end);
    if (!/^[A-Za-z_]\w*$/.test(name)) {
        return undefined;
    }
    // Ignore identifiers inside comments and strings.
    if (parsed.code.slice(start, end).trim() !== name) {
        return undefined;
    }
    return { name, start, end };
}

function completionItem(label, kind, detail, documentation) {
    const item = {
        label,
        kind,
        detail: detail || undefined
    };
    if (documentation) {
        item.documentation = {
            kind: MarkupKind.Markdown,
            value: documentation
        };
    }
    return item;
}

function memberCompletionItems(index, struct, typedPrefix) {
    if (!struct) {
        return [];
    }
    const prefix = typedPrefix.toLowerCase();
    const matches = name => !prefix || name.toLowerCase().startsWith(prefix);
    const items = [];
    for (const field of struct.fields) {
        if (!matches(field.name)) continue;
        items.push(completionItem(
            field.name,
            CompletionItemKind.Field,
            field.type,
            `**${field.type}** \`${field.name}\``
        ));
    }
    for (const [name, entry] of index.getMethods(struct)) {
        if (!matches(name)) continue;
        const method = entry.definition || entry.declaration;
        items.push(completionItem(
            name,
            CompletionItemKind.Method,
            method.signature,
            `**${method.signature}**\n\nМетод структуры \`${struct.name}\`.`
        ));
    }
    return items;
}

function generalCompletionItems(index, typedPrefix, parsed, filePath) {
    const prefix = typedPrefix.toLowerCase();
    const matches = name => !prefix || name.toLowerCase().startsWith(prefix);
    const seen = new Set();
    const items = [];

    const add = (label, kind, detail, documentation) => {
        const key = `${kind}:${label}`;
        if (seen.has(key) || !matches(label)) return;
        seen.add(key);
        items.push(completionItem(label, kind, detail, documentation));
    };

    for (const keyword of KEYWORDS) {
        add(keyword, CompletionItemKind.Keyword, '');
    }

    index.build();
    for (const struct of index.structs) {
        for (const name of struct.aliases) {
            add(name, CompletionItemKind.Struct, `struct ${struct.name}`);
        }
    }
    for (const fn of index.functions) {
        add(fn.name, CompletionItemKind.Function, fn.signature);
    }
    for (const global of index.globals) {
        add(global.name, CompletionItemKind.Variable, `${global.type} ${global.name}`);
    }
    for (const macro of index.macros) {
        add(macro.name, CompletionItemKind.Constant, macro.value);
    }
    for (const method of index.methodDefinitions) {
        add(method.name, CompletionItemKind.Method, method.signature);
    }
    return items.slice(0, MAX_SYMBOL_RESULTS);
}

function searchSymbols(index, name, preferredFilePath) {
    const symbols = index.symbols(name);
    if (!symbols.length) {
        return [];
    }
    const preferred = preferredFilePath ? canonicalKey(preferredFilePath) : undefined;
    return symbols.slice().sort((a, b) => {
        const aPreferred = preferred && a.filePath && canonicalKey(a.filePath) === preferred ? 0 : 1;
        const bPreferred = preferred && b.filePath && canonicalKey(b.filePath) === preferred ? 0 : 1;
        if (aPreferred !== bPreferred) return aPreferred - bPreferred;
        const aDefinition = a.isDefinition ? 0 : 1;
        const bDefinition = b.isDefinition ? 0 : 1;
        return aDefinition - bDefinition;
    });
}

function memberSymbol(index, struct, name, preferredFilePath) {
    if (!struct) return undefined;
    const field = index.findField(struct, name);
    const methodEntry = index.findMethodEntry(struct, name);
    if (methodEntry) {
        return methodEntry.definition || methodEntry.declaration;
    }
    if (field) {
        return field;
    }
    return undefined;
}

function hoverMarkdown(symbol, context) {
    if (symbol.kind === 'struct') {
        return `**struct ${symbol.name}**\n\nПолей: ${symbol.fields.length}.`;
    }
    if (symbol.kind === 'field') {
        const container = symbol.container ? ` структуры \`${symbol.container}\`` : '';
        return `**${symbol.type}** \`${symbol.name}\`${container}`;
    }
    if (symbol.kind === 'method') {
        return `**${symbol.signature}**` +
            (symbol.container ? `\n\nМетод структуры \`${symbol.container}\`.` : '');
    }
    if (symbol.kind === 'function') {
        return `**${symbol.signature}**`;
    }
    if (symbol.kind === 'global') {
        return `**${symbol.type}** \`${symbol.name}\``;
    }
    if (symbol.kind === 'macro') {
        return `**#define ${symbol.name}**${symbol.value ? ` \`${symbol.value}\`` : ''}`;
    }
    if (symbol.kind === 'local') {
        return `**${symbol.type}** \`${symbol.name}\``;
    }
    return undefined;
}

function documentSymbols(parsed) {
    const result = [];
    for (const struct of parsed.structs) {
        result.push({
            name: struct.name,
            kind: SymbolKind.Struct,
            range: fullRange(struct),
            selectionRange: symbolRange(struct),
            children: struct.fields.map(field => ({
                name: field.name,
                kind: SymbolKind.Field,
                range: symbolRange(field),
                selectionRange: symbolRange(field)
            }))
        });
    }
    for (const method of parsed.methods) {
        if (!method.isDefinition) continue;
        result.push({
            name: method.name,
            kind: SymbolKind.Method,
            range: fullRange(method),
            selectionRange: symbolRange(method),
            detail: method.signature
        });
    }
    for (const fn of parsed.functions) {
        result.push({
            name: fn.name,
            kind: SymbolKind.Function,
            range: fullRange(fn),
            selectionRange: symbolRange(fn),
            detail: fn.signature
        });
    }
    for (const global of parsed.globals) {
        result.push({
            name: global.name,
            kind: SymbolKind.Variable,
            range: symbolRange(global),
            selectionRange: symbolRange(global),
            detail: global.type
        });
    }
    for (const macro of parsed.macros) {
        result.push({
            name: macro.name,
            kind: SymbolKind.Constant,
            range: symbolRange(macro),
            selectionRange: symbolRange(macro),
            detail: macro.value
        });
    }
    result.sort((a, b) => {
        const aLine = a.range.start.line;
        const bLine = b.range.start.line;
        return aLine - bLine || a.range.start.character - b.range.start.character;
    });
    return result;
}

function diagnosticFromParseItem(item) {
    return {
        range: {
            start: {
                line: Math.max(0, item.line - 1),
                character: Math.max(0, item.column - 1)
            },
            end: {
                line: Math.max(0, item.line - 1),
                character: Math.max(0, item.column)
            }
        },
        severity: item.severity === 'warning'
            ? DiagnosticSeverity.Warning
            : item.severity === 'note'
                ? DiagnosticSeverity.Information
                : DiagnosticSeverity.Error,
        source: 'StainlessC',
        message: item.message
    };
}

function stateFor(uri) {
    let state = validationStates.get(uri);
    if (!state) {
        state = { timer: undefined, generation: 0, reported: new Set() };
        validationStates.set(uri, state);
    }
    return state;
}

function clearDocumentDiagnostics(uri) {
    const state = validationStates.get(uri);
    if (!state) {
        return;
    }
    for (const reported of state.reported) {
        connection.sendDiagnostics({ uri: reported, diagnostics: [] });
    }
    state.reported = new Set();
    connection.sendDiagnostics({ uri, diagnostics: [] });
}

async function validateDocument(document, generation) {
    const state = stateFor(document.uri);
    if (state.generation !== generation) {
        return;
    }
    const settings = await getSettings(document.uri);
    if (state.generation !== generation) {
        return;
    }
    const toolchainPath = compiler.resolveToolchainPath(settings.toolchainPath);
    const compilerPath = compiler.findTool(toolchainPath, 'avr-gcc');
    if (!fs.existsSync(compilerPath)) {
        clearDocumentDiagnostics(document.uri);
        return;
    }
    const context = getIndexForDocument(document, settings);
    if (!context) {
        return;
    }
    const manifest = context.info.manifest;
    const mcu = (manifest && manifest.mcu) || settings.mcu || DEFAULT_SETTINGS.mcu;
    const optimization = (manifest && manifest.optimization) ||
        settings.optimization || DEFAULT_SETTINGS.optimization;
    const extraFlags = [
        ...(Array.isArray(settings.extraCompilerFlags) ? settings.extraCompilerFlags : []),
        ...((manifest && manifest.compilerFlags) || [])
    ];
    const includeDirectories = manifest
        ? manifest.includeDirectories.map(directory =>
            path.resolve(manifest.directory, directory))
        : [];
    const args = compiler.buildSyntaxCheckArguments({
        mcu,
        optimization,
        extraFlags,
        includeDirectories,
        sourcePath: context.filePath
    });
    const environment = compiler.buildEnvironment(
        toolchainPath,
        String(settings.msys2BinPath || '')
    );
    const cwd = manifest ? manifest.directory : path.dirname(context.filePath);
    const result = await compiler.runProcess(
        compilerPath,
        args,
        { cwd, env: environment }
    );
    if (state.generation !== generation) {
        return;
    }
    if (result.spawnError) {
        connection.console.error(
            `StainlessC: cannot start ${compilerPath}: ${result.spawnError.message}`
        );
        clearDocumentDiagnostics(document.uri);
        return;
    }
    const text = [result.stderr, result.stdout].filter(Boolean).join('\n');
    const parsed = compiler.parseDiagnostics(text, cwd);
    const byFile = new Map();
    for (const item of parsed) {
        const key = canonicalKey(item.file);
        let group = byFile.get(key);
        if (!group) {
            group = { file: item.file, diagnostics: [] };
            byFile.set(key, group);
        }
        group.diagnostics.push(diagnosticFromParseItem(item));
    }

    const nextReported = new Set();
    for (const group of byFile.values()) {
        const uri = uriFromFilePath(group.file);
        nextReported.add(uri);
        connection.sendDiagnostics({ uri, diagnostics: group.diagnostics });
    }
    for (const reported of state.reported) {
        if (!nextReported.has(reported)) {
            connection.sendDiagnostics({ uri: reported, diagnostics: [] });
        }
    }
    if (!nextReported.has(document.uri)) {
        connection.sendDiagnostics({ uri: document.uri, diagnostics: [] });
    }
    state.reported = nextReported;
}

function scheduleValidation(document, delay) {
    const state = stateFor(document.uri);
    if (state.timer) {
        clearTimeout(state.timer);
        state.timer = undefined;
    }
    state.generation++;
    const generation = state.generation;
    state.timer = setTimeout(() => {
        state.timer = undefined;
        validateDocument(document, generation).catch(error => {
            connection.console.error(`StainlessC: validation failed: ${error.message}`);
        });
    }, typeof delay === 'number' ? delay : 400);
}

connection.onInitialize(params => {
    workspaceFolderPaths = [];
    if (Array.isArray(params.workspaceFolders)) {
        for (const folder of params.workspaceFolders) {
            const folderPath = filePathFromUri(folder.uri);
            if (folderPath) workspaceFolderPaths.push(folderPath);
        }
    } else if (params.rootUri) {
        const folderPath = filePathFromUri(params.rootUri);
        if (folderPath) workspaceFolderPaths.push(folderPath);
    } else if (params.rootPath) {
        workspaceFolderPaths.push(path.resolve(params.rootPath));
    }
    return {
        capabilities: {
            textDocumentSync: {
                openClose: true,
                change: TextDocumentSyncKind.Incremental,
                save: { includeText: true }
            },
            completionProvider: {
                triggerCharacters: ['.', '>', ':']
            },
            hoverProvider: true,
            definitionProvider: true,
            documentSymbolProvider: true,
            workspaceSymbolProvider: true,
            workspace: {
                workspaceFolders: {
                    supported: true,
                    changeNotifications: true
                }
            }
        },
        serverInfo: {
            name: 'stainlessc-language-server',
            version: '0.9.2'
        }
    };
});

connection.onInitialized(() => {
    connection.console.info('StainlessC language server started.');
});

connection.onDidChangeConfiguration(() => {
    settingsCache.clear();
    for (const document of documents.all()) {
        scheduleValidation(document, 300);
    }
});

connection.onNotification('workspace/didChangeWorkspaceFolders', params => {
    const change = params && params.event;
    if (change && Array.isArray(change.removed)) {
        for (const folder of change.removed) {
            const folderPath = filePathFromUri(folder.uri);
            if (!folderPath) continue;
            workspaceFolderPaths = workspaceFolderPaths.filter(
                item => canonicalKey(item) !== canonicalKey(folderPath)
            );
            for (const key of Array.from(indexes.keys())) {
                if (key.startsWith(canonicalKey(folderPath))) {
                    indexes.delete(key);
                }
            }
        }
    }
    if (change && Array.isArray(change.added)) {
        for (const folder of change.added) {
            const folderPath = filePathFromUri(folder.uri);
            if (folderPath) workspaceFolderPaths.push(folderPath);
        }
    }
});

connection.onCompletion(async params => {
    const document = documents.get(params.textDocument.uri);
    if (!document) return [];
    const settings = await getSettings(document.uri);
    const context = getIndexForDocument(document, settings);
    if (!context) return [];
    const parsed = context.index.files.get(canonicalKey(context.filePath)).parsed;
    const offset = offsetOfPosition(document, params.position);
    const receiver = receiverContext(document, parsed, context.index, context.filePath, offset);
    if (receiver.kind === 'member') {
        return memberCompletionItems(context.index, receiver.struct, receiver.typedPrefix);
    }
    if (receiver.kind === 'qualified') {
        return memberCompletionItems(context.index, receiver.struct, receiver.typedPrefix);
    }
    return generalCompletionItems(context.index, receiver.typedPrefix, parsed, context.filePath);
});

connection.onHover(async params => {
    const document = documents.get(params.textDocument.uri);
    if (!document) return undefined;
    const settings = await getSettings(document.uri);
    const context = getIndexForDocument(document, settings);
    if (!context) return undefined;
    const parsed = context.index.files.get(canonicalKey(context.filePath)).parsed;
    const offset = offsetOfPosition(document, params.position);
    const token = identifierAt(document, parsed, offset);
    if (!token) return undefined;
    const receiver = receiverContext(document, parsed, context.index, context.filePath, token.start);
    let symbol;
    if (receiver.kind === 'member' || receiver.kind === 'qualified') {
        symbol = memberSymbol(context.index, receiver.struct, token.name, context.filePath);
    }
    if (!symbol) {
        const found = searchSymbols(context.index, token.name, context.filePath);
        symbol = found.find(item => item.isDefinition) || found[0];
    }
    if (!symbol) {
        const type = findVariableType(parsed, context.index, context.filePath, token.start, token.name);
        if (type) {
            symbol = { kind: 'local', name: token.name, type };
        }
    }
    if (!symbol) return undefined;
    const markdown = hoverMarkdown(symbol, context);
    if (!markdown) return undefined;
    return {
        contents: {
            kind: MarkupKind.Markdown,
            value: markdown
        },
        range: {
            start: document.positionAt(token.start),
            end: document.positionAt(token.end)
        }
    };
});

connection.onDefinition(async params => {
    const document = documents.get(params.textDocument.uri);
    if (!document) return [];
    const settings = await getSettings(document.uri);
    const context = getIndexForDocument(document, settings);
    if (!context) return [];
    const parsed = context.index.files.get(canonicalKey(context.filePath)).parsed;
    const offset = offsetOfPosition(document, params.position);
    const token = identifierAt(document, parsed, offset);
    if (!token) return [];
    const receiver = receiverContext(document, parsed, context.index, context.filePath, token.start);
    if (receiver.kind === 'member' || receiver.kind === 'qualified') {
        const symbol = memberSymbol(context.index, receiver.struct, token.name, context.filePath);
        if (symbol && symbol.uri) {
            return [locationOf(symbol)];
        }
    }
    const found = searchSymbols(context.index, token.name, context.filePath);
    return found
        .filter(symbol => symbol.uri)
        .map(symbol => locationOf(symbol))
        .slice(0, MAX_SYMBOL_RESULTS);
});

connection.onDocumentSymbol(params => {
    const document = documents.get(params.textDocument.uri);
    if (!document) return [];
    const parsed = model.parseSource(document.getText());
    return documentSymbols(parsed);
});

connection.onWorkspaceSymbol(async params => {
    const query = String(params.query || '').toLowerCase();
    const results = [];
    const seen = new Set();
    for (const index of indexes.values()) {
        index.build();
        const candidates = [
            ...index.structs,
            ...index.functions,
            ...index.globals,
            ...index.macros,
            ...index.methodDefinitions
        ];
        for (const symbol of candidates) {
            if (query && !symbol.name.toLowerCase().includes(query)) continue;
            const key = `${symbol.kind}:${symbol.name}:${symbol.uri}:${symbol.nameLine}:${symbol.nameChar}`;
            if (seen.has(key)) continue;
            seen.add(key);
            results.push({
                name: symbol.name,
                kind: symbol.kind === 'struct' ? SymbolKind.Struct
                    : symbol.kind === 'field' ? SymbolKind.Field
                        : symbol.kind === 'method' ? SymbolKind.Method
                            : symbol.kind === 'function' ? SymbolKind.Function
                                : symbol.kind === 'global' ? SymbolKind.Variable
                                    : SymbolKind.Constant,
                location: locationOf(symbol),
                containerName: symbol.container
            });
            if (results.length >= MAX_SYMBOL_RESULTS) break;
        }
        if (results.length >= MAX_SYMBOL_RESULTS) break;
    }
    return results;
});

documents.onDidOpen(event => {
    scheduleValidation(event.document, 350);
});

documents.onDidChangeContent(event => {
    scheduleValidation(event.document, 450);
});

documents.onDidSave(event => {
    scheduleValidation(event.document, 100);
});

documents.onDidClose(event => {
    const state = validationStates.get(event.document.uri);
    if (state) {
        if (state.timer) clearTimeout(state.timer);
        state.generation++;
        validationStates.delete(event.document.uri);
        for (const reported of state.reported) {
            connection.sendDiagnostics({ uri: reported, diagnostics: [] });
        }
        connection.sendDiagnostics({ uri: event.document.uri, diagnostics: [] });
    }
});

connection.onShutdown(() => {
    for (const state of validationStates.values()) {
        if (state.timer) clearTimeout(state.timer);
    }
});

documents.listen(connection);
connection.listen();
