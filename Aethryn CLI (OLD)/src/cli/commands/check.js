import fs from 'node:fs';
import path from 'node:path';
import { createRuntime } from '../../lang/runtime.js';
import { AethrynSyntaxError } from '../../lang/diagnostics.js';
import { collectScripts, findProjectRoot, formatPath, paint, success, failure, heading } from '../utils.js';

/**
 * `aethryn check` — статическая проверка скриптов.
 */

export async function run({ args, flags, cwd }) {
  const projectRoot = findProjectRoot(cwd) ?? cwd;
  const files = [];

  if (args.length) {
    for (const argument of args) {
      const resolved = path.resolve(cwd, argument);
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        files.push(...collectScripts(resolved));
      } else if (fs.existsSync(resolved)) {
        files.push(resolved);
      } else {
        failure(`файл не найден: ${argument}`);
        process.exitCode = 1;
        return;
      }
    }
  } else {
    files.push(...collectScripts(path.join(projectRoot, 'src')));
    files.push(...collectScripts(path.join(projectRoot, 'test')));
    files.push(...collectScripts(path.join(projectRoot, 'examples')));
  }

  if (!files.length) {
    heading('Проверка скриптов');
    success('скрипты не найдены — нечего проверять');
    return;
  }

  const runtime = createRuntime({ projectRoot });
  let errors = 0;
  let warnings = 0;

  heading(`Проверка ${files.length} файл(ов)`);

  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    try {
      runtime.interpreter.load(source, file);
      process.stdout.write(`  ${paint('green', '✔')} ${formatPath(file, projectRoot)}\n`);
    } catch (error) {
      errors++;
      if (error instanceof AethrynSyntaxError) {
        process.stdout.write(`  ${paint('red', '✖')} ${formatPath(file, projectRoot)}\n`);
        process.stdout.write(`      ${paint('gray', error.format())}\n`);
      } else {
        process.stdout.write(`  ${paint('red', '✖')} ${formatPath(file, projectRoot)}: ${error.message}\n`);
      }
    }
  }

  // мягкие предупреждения
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    const lines = source.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (/\bprint\s*\(/.test(line) && !flags.no_warnings) {
        warnings++;
        process.stdout.write(`  ${paint('yellow', '⚠')} ${formatPath(file, projectRoot)}:${index + 1} — print() в игре выводит текст в лог движка\n`);
      }
    });
  }

  process.stdout.write('\n');
  if (errors) {
    failure(`ошибок: ${errors}${warnings ? `, предупреждений: ${warnings}` : ''}`);
    process.exitCode = 1;
  } else {
    success(`ошибок нет${warnings ? `, предупреждений: ${warnings}` : ''}`);
  }
}
