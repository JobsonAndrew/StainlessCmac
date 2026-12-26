'use strict';

const path = require('path');

const DEFAULT_FCPU = 16000000;

// Classic AVR8 (avr5) instruction timing.  Most instructions are one word and
// one cycle; the exceptions are listed explicitly below.
const ONE_CYCLE_INSTRUCTIONS = new Set([
    'add', 'adc', 'sub', 'subi', 'sbc', 'sbci', 'and', 'andi', 'or', 'ori',
    'eor', 'com', 'neg', 'inc', 'dec', 'cp', 'cpc', 'cpi', 'mov', 'movw',
    'ldi', 'in', 'out', 'bst', 'bld', 'bset', 'bclr', 'sec', 'clc', 'sen',
    'cln', 'sez', 'clz', 'sei', 'cli', 'ses', 'cls', 'sev', 'clv', 'set',
    'clt', 'seh', 'clh', 'lsl', 'lsr', 'rol', 'ror', 'asr', 'swap', 'nop',
    'sleep', 'wdr', 'break', 'tst', 'clr', 'ser', 'sbr', 'cbr'
]);

const TWO_CYCLE_INSTRUCTIONS = new Set([
    'adiw', 'sbiw', 'lds', 'sts', 'ld', 'st', 'ldd', 'std', 'push', 'pop',
    'mul', 'muls', 'mulsu', 'fmul', 'fmuls', 'fmulsu', 'sbi', 'cbi', 'xch',
    'las', 'lac', 'lat', 'des', 'ijmp', 'eijmp', 'rjmp'
]);

const THREE_CYCLE_INSTRUCTIONS = new Set([
    'lpm', 'elpm', 'jmp', 'rcall', 'icall'
]);

const FOUR_CYCLE_INSTRUCTIONS = new Set([
    'call', 'ret', 'reti', 'spm', 'eicall'
]);

const FOUR_BYTE_INSTRUCTIONS = new Set(['call', 'jmp', 'lds', 'sts']);

const CONDITIONAL_BRANCHES = new Set([
    'brbs', 'brbc', 'breq', 'brne', 'brcs', 'brcc', 'brsh', 'brlo',
    'brmi', 'brpl', 'brge', 'brlt', 'brhs', 'brhc', 'brts', 'brtc',
    'brvs', 'brvc', 'brie', 'brid'
]);

const SKIP_INSTRUCTIONS = new Set(['cpse', 'sbrc', 'sbrs', 'sbic', 'sbis']);
const CALL_INSTRUCTIONS = new Set(['call', 'rcall', 'icall', 'eicall']);
const JUMP_INSTRUCTIONS = new Set(['jmp', 'rjmp', 'ijmp', 'eijmp']);
const RETURN_INSTRUCTIONS = new Set(['ret', 'reti']);

const MAX_REGION_STATES = 50000;

function parseFcpuValue(value) {
    let text = String(value || '').trim();
    for (;;) {
        if (!text.startsWith('(') || !text.endsWith(')')) {
            break;
        }
        let depth = 0;
        let balanced = true;
        for (const char of text) {
            if (char === '(' || char === '[') {
                depth++;
            } else if (char === ')' || char === ']') {
                depth--;
                if (depth < 0) {
                    balanced = false;
                    break;
                }
            }
        }
        if (!balanced || depth !== 0) {
            break;
        }
        text = text.slice(1, -1).trim();
    }
    text = text.replace(/[uUlL]+$/, '');
    if (/^0x[0-9a-f]+$/i.test(text)) {
        return parseInt(text, 16);
    }
    if (/^\d+$/.test(text)) {
        return parseInt(text, 10);
    }
    return undefined;
}

function extractFcpu(flagEntries) {
    const entries = (flagEntries || []).map(entry =>
        typeof entry === 'string'
            ? { value: entry, source: undefined }
            : entry
    );
    let result = {
        hz: DEFAULT_FCPU,
        source: 'default',
        flag: undefined
    };

    for (let index = 0; index < entries.length; index++) {
        const value = String(entries[index].value || '').trim();
        let rawValue;
        let rawFlag;

        const direct = /^-DF_CPU=(.*)$/.exec(value);
        if (direct) {
            rawValue = direct[1];
            rawFlag = value;
        } else if (value === '-D' && index + 1 < entries.length) {
            const nextValue = String(entries[index + 1].value || '').trim();
            const next = /^F_CPU=(.*)$/.exec(nextValue);
            if (next) {
                rawValue = next[1];
                rawFlag = `-D F_CPU=${next[1]}`;
                index++;
            }
        } else {
            const spaced = /^-D\s+F_CPU=(.*)$/.exec(value);
            if (spaced) {
                rawValue = spaced[1];
                rawFlag = value;
            }
        }

        if (rawValue === undefined) {
            continue;
        }

        const hz = parseFcpuValue(rawValue);
        result = hz === undefined
            ? { hz: DEFAULT_FCPU, source: 'default', flag: rawFlag, invalid: rawValue }
            : { hz, source: entries[index].source || 'build flags', flag: rawFlag };
    }

    return result;
}

