import path from 'node:path';
import { findProjectRoot, projectManifest } from '../utils.js';
import { Studio } from '../tui/studio.js';

/**
 * `aethryn studio` — терминальная студия.
 */

export async function run({ flags, cwd }) {
  const projectRoot = flags.project
    ? path.resolve(cwd, String(flags.project))
    : (findProjectRoot(cwd) ?? cwd);

  if (!process.stdout.isTTY) {
    process.stderr.write('\x1b[31m✖\x1b[0m студия требует интерактивный терминал (TTY)\n');
    process.stderr.write('\x1b[90m  Подсказка: запустите в обычном терминале, а не через pipe.\x1b[0m\n');
    process.exitCode = 1;
    return;
  }

  const studio = new Studio({
    projectRoot,
    manifest: projectManifest(projectRoot),
  });
  await studio.start();
}
