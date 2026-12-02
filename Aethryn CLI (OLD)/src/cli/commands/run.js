import fs from 'node:fs';
import path from 'node:path';
import { Engine } from '../../engine/engine.js';
import { findProjectRoot, projectManifest, findEntryFile, paint, failure, info } from '../utils.js';
import { LuaError } from '../../lang/interpreter.js';
import { AethrynSyntaxError } from '../../lang/diagnostics.js';

/**
 * `aethryn run` / `aethryn play` — запуск игры.
 */

export async function run({ args, flags, cwd }) {
  const target = args[0];
  let projectRoot = null;
  let manifest = null;
  let entry = null;

  if (target) {
    const resolved = path.resolve(cwd, target);
    if (!fs.existsSync(resolved)) {
      failure(`файл не найден: ${target}`);
      process.exitCode = 1;
      return;
    }
    if (fs.statSync(resolved).isDirectory()) {
      // Запуск каталога проекта: aethryn run examples/pong
      projectRoot = findProjectRoot(resolved) ?? resolved;
      manifest = projectManifest(projectRoot);
      entry = findEntryFile(projectRoot, manifest);
      if (!entry) {
        failure('точка входа не найдена (ожидается src/main.aeth)');
        process.exitCode = 1;
        return;
      }
    } else if (path.basename(resolved) === 'project.aeth') {
      // Запуск через манифест: aethryn run dist/project.aeth
      projectRoot = path.dirname(resolved);
      manifest = projectManifest(projectRoot);
      entry = findEntryFile(projectRoot, manifest);
      if (!entry) {
        failure('точка входа не найдена (ожидается src/main.aeth)');
        process.exitCode = 1;
        return;
      }
    } else {
      entry = resolved;
      projectRoot = findProjectRoot(path.dirname(entry)) ?? path.dirname(entry);
    }
  } else {
    projectRoot = findProjectRoot(cwd);
    if (!projectRoot) {
      failure('проект не найден (нет project.aeth). Создайте проект: aethryn init <имя>');
      process.exitCode = 1;
      return;
    }
    manifest = projectManifest(projectRoot);
    entry = findEntryFile(projectRoot, manifest);
    if (!entry) {
      failure('точка входа не найдена (ожидается src/main.aeth)');
      process.exitCode = 1;
      return;
    }
  }

  const manifestValues = manifest ?? projectManifest(projectRoot) ?? {};

  const engine = new Engine({
    projectRoot,
    title: String(flags.title ?? manifestValues.title ?? 'AETHRYN'),
    headless: Boolean(flags.headless),
    showHud: flags.hud !== false && flags.no_hud !== true && manifestValues.hud !== false,
    escapeToQuit: flags.escape !== false,
    maxHeadlessFrames: flags.frames !== undefined ? Number(flags.frames) : undefined,
  });

  const width = Number(flags.width ?? manifestValues.width ?? 0);
  const height = Number(flags.height ?? manifestValues.height ?? 0);
  if (width > 0 || height > 0) {
    engine.resize(width || engine.grid.width, height || engine.grid.height);
  }

  if (flags.headless) {
    info(`headless-запуск: ${path.relative(projectRoot, entry) || entry}`);
  }

  try {
    await engine.start(entry);
  } catch (error) {
    if (error instanceof AethrynSyntaxError) {
      failure(error.format());
    } else if (error instanceof LuaError) {
      failure(`ошибка выполнения: ${typeof error.value === 'string' ? error.value : 'таблица ошибки'}`);
      if (process.env.AETHRYN_DEBUG) process.stderr.write(`${error.stack}\n`);
    } else {
      failure(error?.message ?? String(error));
      if (process.env.AETHRYN_DEBUG) process.stderr.write(`${error?.stack ?? ''}\n`);
    }
    process.exitCode = 1;
  }
}