function parseQuotedStrings(text) {
    const result = [];
    const expression = /"((?:\\.|[^"\\])*)"/g;
    let match;
    while ((match = expression.exec(text))) {
        result.push(match[1].replace(/\\(["\\])/g, '$1'));
    }
    return result;
}

function stripLineComment(line) {
    let inQuote = false;
    let escaped = false;
    for (let index = 0; index < line.length; index++) {
        const char = line[index];
        if (inQuote) {
            if (escaped) {
                escaped = false;
            } else if (char === '\\') {
                escaped = true;
            } else if (char === '"') {
                inQuote = false;
            }
        } else if (char === '"') {
            inQuote = true;
        } else if (char === ';') {
            return line.slice(0, index);
        }
    }
    return line;
}

function instructionTiming(mnemonic) {
    const bytes = FOUR_BYTE_INSTRUCTIONS.has(mnemonic) ? 4 : 2;
    let cycles = 1;
    let known = true;

    if (CONDITIONAL_BRANCHES.has(mnemonic) || SKIP_INSTRUCTIONS.has(mnemonic)) {
        cycles = 1;
    } else if (ONE_CYCLE_INSTRUCTIONS.has(mnemonic)) {
        cycles = 1;
    } else if (TWO_CYCLE_INSTRUCTIONS.has(mnemonic)) {
        cycles = 2;
    } else if (THREE_CYCLE_INSTRUCTIONS.has(mnemonic)) {
        cycles = 3;
    } else if (FOUR_CYCLE_INSTRUCTIONS.has(mnemonic)) {
        cycles = 4;
    } else {
        cycles = 1;
        known = false;
    }

    return { bytes, cycles, known };
}

function isSregOperand(value) {
    const operand = String(value || '').trim();
    return /^(__sreg__|0x3f|63)$/i.test(operand);
}

function splitOperands(operands) {
    return String(operands || '')
        .split(',')
        .map(part => part.trim())
        .filter(Boolean);
}

function lastOperand(operands) {
    const parts = splitOperands(operands);
    return parts.length > 0 ? parts[parts.length - 1] : undefined;
}

function parseAssembly(text) {
    const functions = [];
    const pendingFunctions = new Set();
    const fileMap = new Map();
    let current = null;
    let currentLocation = null;
    let currentFile = null;

    const source = text.replace(/\/\*[\s\S]*?\*\//g, '');
    const lines = source.split(/\r?\n/);

    for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
        let line = stripLineComment(lines[lineNumber]).trim();
        if (!line || line.startsWith('#')) {
            continue;
        }

        let match = /^\.file\s+(\d+)\s+(.*)$/.exec(line);
        if (match) {
            const quoted = parseQuotedStrings(match[2]);
            if (quoted.length > 0) {
                fileMap.set(Number(match[1]), quoted[quoted.length - 1]);
            }
            continue;
        }

        match = /^\.loc\s+(\d+)\s+(\d+)(?:\s+(\d+))?/.exec(line);
        if (match) {
            const fileNumber = Number(match[1]);
            const fileName = fileMap.get(fileNumber);
            currentLocation = {
                file: fileName,
                line: Number(match[2]),
                column: match[3] === undefined ? undefined : Number(match[3])
            };
            if (fileName) {
                currentFile = fileName;
            }
            continue;
        }

        match = /^\.type\s+([A-Za-z_.$][A-Za-z0-9_.$]*)\s*,\s*@function\b/.exec(line);
        if (match) {
            pendingFunctions.add(match[1]);
            continue;
        }

        match = /^\.size\s+([A-Za-z_.$][A-Za-z0-9_.$]*)\s*,/.exec(line);
        if (match) {
            if (current && current.name === match[1]) {
                current = null;
            }
            continue;
        }

        let rest = line;
        let labelMatch;
        while ((labelMatch = /^([A-Za-z_.$][A-Za-z0-9_.$]*|\d+):\s*(.*)$/.exec(rest))) {
            const label = labelMatch[1];
            rest = labelMatch[2].trim();

            if (current === null) {
                if (pendingFunctions.has(label)) {
                    current = {
                        name: label,
                        file: currentFile,
                        instructions: [],
                        labels: new Map(),
                        numericLabels: [],
                        unknownInstructions: new Set(),
                        location: null
                    };
                    current.labels.set(label, 0);
                    pendingFunctions.delete(label);
                    functions.push(current);
                    currentLocation = null;
                    currentFile = null;
                }
            } else if (pendingFunctions.has(label) && label !== current.name) {
                current = {
                    name: label,
                    file: currentFile,
                    instructions: [],
                    labels: new Map(),
                    numericLabels: [],
                    unknownInstructions: new Set(),
                    location: null
                };
                current.labels.set(label, 0);
                pendingFunctions.delete(label);
                functions.push(current);
                currentLocation = null;
                currentFile = null;
            } else if (/^\d+$/.test(label)) {
                current.numericLabels.push({
                    number: Number(label),
                    index: current.instructions.length
                });
            } else {
                current.labels.set(label, current.instructions.length);
            }
        }

        if (!rest || current === null || rest.startsWith('.')) {
            continue;
        }

        const instructionMatch = /^([A-Za-z][A-Za-z0-9.]*)(?:\s+(.*))?$/.exec(rest);
        if (!instructionMatch) {
            continue;
        }

        const mnemonic = instructionMatch[1].toLowerCase();
        const operands = (instructionMatch[2] || '').trim();
        const timing = instructionTiming(mnemonic);
        if (!timing.known) {
            current.unknownInstructions.add(mnemonic);
        }

        current.instructions.push({
            index: current.instructions.length,
            op: mnemonic,
            operands,
            bytes: timing.bytes,
            cycles: timing.cycles,
            known: timing.known,
            location: currentLocation ? { ...currentLocation } : undefined,
            assemblyLine: lineNumber + 1
        });
        if (!current.location && currentLocation) {
            current.location = { ...currentLocation };
        }
    }

    for (const fn of functions) {
        const saveStarts = new Map();

        for (let index = 0; index < fn.instructions.length; index++) {
            const instruction = fn.instructions[index];
            const operands = splitOperands(instruction.operands);
            if (instruction.op === 'in'
                && operands.length >= 2
                && isSregOperand(operands[1])
                && index + 1 < fn.instructions.length
                && fn.instructions[index + 1].op === 'cli') {
                saveStarts.set(index, { startIndex: index, cliIndex: index + 1 });
                index++;
            }
        }
        fn.saveStarts = saveStarts;

        for (const instruction of fn.instructions) {
            instruction.kind = 'normal';
            instruction.targetIndex = undefined;
            instruction.targetName = undefined;

            if (saveStarts.has(instruction.index)) {
                instruction.kind = 'save';
                continue;
            }

            const operands = splitOperands(instruction.operands);
            if (instruction.op === 'out'
                && operands.length >= 1
                && isSregOperand(operands[0])) {
                instruction.kind = 'restore';
                continue;
            }

            if (CONDITIONAL_BRANCHES.has(instruction.op)) {
                instruction.kind = 'branch';
                instruction.targetName = lastOperand(instruction.operands);
                continue;
            }

            if (SKIP_INSTRUCTIONS.has(instruction.op)) {
                instruction.kind = 'skip';
                continue;
            }

            if (JUMP_INSTRUCTIONS.has(instruction.op)) {
                instruction.kind = 'jump';
                instruction.targetName = lastOperand(instruction.operands);
                continue;
            }

            if (CALL_INSTRUCTIONS.has(instruction.op)) {
                instruction.kind = 'call';
                instruction.targetName = lastOperand(instruction.operands) || '<indirect>';
                continue;
            }

            if (RETURN_INSTRUCTIONS.has(instruction.op)) {
                instruction.kind = 'return';
            }
        }

        resolveTargets(fn);
    }

    return functions;
}

function resolveTargets(fn) {
    for (const instruction of fn.instructions) {
        if (!['branch', 'jump'].includes(instruction.kind)) {
            continue;
        }
        if (!instruction.targetName) {
            continue;
        }
        const target = resolveLabel(fn, instruction.targetName, instruction.index);
        if (target !== undefined) {
            instruction.targetIndex = target;
        }
    }
}

function resolveLabel(fn, rawTarget, atIndex) {
    const target = String(rawTarget).trim();
    if (!target || target === '.') {
        return undefined;
    }

    const numeric = /^(\d+)([bf])$/.exec(target);
    if (numeric) {
        const number = Number(numeric[1]);
        const forward = numeric[2] === 'f';
        let result;
        for (const entry of fn.numericLabels) {
            if (entry.number !== number) {
                continue;
            }
            if (!forward && entry.index <= atIndex) {
                if (result === undefined || entry.index > result) {
                    result = entry.index;
                }
            } else if (forward && entry.index > atIndex) {
                if (result === undefined || entry.index < result) {
                    result = entry.index;
                }
            }
        }
        return result;
    }

    if (fn.labels.has(target)) {
        return fn.labels.get(target);
    }

    const base = /^([A-Za-z_.$][A-Za-z0-9_.$]*)/.exec(target);
    return base && fn.labels.has(base[1]) ? fn.labels.get(base[1]) : undefined;
}

function stateKey(index, depth) {
    return `${index}:${depth}`;
}

function analyzeRegion(fn, startIndex, ordinal) {
    const startInstruction = fn.instructions[startIndex];
    const cliInstruction = fn.instructions[startIndex + 1];
    const baseBytes = startInstruction.bytes + cliInstruction.bytes;
    const startAfterCli = startIndex + 2;
    const startKey = stateKey(startAfterCli, 1);
    const endKey = 'END';
    const unknownKey = 'UNKNOWN';

    const nodes = new Map();
    const queue = [];
    const nestedStarts = new Set();
    const calls = new Set();
    const unknownInstructions = new Set();
    let unresolvedControl = false;
    let unmatchedExit = false;
    let truncated = false;

    nodes.set(endKey, { key: endKey, terminal: true, edges: [] });
    nodes.set(unknownKey, { key: unknownKey, terminal: true, edges: [] });

    function addNode(index, depth) {
        const key = stateKey(index, depth);
        if (!nodes.has(key)) {
            if (nodes.size >= MAX_REGION_STATES) {
                truncated = true;
                return unknownKey;
            }
            nodes.set(key, {
                key,
                index,
                depth,
                edges: []
            });
            queue.push(key);
        }
        return key;
    }

    function addEdge(node, target, bytes, cycles) {
        node.edges.push({ to: target, bytes, cycles });
    }

    function addNext(node, index, depth, bytes, cycles) {
        if (index >= fn.instructions.length) {
            addEdge(node, unknownKey, bytes, cycles);
            unmatchedExit = true;
            return;
        }
        addEdge(node, addNode(index, depth), bytes, cycles);
    }

    addNode(startAfterCli, 1);

    for (let head = 0; head < queue.length; head++) {
        const node = nodes.get(queue[head]);
        if (!node || node.terminal) {
            continue;
        }

        if (node.index >= fn.instructions.length) {
            addEdge(node, unknownKey, 0, 0);
            unmatchedExit = true;
            continue;
        }

        const instruction = fn.instructions[node.index];
        if (!instruction.known) {
            unknownInstructions.add(instruction.op);
        }

        if (instruction.kind === 'save') {
            const cli = fn.instructions[node.index + 1];
            if (node.index !== startIndex) {
                nestedStarts.add(node.index);
            }
            if (!cli) {
                addEdge(node, unknownKey, instruction.bytes, instruction.cycles);
                unresolvedControl = true;
                continue;
            }
            addNext(
                node,
                node.index + 2,
                node.depth + 1,
                instruction.bytes + cli.bytes,
                instruction.cycles + cli.cycles
            );
            continue;
        }

        if (instruction.kind === 'restore') {
            if (node.depth === 1) {
                addEdge(node, endKey, instruction.bytes, instruction.cycles);
            } else if (node.depth > 1) {
                addNext(
                    node,
                    node.index + 1,
                    node.depth - 1,
                    instruction.bytes,
                    instruction.cycles
                );
            } else {
                addEdge(node, unknownKey, instruction.bytes, instruction.cycles);
                unmatchedExit = true;
            }
            continue;
        }

        switch (instruction.kind) {
        case 'branch':
            if (instruction.targetIndex !== undefined) {
                addEdge(
                    node,
                    addNode(instruction.targetIndex, node.depth),
                    instruction.bytes,
                    2
                );
            } else {
                addEdge(node, unknownKey, instruction.bytes, 2);
                unresolvedControl = true;
            }
            addNext(node, node.index + 1, node.depth, instruction.bytes, 1);
            break;

        case 'skip': {
            addNext(node, node.index + 1, node.depth, instruction.bytes, 1);
            const next = fn.instructions[node.index + 1];
            const skipCycles = next && next.bytes > 2 ? 3 : 2;
            addNext(node, node.index + 2, node.depth, instruction.bytes, skipCycles);
            break;
        }

        case 'jump':
            if (instruction.targetIndex !== undefined) {
                addEdge(
                    node,
                    addNode(instruction.targetIndex, node.depth),
                    instruction.bytes,
                    instruction.cycles
                );
            } else {
                addEdge(node, unknownKey, instruction.bytes, instruction.cycles);
                unresolvedControl = true;
            }
            break;

        case 'call':
            calls.add(instruction.targetName || '<indirect>');
            addNext(
                node,
                node.index + 1,
                node.depth,
                instruction.bytes,
                instruction.cycles
            );
            break;

        case 'return':
            addEdge(node, unknownKey, instruction.bytes, instruction.cycles);
            unmatchedExit = true;
            break;

        default:
            addNext(
                node,
                node.index + 1,
                node.depth,
                instruction.bytes,
                instruction.cycles
            );
            break;
        }
    }

    const endReachable = hasPath(nodes, startKey, endKey);
    const cycle = hasCycle(nodes);
    const minPathBytes = endReachable
        ? shortestPath(nodes, startKey, endKey, 'bytes')
        : undefined;
    const minPathCycles = endReachable
        ? shortestPath(nodes, startKey, endKey, 'cycles')
        : undefined;
    const unknownExit = unresolvedControl || unmatchedExit;
    let maxPathBytes;
    let maxPathCycles;

    if (cycle || unknownExit) {
        maxPathBytes = Infinity;
        maxPathCycles = Infinity;
    } else {
        maxPathBytes = endReachable
            ? longestPath(nodes, startKey, endKey, 'bytes')
            : Infinity;
        maxPathCycles = endReachable
            ? longestPath(nodes, startKey, endKey, 'cycles')
            : Infinity;
    }

    const minBytes = minPathBytes === undefined ? undefined : baseBytes + minPathBytes;
    const maxBytes = maxPathBytes === undefined || maxPathBytes === Infinity
        ? Infinity
        : baseBytes + maxPathBytes;

    return {
        ordinal,
        startIndex,
        functionName: fn.name,
        sourceFile: startInstruction.location && startInstruction.location.file
            ? startInstruction.location.file
            : fn.file,
        location: startInstruction.location,
        minBytes,
        maxBytes,
        minCycles: minPathCycles,
        maxCycles: maxPathCycles,
        calls: Array.from(calls).sort(),
        unknownInstructions: Array.from(unknownInstructions).sort(),
        nestedStarts: Array.from(nestedStarts),
        loop: cycle,
        incomplete: unknownExit || truncated,
        truncated
    };
}

function hasPath(nodes, startKey, endKey) {
    if (!nodes.has(startKey)) {
        return false;
    }
    const seen = new Set([startKey]);
    const queue = [startKey];
    for (let head = 0; head < queue.length; head++) {
        const node = nodes.get(queue[head]);
        for (const edge of node.edges) {
            if (edge.to === endKey) {
                return true;
            }
            if (!seen.has(edge.to)) {
                seen.add(edge.to);
                queue.push(edge.to);
            }
        }
    }
    return false;
}

function hasCycle(nodes) {
    const indegree = new Map();
    for (const key of nodes.keys()) {
        indegree.set(key, 0);
    }
    for (const node of nodes.values()) {
        for (const edge of node.edges) {
            if (!indegree.has(edge.to)) {
                indegree.set(edge.to, 0);
            }
            indegree.set(edge.to, indegree.get(edge.to) + 1);
        }
    }

    const queue = [];
    for (const [key, degree] of indegree) {
        if (degree === 0) {
            queue.push(key);
        }
    }

    let visited = 0;
    for (let head = 0; head < queue.length; head++) {
        const node = nodes.get(queue[head]);
        visited++;
        if (!node) {
            continue;
        }
        for (const edge of node.edges) {
            const next = indegree.get(edge.to) - 1;
            indegree.set(edge.to, next);
            if (next === 0) {
                queue.push(edge.to);
            }
        }
    }
    return visited !== nodes.size;
}

function shortestPath(nodes, startKey, endKey, field) {
    if (!nodes.has(startKey)) {
        return undefined;
    }
    const distances = new Map([[startKey, 0]]);
    const visited = new Set();

    const heap = [{ key: startKey, distance: 0 }];
    const push = item => {
        heap.push(item);
        let index = heap.length - 1;
        while (index > 0) {
            const parent = Math.floor((index - 1) / 2);
            if (heap[parent].distance <= heap[index].distance) {
                break;
            }
            [heap[parent], heap[index]] = [heap[index], heap[parent]];
            index = parent;
        }
    };
    const pop = () => {
        const result = heap[0];
        const last = heap.pop();
        if (heap.length > 0) {
            heap[0] = last;
            let index = 0;
            for (;;) {
                const left = index * 2 + 1;
                const right = left + 1;
                let smallest = index;
                if (left < heap.length && heap[left].distance < heap[smallest].distance) {
                    smallest = left;
                }
                if (right < heap.length && heap[right].distance < heap[smallest].distance) {
                    smallest = right;
                }
                if (smallest === index) {
                    break;
                }
                [heap[index], heap[smallest]] = [heap[smallest], heap[index]];
                index = smallest;
            }
        }
        return result;
    };

    while (heap.length > 0) {
        const current = pop();
        if (visited.has(current.key)) {
            continue;
        }
        visited.add(current.key);
        if (current.key === endKey) {
            return current.distance;
        }
        const node = nodes.get(current.key);
        if (!node) {
            continue;
        }
        for (const edge of node.edges) {
            const nextDistance = current.distance + edge[field];
            if (nextDistance < (distances.get(edge.to) ?? Infinity)) {
                distances.set(edge.to, nextDistance);
                push({ key: edge.to, distance: nextDistance });
            }
        }
    }

    return undefined;
}

function longestPath(nodes, startKey, endKey, field) {
    if (!nodes.has(startKey) || !nodes.has(endKey)) {
        return undefined;
    }

    const indegree = new Map();
    for (const key of nodes.keys()) {
        indegree.set(key, 0);
    }
    for (const node of nodes.values()) {
        for (const edge of node.edges) {
            indegree.set(edge.to, indegree.get(edge.to) + 1);
        }
    }

    const queue = [];
    for (const [key, degree] of indegree) {
        if (degree === 0) {
            queue.push(key);
        }
    }

    const order = [];
    for (let head = 0; head < queue.length; head++) {
        const key = queue[head];
        order.push(key);
        const node = nodes.get(key);
        if (!node) {
            continue;
        }
        for (const edge of node.edges) {
            const next = indegree.get(edge.to) - 1;
            indegree.set(edge.to, next);
            if (next === 0) {
                queue.push(edge.to);
            }
        }
    }

    if (order.length !== nodes.size) {
        return undefined;
    }

    const longest = new Map([[endKey, 0]]);
    for (let index = order.length - 1; index >= 0; index--) {
        const key = order[index];
        if (key === endKey) {
            continue;
        }
        const node = nodes.get(key);
        if (!node) {
            continue;
        }
        let best;
        for (const edge of node.edges) {
            const candidate = longest.get(edge.to);
            if (candidate === undefined) {
                continue;
            }
            const value = edge[field] + candidate;
            if (best === undefined || value > best) {
                best = value;
            }
        }
        if (best !== undefined) {
            longest.set(key, best);
        }
    }

    return longest.get(startKey);
}

function summarize(regions) {
    if (regions.length === 0) {
        return undefined;
    }

    const result = {
        count: regions.length,
        minBytes: undefined,
        maxBytes: undefined,
        minCycles: undefined,
        maxCycles: undefined
    };

    for (const region of regions) {
        if (region.minBytes !== undefined) {
            result.minBytes = result.minBytes === undefined
                ? region.minBytes
                : Math.min(result.minBytes, region.minBytes);
        }
        if (region.maxBytes !== undefined) {
            result.maxBytes = result.maxBytes === undefined
                ? region.maxBytes
                : Math.max(result.maxBytes, region.maxBytes);
        }
        if (region.minCycles !== undefined) {
            result.minCycles = result.minCycles === undefined
                ? region.minCycles
                : Math.min(result.minCycles, region.minCycles);
        }
        if (region.maxCycles !== undefined) {
            result.maxCycles = result.maxCycles === undefined
                ? region.maxCycles
                : Math.max(result.maxCycles, region.maxCycles);
        }
    }

    return result;
}

function analyzeBlockingFiles(files, options) {
    const fCpuInfo = options && options.fCpuInfo
        ? options.fCpuInfo
        : {
            hz: options && options.fCpu ? options.fCpu : DEFAULT_FCPU,
            source: 'default',
            flag: undefined
        };

    const regions = [];
    const unknownInstructions = new Set();

    for (const file of files || []) {
        const functions = parseAssembly(file.text || '');
        for (const fn of functions) {
            for (const mnemonic of fn.unknownInstructions) {
                unknownInstructions.add(mnemonic);
            }

            const saveStarts = Array.from(fn.saveStarts.keys()).sort((a, b) => a - b);
            const functionRegions = saveStarts.map((startIndex, index) =>
                analyzeRegion(fn, startIndex, index + 1)
            );

            const byStart = new Map(
                functionRegions.map(region => [region.startIndex, region])
            );
            for (const region of functionRegions) {
                region.outermost = true;
            }
            for (const region of functionRegions) {
                for (const nestedStart of region.nestedStarts) {
                    if (nestedStart === region.startIndex) {
                        continue;
                    }
                    const nested = byStart.get(nestedStart);
                    if (nested) {
                        nested.outermost = false;
                    }
                }
            }

            for (const region of functionRegions) {
                region.file = file.file;
                regions.push(region);
            }
        }
    }

    const outermost = regions.filter(region => region.outermost);
    return {
        fCpuInfo,
        regions,
        unknownInstructions: Array.from(unknownInstructions).sort(),
        summary: {
            all: summarize(regions),
            outermost: summarize(outermost)
        }
    };
}

function formatNumberRange(min, max) {
    if (min === undefined && max === undefined) {
        return 'n/a';
    }
    if (min === undefined) {
        return `?..${max === Infinity ? 'unbounded' : max}`;
    }
    if (max === undefined) {
        return `${min}..?`;
    }
    if (max === Infinity) {
        return `${min}..unbounded`;
    }
    if (min === max) {
        return String(min);
    }
    return `${min}..${max}`;
}

function formatTable(headers, rows) {
    const widths = headers.map((header, column) =>
        Math.max(
            header.length,
            ...rows.map(row => String(row[column]).length)
        )
    );
    const render = row => row
        .map((cell, column) => column === widths.length - 1
            ? String(cell)
            : String(cell).padEnd(widths[column])
        )
        .join('  ')
        .replace(/\s+$/, '');

    return [
        render(headers),
        widths.map(width => '-'.repeat(width)).join('  '),
        ...rows.map(render)
    ];
}

function cyclesToTime(cycles, fCpu) {
    if (cycles === undefined || cycles === null) {
        return undefined;
    }
    if (cycles === Infinity) {
        return Infinity;
    }
    if (!Number.isFinite(fCpu) || fCpu <= 0) {
        return undefined;
    }
    return cycles * 1e6 / fCpu;
}

function formatTime(us) {
    if (us === undefined || us === null) {
        return 'n/a';
    }
    if (us === Infinity) {
        return 'unbounded';
    }
    if (us >= 1000) {
        return `${(us / 1000).toFixed(3)} ms`;
    }
    if (us >= 1) {
        return `${us.toFixed(3)} µs`;
    }
    const ns = us * 1000;
    return `${Number.isInteger(ns) ? ns : ns.toFixed(1)} ns`;
}

function formatTimeRangePair(minCycles, maxCycles, fCpu) {
    const min = cyclesToTime(minCycles, fCpu);
    const max = cyclesToTime(maxCycles, fCpu);
    if (min === undefined && max === undefined) {
        return 'n/a';
    }
    if (min === undefined) {
        return `?..${formatTime(max)}`;
    }
    if (max === undefined) {
        return `${formatTime(min)}..?`;
    }
    if (min === max) {
        return formatTime(min);
    }
    return `${formatTime(min)}..${formatTime(max)}`;
}

function formatDisplayPath(file) {
    if (typeof file === 'string' && process.platform === 'win32') {
        const match = /^\/([A-Za-z])\/(.*)$/.exec(file);
        if (match) {
            return `${match[1].toUpperCase()}:\\${match[2].replace(/\//g, '\\')}`;
        }
    }
    return file;
}

function formatLocation(region, baseDirectory) {
    const location = region.location;
    let file = formatDisplayPath(location && location.file
        ? location.file
        : (region.file || region.sourceFile));
    if (file && baseDirectory) {
        const relative = path.relative(
            formatDisplayPath(baseDirectory),
            file
        );
        if (relative &&
            relative !== '..' &&
            !relative.startsWith(`..${path.sep}`) &&
            !path.isAbsolute(relative)) {
            file = relative;
        }
    }
    if (location && location.line) {
        return `${file}:${location.line}`;
    }
    return file || '<unknown>';
}

function formatFcpu(fCpuInfo) {
    if (!fCpuInfo) {
        return `F_CPU: ${DEFAULT_FCPU} Hz (default)`;
    }
    if (fCpuInfo.invalid !== undefined) {
        return `F_CPU: ${fCpuInfo.hz} Hz (default; cannot parse ${fCpuInfo.flag || `-DF_CPU=${fCpuInfo.invalid}`})`;
    }
    if (fCpuInfo.flag) {
        return `F_CPU: ${fCpuInfo.hz} Hz (from ${fCpuInfo.source || 'build flags'}: ${fCpuInfo.flag})`;
    }
    return `F_CPU: ${fCpuInfo.hz} Hz (default; no -DF_CPU found)`;
}

function formatFunctionName(name, vectorNames) {
    if (!vectorNames || typeof name !== 'string') {
        return name;
    }
    const match = /^__vector_(\d+)(?:\..*)?$/.exec(name);
    if (!match) {
        return name;
    }
    const vector = vectorNames[match[1]];
    return vector ? `${name} (${vector})` : name;
}

function regionNotes(region) {
    const notes = [];
    if (region.calls.length > 0) {
        notes.push(`calls: ${region.calls.join(', ')}`);
    }
    if (region.unknownInstructions.length > 0) {
        notes.push(`unknown: ${region.unknownInstructions.join(', ')}`);
    }
    if (region.loop) {
        notes.push('loop');
    }
    if (region.incomplete) {
        notes.push('incomplete');
    }
    return notes.join('; ');
}

function formatBlockingReport(analysis, meta) {
    const info = meta || {};
    const prefix = info.prefix ? `${info.prefix} ` : '';
    const lines = [];
    const push = text => {
        if (text === '') {
            lines.push(prefix.replace(/\s+$/, ''));
        } else {
            lines.push(prefix + text);
        }
    };
    const fCpu = analysis.fCpuInfo && analysis.fCpuInfo.hz;
    const regions = analysis.regions || [];
    const outermost = regions.filter(region => region.outermost);

    push('Blocking report');
    if (info.target) {
        push(`Target: ${info.target}`);
    }
    if (info.label) {
        push(`Input: ${info.label}`);
    }
    push(formatFcpu(analysis.fCpuInfo));

    if (regions.length === 0) {
        push('No blocking regions found.');
        return lines;
    }

    push(
        `Blocking regions: ${regions.length} ` +
        `(outermost ${outermost.length}, nested ${regions.length - outermost.length})`
    );
    push('');

    const regionRows = regions.map((region, index) => [
        String(index + 1),
        formatLocation(region, info.baseDirectory),
        formatFunctionName(region.functionName, info.vectorNames),
        region.outermost ? 'outer' : 'nested',
        formatNumberRange(region.minBytes, region.maxBytes),
        formatNumberRange(region.minCycles, region.maxCycles),
        formatTimeRangePair(region.minCycles, region.maxCycles, fCpu),
        regionNotes(region)
    ]);
    const regionTable = formatTable(
        ['#', 'Location', 'Function', 'Scope', 'Size, B', 'Delay, cycles', 'Delay, time', 'Notes'],
        regionRows
    );
    for (const line of regionTable) {
        push(line);
    }

    push('');
    push('Summary:');
    const summaryRows = [];
    if (analysis.summary.all) {
        summaryRows.push([
            'all',
            String(analysis.summary.all.count),
            formatNumberRange(analysis.summary.all.minBytes, analysis.summary.all.maxBytes),
            formatNumberRange(analysis.summary.all.minCycles, analysis.summary.all.maxCycles),
            formatTimeRangePair(
                analysis.summary.all.minCycles,
                analysis.summary.all.maxCycles,
                fCpu
            )
        ]);
    }
    if (analysis.summary.outermost) {
        summaryRows.push([
            'outermost (added delay)',
            String(analysis.summary.outermost.count),
            formatNumberRange(
                analysis.summary.outermost.minBytes,
                analysis.summary.outermost.maxBytes
            ),
            formatNumberRange(
                analysis.summary.outermost.minCycles,
                analysis.summary.outermost.maxCycles
            ),
            formatTimeRangePair(
                analysis.summary.outermost.minCycles,
                analysis.summary.outermost.maxCycles,
                fCpu
            )
        ]);
    }
    const summaryTable = formatTable(
        ['Scope', 'Regions', 'Size, B', 'Delay, cycles', 'Delay, time'],
        summaryRows
    );
    for (const line of summaryTable) {
        push(`  ${line}`);
    }

    const callRegions = regions.filter(region => region.calls.length > 0);
    const loopRegions = regions.filter(region => region.loop);
    const incompleteRegions = regions.filter(region => region.incomplete);

    push('');
    push('Notes:');
    push('  size = bytes from in SREG through matching out SREG on a path.');
    push('  delay = cycles from after cli through matching out SREG.');
    push('  ranges are minimum..maximum over the control-flow paths.');
    push('  nested regions are included in their parent path.');
    push('  cycles use classic AVR8 timing from pre-link assembly.');
    if (callRegions.length > 0) {
        push(
            `  called function bodies are not included: ` +
            `${callRegions.length} region(s) contain calls.`
        );
    }
    if (loopRegions.length > 0) {
        push(
            `  loops inside a region make its max unbounded: ` +
            `${loopRegions.length} region(s).`
        );
    }
    if (incompleteRegions.length > 0) {
        push(
            `  unknown or incomplete control flow: ` +
            `${incompleteRegions.length} region(s).`
        );
    }
    if (analysis.unknownInstructions && analysis.unknownInstructions.length > 0) {
        push(
            `  unknown instruction(s): ` +
            analysis.unknownInstructions.join(', ')
        );
    }

    return lines;
}

module.exports = {
    DEFAULT_FCPU,
    extractFcpu,
    analyzeBlockingFiles,
    formatBlockingReport
};
