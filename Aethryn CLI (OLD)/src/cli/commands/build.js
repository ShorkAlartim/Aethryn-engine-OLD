import fs from 'node:fs';
import path from 'node:path';
import { findProjectRoot, projectManifest, findEntryFile, paint, success, failure, heading, info, ROOT_DIR } from '../utils.js';

/**
 * `aethryn build` — подготовка проекта к запуску (сборка в dist/).
 */

export async function run({ flags, cwd }) {
  const projectRoot = findProjectRoot(cwd) ?? cwd;
  const manifest = projectManifest(projectRoot);
  if (!manifest) {
    failure('project.aeth не найден — это не проект AETHRYN');
    process.exitCode = 1;
    return;
  }

  const entry = findEntryFile(projectRoot, manifest);
  if (!entry) {
    failure('точка входа не найдена');
    process.exitCode = 1;
    return;
  }

  const outDir = path.resolve(cwd, String(flags.out ?? 'dist'));
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  heading(`Сборка проекта в ${path.relative(cwd, outDir) || outDir}`);

  const copyDirectory = (from, to) => {
    if (!fs.existsSync(from)) return 0;
    let count = 0;
    fs.mkdirSync(to, { recursive: true });
    for (const entryItem of fs.readdirSync(from, { withFileTypes: true })) {
      const source = path.join(from, entryItem.name);
      const target = path.join(to, entryItem.name);
      if (entryItem.isDirectory()) {
        count += copyDirectory(source, target);
      } else {
        fs.copyFileSync(source, target);
        count++;
      }
    }
    return count;
  };

  const scriptCount = copyDirectory(path.join(projectRoot, 'src'), path.join(outDir, 'src'));
  const assetCount = copyDirectory(path.join(projectRoot, 'assets'), path.join(outDir, 'assets'));
  fs.copyFileSync(path.join(projectRoot, 'project.aeth'), path.join(outDir, 'project.aeth'));

  const launcher = `#!/bin/sh
# Запуск собранной игры AETHRYN
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
if command -v aethryn >/dev/null 2>&1; then
  exec aethryn run "$DIR/project.aeth" "$@"
else
  exec node "${path.join(ROOT_DIR, 'bin', 'aethryn.js')}" run "$DIR/project.aeth" "$@"
fi
`;
  fs.writeFileSync(path.join(outDir, 'run.sh'), launcher, { mode: 0o755 });

  info(`скриптов: ${scriptCount}, ресурсов: ${assetCount}`);
  success(`сборка готова: ${paint('cyan', path.relative(cwd, outDir) || outDir)}`);
  info(`Запуск: ${paint('cyan', `aethryn run ${path.relative(cwd, path.join(outDir, 'project.aeth'))}`)}`);
}
