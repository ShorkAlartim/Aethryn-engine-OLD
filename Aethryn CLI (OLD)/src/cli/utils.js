import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Общие утилиты CLI: разбор аргументов, работа с проектом, вывод.
 */

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const argument = argv[i];
    if (argument.startsWith('--')) {
      const [rawKey, inlineValue] = argument.slice(2).split('=');
      const key = rawKey.replace(/-/g, '_');
      if (inlineValue !== undefined) {
        flags[key] = inlineValue;
      } else if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
        flags[key] = argv[++i];
      } else {
        flags[key] = true;
      }
      continue;
    }
    if (argument.startsWith('-') && argument.length > 1) {
      const key = argument.slice(1);
      flags[key] = true;
      continue;
    }
    positional.push(argument);
  }
  return { positional, flags };
}

export function findProjectRoot(start = process.cwd()) {
  let current = path.resolve(start);
  while (true) {
    if (fs.existsSync(path.join(current, 'project.aeth'))) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export function projectManifest(projectRoot) {
  const manifestPath = path.join(projectRoot, 'project.aeth');
  if (!fs.existsSync(manifestPath)) return null;
  const source = fs.readFileSync(manifestPath, 'utf8');
  const manifest = {};
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('--')) continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?),?$/.exec(line);
    if (!match) continue;
    const [, key, rawValue] = match;
    let value = rawValue.trim();
    if (value.endsWith(',')) value = value.slice(0, -1);
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    else if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);
    else if (value === 'true') value = true;
    else if (value === 'false') value = false;
    else if (value !== '' && !Number.isNaN(Number(value))) value = Number(value);
    manifest[key] = value;
  }
  return manifest;
}

export function findEntryFile(projectRoot, manifest) {
  if (manifest?.entry) {
    const candidate = path.resolve(projectRoot, manifest.entry);
    if (fs.existsSync(candidate)) return candidate;
  }
  const candidates = [
    'src/main.aeth',
    'src/main.lua',
    'main.aeth',
    'main.lua',
  ];
  for (const candidate of candidates) {
    const full = path.resolve(projectRoot, candidate);
    if (fs.existsSync(full)) return full;
  }
  return null;
}

export function collectScripts(directory, result = []) {
  if (!fs.existsSync(directory)) return result;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) collectScripts(full, result);
    else if (/\.(aeth|lua)$/i.test(entry.name)) result.push(full);
  }
  return result;
}

export function formatPath(filePath, root = process.cwd()) {
  const relative = path.relative(root, filePath);
  return relative.startsWith('..') ? filePath : relative;
}

/** Простая цветовая раскраска для CLI (TrueColor). */
export const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[38;2;255;100;100m',
  green: '\x1b[38;2;120;220;140m',
  yellow: '\x1b[38;2;255;210;110m',
  blue: '\x1b[38;2;120;180;255m',
  magenta: '\x1b[38;2;220;140;255m',
  cyan: '\x1b[38;2;110;220;230m',
  gray: '\x1b[38;2;160;160;175m',
};

export function paint(color, text) {
  if (!process.stdout.isTTY) return text;
  return `${colors[color] ?? ''}${text}${colors.reset}`;
}

export function heading(text) {
  process.stdout.write(`\n${paint('bold', text)}\n`);
}

export function success(text) {
  process.stdout.write(`${paint('green', '✔')} ${text}\n`);
}

export function failure(text) {
  process.stderr.write(`${paint('red', '✖')} ${text}\n`);
}

export function info(text) {
  process.stdout.write(`${paint('cyan', 'ℹ')} ${text}\n`);
}

export function warn(text) {
  process.stdout.write(`${paint('yellow', '⚠')} ${text}\n`);
}
