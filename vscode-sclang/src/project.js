'use strict';

const fs = require('fs');
const path = require('path');

const PROJECT_FILE_NAME = 'sclang.project.json';
const SKIPPED_DIRECTORIES = new Set(['.git', '.vs', 'node_modules']);

function toDirectory(value) {
    try {
        if (fs.statSync(value).isFile()) {
            return path.dirname(value);
        }
    } catch (error) {
        // The path may not exist yet (for example, an unsaved file's directory
        // is usually fine, but a completely new directory is still a directory).
    }
    return path.resolve(value);
}

/**
 * Walk up from startDirectory looking for a project manifest. If stopDirectory
 * is given, the search includes stopDirectory and does not go above it.
 */
function findProjectFile(startDirectory, projectFileName, stopDirectory) {
    const fileName = projectFileName || PROJECT_FILE_NAME;
    const stop = stopDirectory ? path.resolve(stopDirectory) : undefined;
    let directory = toDirectory(startDirectory);

    for (;;) {
        const candidate = path.join(directory, fileName);
        try {
            if (fs.statSync(candidate).isFile()) {
                return candidate;
            }
        } catch (error) {
            // Not here; continue with the parent.
        }
        if (stop && directory === stop) {
            return undefined;
        }
        const parent = path.dirname(directory);
        if (parent === directory) {
            return undefined;
        }
        directory = parent;
    }
}

function normalizeRelativePath(value) {
    return String(value).replace(/\\/g, '/').replace(/^\.\//, '');
}

function globToRegExp(pattern) {
    const normalized = normalizeRelativePath(pattern);
    let source = '^';
    for (let i = 0; i < normalized.length; i++) {
        const char = normalized[i];
        if (char === '*') {
            if (normalized[i + 1] === '*') {
                if (normalized[i + 2] === '/') {
                    source += '(?:.*/)?';
                    i += 2;
                } else {
                    source += '.*';
                    i += 1;
                }
            } else {
                source += '[^/]*';
            }
        } else if (char === '?') {
            source += '[^/]';
        } else if ('.+^${}()|[]\\'.includes(char)) {
            source += '\\' + char;
        } else {
            source += char;
        }
    }
    source += '$';
    return new RegExp(source, process.platform === 'win32' ? 'i' : '');
}

function matchesPattern(relativePath, pattern) {
    return globToRegExp(pattern).test(normalizeRelativePath(relativePath));
}

function listFiles(rootDirectory, directory, relativePrefix) {
    const result = [];
    let entries;
    try {
        entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch (error) {
        return result;
    }
    for (const entry of entries) {
        const absolute = path.join(directory, entry.name);
        const relative = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
            if (SKIPPED_DIRECTORIES.has(entry.name)) {
                continue;
            }
            result.push(...listFiles(rootDirectory, absolute, relative));
        } else if (entry.isFile()) {
            result.push(relative);
        }
    }
    return result;
}

/**
 * Expand the manifest's source patterns (relative to the manifest directory)
 * into a sorted, unique list of absolute source paths.
 */
function expandSources(projectDirectory, patterns) {
    if (!Array.isArray(patterns) || patterns.length === 0) {
        throw new Error('The project manifest must contain a non-empty "sources" array.');
    }
    const allFiles = listFiles(projectDirectory, projectDirectory, '');
    const selected = new Set();
    const unmatched = [];

    for (const pattern of patterns) {
        if (typeof pattern !== 'string' || !pattern.trim()) {
            throw new Error('Every entry in "sources" must be a non-empty string.');
        }
        const normalized = normalizeRelativePath(pattern.trim());
        if (path.isAbsolute(pattern) || normalized.startsWith('/')) {
            throw new Error(`Source pattern must be relative to the project file: ${pattern}`);
        }
        const regex = globToRegExp(normalized);
        let found = 0;
        for (const file of allFiles) {
            if (regex.test(file)) {
                selected.add(path.resolve(projectDirectory, file));
                found++;
            }
        }
        if (found === 0) {
            unmatched.push(pattern);
        }
    }

    if (unmatched.length > 0) {
        throw new Error(`No source files match: ${unmatched.join(', ')}`);
    }
    if (selected.size === 0) {
        throw new Error('The project manifest did not select any source files.');
    }
    return Array.from(selected).sort((a, b) => a.localeCompare(b));
}

function stringArray(value, fieldName) {
    if (value === undefined) {
        return [];
    }
    if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
        throw new Error(`"${fieldName}" must be an array of strings.`);
    }
    return value.slice();
}

function optionalString(value, fieldName) {
    if (value === undefined || value === null || value === '') {
        return undefined;
    }
    if (typeof value !== 'string') {
        throw new Error(`"${fieldName}" must be a string.`);
    }
    return value;
}

function normalizeManifest(data, manifestPath) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('The project manifest must be a JSON object.');
    }

    const projectDirectory = path.dirname(path.resolve(manifestPath));
    const sources = stringArray(data.sources, 'sources');
    if (sources.length === 0) {
        throw new Error('The project manifest must contain a non-empty "sources" array.');
    }

    const name = optionalString(data.name, 'name') || path.basename(projectDirectory);
    const outputName = optionalString(data.outputName, 'outputName') || name;
    if (/[\\/]/.test(outputName)) {
        throw new Error('"outputName" must not contain path separators.');
    }

    let generateHex;
    if (data.generateHex !== undefined) {
        if (typeof data.generateHex !== 'boolean') {
            throw new Error('"generateHex" must be a boolean.');
        }
        generateHex = data.generateHex;
    }

    let generateBin;
    if (data.generateBin !== undefined) {
        if (typeof data.generateBin !== 'boolean') {
            throw new Error('"generateBin" must be a boolean.');
        }
        generateBin = data.generateBin;
    }

    let generateLss;
    if (data.generateLss !== undefined) {
        if (typeof data.generateLss !== 'boolean') {
            throw new Error('"generateLss" must be a boolean.');
        }
        generateLss = data.generateLss;
    }

    return {
        manifestPath: path.resolve(manifestPath),
        directory: projectDirectory,
        name,
        outputName,
        sources,
        includeDirectories: stringArray(data.includeDirectories, 'includeDirectories'),
        compilerFlags: stringArray(data.compilerFlags, 'compilerFlags'),
        linkerFlags: stringArray(data.linkerFlags, 'linkerFlags'),
        mcu: optionalString(data.mcu, 'mcu'),
        optimization: optionalString(data.optimization, 'optimization'),
        outputDirectory: optionalString(data.outputDirectory, 'outputDirectory'),
        generateHex,
        generateBin,
        generateLss
    };
}

function loadManifest(manifestPath) {
    let text;
    try {
        text = fs.readFileSync(manifestPath, 'utf8');
    } catch (error) {
        throw new Error(`Cannot read project file ${manifestPath}: ${error.message}`);
    }

    let data;
    try {
        data = JSON.parse(text);
    } catch (error) {
        throw new Error(`Invalid JSON in project file ${manifestPath}: ${error.message}`);
    }
    return normalizeManifest(data, manifestPath);
}

function getObjectRelativePath(projectDirectory, sourcePath) {
    const relative = normalizeRelativePath(path.relative(projectDirectory, sourcePath));
    const extension = path.extname(relative);
    return (extension ? relative.slice(0, -extension.length) : relative) + '.o';
}

module.exports = {
    PROJECT_FILE_NAME,
    findProjectFile,
    globToRegExp,
    matchesPattern,
    expandSources,
    normalizeManifest,
    loadManifest,
    getObjectRelativePath
};
