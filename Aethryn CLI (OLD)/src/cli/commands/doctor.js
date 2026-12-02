import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { paint, success, failure, heading, info, warn } from '../utils.js';
import { ROOT_DIR } from '../utils.js';

/**
 * `aethryn doctor` — диагностика окружения.
 */

function hasCommand(command) {
  try {
    const result = spawn('sh', ['-c', `command -v ${command}`], { stdio: 'ignore' });
    return result.status === 0;
  } catch {
    return false;
  }
}

export async function run({ cwd }) {
  heading('Диагностика AETHRYN');

  const nodeVersion = process.versions.node;
  const nodeOk = Number(nodeVersion.split('.')[0]) >= 20;
  nodeOk ? success(`Node.js ${nodeVersion}`) : failure(`Node.js ${nodeVersion} — требуется версия 20 или новее`);

  const isTTY = process.stdout.isTTY;
  isTTY ? success('терминал поддерживает TrueColor и raw-режим') : warn('вывод не в TTY — игры и студия работать не будут');

  if (isTTY) {
    const size = { width: process.stdout.columns ?? 80, height: process.stdout.rows ?? 24 };
    size.width >= 60 && size.height >= 20
      ? success(`размер терминала ${size.width}x${size.height}`)
      : warn(`размер терминала ${size.width}x${size.height} — рекомендуется от 80x24`);
  }

  for (const player of ['ffplay', 'aplay', 'afplay', 'paplay']) {
    if (hasCommand(player)) {
      success(`аудиоплеер найден: ${player}`);
      break;
    }
  }
  info('аудиоплеер не найден — звук будет работать как сигнал терминала (BEL)');

  const docsDir = path.join(ROOT_DIR, 'docs');
  fs.existsSync(docsDir)
    ? success(`документация: ${path.relative(cwd, docsDir) || 'docs/'}`)
    : warn('каталог docs/ не найден');

  const examplesDir = path.join(ROOT_DIR, 'examples');
  if (fs.existsSync(examplesDir)) {
    const count = fs.readdirSync(examplesDir).filter((name) => fs.statSync(path.join(examplesDir, name)).isDirectory()).length;
    success(`примеров: ${count}`);
  }

  success(`рабочий каталог: ${cwd}`);
}
