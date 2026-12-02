import fs from 'node:fs';
import path from 'node:path';
import { createRuntime } from '../../lang/runtime.js';
import { LuaError } from '../../lang/interpreter.js';
import { AethrynSyntaxError } from '../../lang/diagnostics.js';
import { findProjectRoot, formatPath, paint, success, failure, heading } from '../utils.js';

/**
 * `aethryn test` — запуск тестов проекта (каталог test/).
 */

export async function run({ cwd }) {
  const projectRoot = findProjectRoot(cwd) ?? cwd;
  const testDir = path.join(projectRoot, 'test');
  const testsDir = path.join(projectRoot, 'tests');

  const directory = fs.existsSync(testDir) ? testDir : (fs.existsSync(testsDir) ? testsDir : null);
  if (!directory) {
    failure('каталог тестов не найден (ожидается test/ или tests/)');
    process.exitCode = 1;
    return;
  }

  const files = fs.readdirSync(directory)
    .filter((name) => /\.(aeth|lua)$/i.test(name))
    .map((name) => path.join(directory, name));

  if (!files.length) {
    failure('в каталоге тестов нет файлов .aeth');
    process.exitCode = 1;
    return;
  }

  heading(`Тесты: ${files.length}`);
  let passed = 0;
  let failed = 0;

  for (const file of files) {
    const runtime = createRuntime({
      projectRoot,
      output: (text) => process.stdout.write(`      ${paint('gray', text)}\n`),
    });
    const source = fs.readFileSync(file, 'utf8');
    try {
      const chunk = runtime.interpreter.load(source, file);
      await runtime.interpreter.runChunk(chunk, []);
      passed++;
      process.stdout.write(`  ${paint('green', '✔')} ${formatPath(file, projectRoot)}\n`);
    } catch (error) {
      failed++;
      process.stdout.write(`  ${paint('red', '✖')} ${formatPath(file, projectRoot)}\n`);
      if (error instanceof AethrynSyntaxError) {
        process.stdout.write(`      ${paint('gray', error.format())}\n`);
      } else if (error instanceof LuaError) {
        process.stdout.write(`      ${paint('red', typeof error.value === 'string' ? error.value : 'таблица ошибки')}\n`);
      } else {
        process.stdout.write(`      ${paint('red', error.message)}\n`);
      }
    }
  }

  process.stdout.write('\n');
  if (failed) {
    failure(`провалено: ${failed}, успешно: ${passed}`);
    process.exitCode = 1;
  } else {
    success(`все тесты прошли: ${passed}`);
  }
}
