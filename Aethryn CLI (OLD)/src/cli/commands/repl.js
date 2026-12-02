import readline from 'node:readline';
import process from 'node:process';
import { createRuntime } from '../../lang/runtime.js';
import { rawGet } from '../../lang/values.js';
import { Scope } from '../../lang/interpreter.js';
import { LuaError } from '../../lang/interpreter.js';
import { AethrynSyntaxError } from '../../lang/diagnostics.js';
import { paint, findProjectRoot } from '../utils.js';

/**
 * `aethryn repl` — интерактивный интерпретатор.
 */

const OPENERS = ['function', 'if', 'for', 'while', 'do', 'repeat'];
const CLOSERS = ['end', 'until'];

function isComplete(source) {
  const words = source.match(/[A-Za-z_]+/g) ?? [];
  let depth = 0;
  for (const word of words) {
    if (OPENERS.includes(word)) {
      if (word === 'do' && words.includes('while')) continue;
      depth++;
    }
    if (CLOSERS.includes(word)) depth--;
  }
  return depth <= 0;
}

export async function run({ cwd }) {
  const projectRoot = findProjectRoot(cwd) ?? cwd;
  const runtime = createRuntime({
    projectRoot,
    output: (text) => process.stdout.write(`${text}\n`),
  });
  const { interpreter } = runtime;
  // Постоянная область видимости: `local` переменные живут между строками.
  const replScope = new Scope(interpreter.globalScope);

  process.stdout.write(`\n${paint('bold', 'AETHRYN REPL')} ${paint('gray', '— интерактивный Aethryn Script')}\n`);
  process.stdout.write(`${paint('gray', 'Команды: .help — справка, .globals — глобальные переменные, .exit — выход\n')}\n`);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'aethryn> ' });
  rl.prompt();

  let buffer = '';
  /** Счётчик незавершённых обработчиков — чтобы не завершиться раньше времени. */
  let pending = 0;
  let inputClosed = false;
  let finished = false;
  /** Очередь обработки: гарантирует последовательный вывод. */
  let chain = Promise.resolve();

  const finish = () => {
    if (finished) return;
    finished = true;
    process.stdout.write(`\n${paint('gray', 'До свидания!')}\n`);
    process.exit(0);
  };

  const prompt = () => {
    if (!inputClosed && !finished) rl.prompt();
  };

  rl.on('line', (line) => {
    pending++;
    // Строки обрабатываются строго последовательно — вывод не перемешивается.
    chain = chain
      .then(() => handleLine(line))
      .catch((error) => {
        process.stdout.write(`${paint('red', 'ошибка:')} ${error?.message ?? String(error)}\n`);
      })
      .finally(() => {
        pending--;
        if (inputClosed && pending === 0) finish();
      });
  });

  rl.on('close', () => {
    inputClosed = true;
    if (pending === 0) finish();
  });

  async function handleLine(line) {
    const text = line.trim();

    if (!buffer && text.startsWith('.')) {
      handleCommand(text);
      prompt();
      return;
    }

    buffer = buffer ? `${buffer}\n${line}` : line;

    if (!isComplete(buffer)) {
      rl.setPrompt('  ...> ');
      prompt();
      return;
    }

    const source = buffer;
    buffer = '';
    rl.setPrompt('aethryn> ');

    try {
      const chunk = interpreter.load(source, 'repl');
      const values = await interpreter.runChunk(chunk, [], {
        returnLastExpression: true,
        scope: replScope,
      });
      for (const value of values) {
        if (value !== null && value !== undefined) {
          const text2 = await interpreter.call(rawGet(interpreter.globals, 'tostring'), [value]);
          process.stdout.write(`${paint('cyan', text2[0] ?? String(value))}\n`);
        }
      }
    } catch (error) {
      if (error instanceof AethrynSyntaxError) {
        process.stdout.write(`${paint('red', 'синтаксическая ошибка:')} ${error.format()}\n`);
      } else if (error instanceof LuaError) {
        process.stdout.write(`${paint('red', 'ошибка:')} ${typeof error.value === 'string' ? error.value : 'таблица ошибки'}\n`);
      } else {
        process.stdout.write(`${paint('red', 'ошибка:')} ${error.message}\n`);
      }
    }
    prompt();
  }

  function handleCommand(text) {
    const [command, ...rest] = text.slice(1).split(/\s+/);
    switch (command) {
      case 'help':
        process.stdout.write([
          `${paint('cyan', '.help')} — эта справка`,
          `${paint('cyan', '.globals')} — список глобальных переменных`,
          `${paint('cyan', '.exit')} — выйти`,
          '',
          'Поддерживается весь Aethryn Script: функции, таблицы, closures, корутины,',
          'метатаблицы, require("game.module").',
        ].join('\n') + '\n');
        break;
      case 'globals': {
        const names = [];
        for (const key of interpreter.globals.hash.keys()) names.push(String(key));
        process.stdout.write(`${names.sort().join(', ')}\n`);
        break;
      }
      case 'exit':
      case 'quit':
        rl.close();
        break;
      default:
        process.stdout.write(`${paint('red', 'неизвестная команда')} .${command}\n`);
    }
    void rest;
  }
}
