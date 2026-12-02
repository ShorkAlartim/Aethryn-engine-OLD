import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const CLI = fileURLToPath(new URL('../bin/aethryn.js', import.meta.url));

async function cli(args, options = {}) {
  try {
    const { stdout, stderr } = await run(process.execPath, [CLI, ...args], { ...options, cwd: options.cwd ?? process.cwd() });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

/** Запуск CLI с переданным вводом (для REPL). */
function cliWithInput(args, input, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: options.cwd ?? process.cwd(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => resolve({ code: code ?? 0, stdout, stderr }));
    child.stdin.end(input);
  });
}

test('CLI: --version печатает версию', async () => {
  const result = await cli(['--version']);
  assert.equal(result.code, 0);
  assert.match(result.stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test('CLI: help перечисляет команды', async () => {
  const result = await cli(['help']);
  assert.equal(result.code, 0);
  for (const command of ['init', 'run', 'check', 'studio', 'docs', 'stdlib']) {
    assert.ok(result.stdout.includes(command), `команда ${command} отсутствует в справке`);
  }
});

test('CLI: init создаёт рабочий проект', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aethryn-test-'));
  const result = await cli(['init', 'game'], { cwd: directory });
  assert.equal(result.code, 0);
  assert.ok(fs.existsSync(path.join(directory, 'game', 'project.aeth')));
  assert.ok(fs.existsSync(path.join(directory, 'game', 'src', 'main.aeth')));
  assert.ok(fs.existsSync(path.join(directory, 'game', 'assets', 'sprites', 'hero.spr')));

  const check = await cli(['check'], { cwd: path.join(directory, 'game') });
  assert.equal(check.code, 0);
  fs.rmSync(directory, { recursive: true, force: true });
});

test('CLI: check сообщает об ошибке синтаксиса', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aethryn-test-'));
  fs.writeFileSync(path.join(directory, 'broken.aeth'), 'local = = 3');
  const result = await cli(['check', 'broken.aeth'], { cwd: directory });
  assert.equal(result.code, 1);
  assert.match(`${result.stdout}${result.stderr}`, /ошиб/i);
  fs.rmSync(directory, { recursive: true, force: true });
});

test('CLI: run в headless-режиме выполняет скрипт', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aethryn-test-'));
  fs.writeFileSync(path.join(directory, 'script.aeth'), 'print("скрипт выполнен")');
  const result = await cli(['run', 'script.aeth', '--headless'], { cwd: directory, timeout: 5000 });
  assert.equal(result.code, 0);
  assert.match(result.stdout, /скрипт выполнен/);
  fs.rmSync(directory, { recursive: true, force: true });
});

test('CLI: run запускает игру проекта в headless-режиме', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aethryn-test-'));
  fs.mkdirSync(path.join(directory, 'src'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'project.aeth'), 'name = "mini"\nentry = "src/main.aeth"\n');
  fs.writeFileSync(
    path.join(directory, 'src', 'main.aeth'),
    'function init() aeth.log.info("игра стартовала") end\n'
    + 'function update(dt) end\nfunction draw() aeth.draw.text(0, 0, "ok") end',
  );
  const result = await cli(['run', '--headless', '--frames', '5'], { cwd: directory, timeout: 5000 });
  assert.equal(result.code, 0);
  assert.match(result.stdout, /игра стартовала/);
  fs.rmSync(directory, { recursive: true, force: true });
});

test('CLI: repl вычисляет выражения и сохраняет переменные', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aethryn-test-'));
  const result = await cliWithInput(['repl'], 'local x = 6\nx * 7\n.exit\n', { cwd: directory });
  assert.equal(result.code, 0);
  assert.match(result.stdout, /42/);
  fs.rmSync(directory, { recursive: true, force: true });
});

test('CLI: run принимает каталог проекта и манифест', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aethryn-test-'));
  fs.mkdirSync(path.join(directory, 'src'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'project.aeth'), 'name = "mini"\nentry = "src/main.aeth"\n');
  fs.writeFileSync(
    path.join(directory, 'src', 'main.aeth'),
    'function init() aeth.log.info("игра стартовала") end\n'
    + 'function update(dt) end\nfunction draw() end',
  );

  const byDirectory = await cli(['run', '.', '--headless', '--frames', '3'], { cwd: directory, timeout: 5000 });
  assert.equal(byDirectory.code, 0);
  assert.match(byDirectory.stdout, /игра стартовала/);

  const byManifest = await cli(['run', 'project.aeth', '--headless', '--frames', '3'], { cwd: directory, timeout: 5000 });
  assert.equal(byManifest.code, 0);
  assert.match(byManifest.stdout, /игра стартовала/);

  fs.rmSync(directory, { recursive: true, force: true });
});

test('CLI: stdlib показывает список модулей', async () => {
  const result = await cli(['stdlib']);
  assert.equal(result.code, 0);
  assert.ok(result.stdout.includes('string'));
  assert.ok(result.stdout.includes('coroutine'));
});

test('CLI: неизвестная команда завершается с ошибкой', async () => {
  const result = await cli(['несуществует']);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /неизвестная команда/i);
});
