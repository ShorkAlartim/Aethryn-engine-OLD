import process from 'node:process';
import { parseArgs, paint } from './utils.js';
import { AETHRYN_VERSION } from '../engine/engine.js';

/**
 * Точка входа CLI AETHRYN.
 */

export const COMMANDS = {
  init: {
    description: 'создать новый проект движка',
    usage: 'aethryn init [имя] [--template шаблон]',
    module: () => import('./commands/init.js'),
  },
  new: {
    description: 'создать файл по шаблону (script, scene, sprite, test)',
    usage: 'aethryn new <script|scene|sprite|test> <имя>',
    module: () => import('./commands/new.js'),
  },
  run: {
    description: 'запустить скрипт или игру проекта',
    usage: 'aethryn run [файл] [--headless] [--frames N] [--width N] [--height N]',
    module: () => import('./commands/run.js'),
  },
  play: {
    description: 'запустить игру проекта (то же, что run, но с окном игры)',
    usage: 'aethryn play [--project путь]',
    module: () => import('./commands/run.js'),
  },
  check: {
    description: 'проверить синтаксис скриптов',
    usage: 'aethryn check [файлы...]',
    module: () => import('./commands/check.js'),
  },
  repl: {
    description: 'интерактивный интерпретатор Aethryn Script',
    usage: 'aethryn repl',
    module: () => import('./commands/repl.js'),
  },
  build: {
    description: 'собрать проект в каталог dist/',
    usage: 'aethryn build [--out dist]',
    module: () => import('./commands/build.js'),
  },
  test: {
    description: 'запустить тесты проекта (каталог test/)',
    usage: 'aethryn test',
    module: () => import('./commands/test.js'),
  },
  studio: {
    description: 'открыть терминальную студию AETHRYN',
    usage: 'aethryn studio [--project путь]',
    module: () => import('./commands/studio.js'),
  },
  doctor: {
    description: 'диагностика окружения',
    usage: 'aethryn doctor',
    module: () => import('./commands/doctor.js'),
  },
  docs: {
    description: 'документация на русском языке',
    usage: 'aethryn docs [тема]',
    module: () => import('./commands/docs.js'),
  },
  stdlib: {
    description: 'список стандартной библиотеки',
    usage: 'aethryn stdlib [модуль]',
    module: () => import('./commands/stdlib.js'),
  },
  version: {
    description: 'показать версию движка',
    usage: 'aethryn version',
    module: () => import('./commands/version.js'),
  },
  help: {
    description: 'справка по командам',
    usage: 'aethryn help [команда]',
    module: () => import('./commands/help.js'),
  },
};

function printHelp(topic) {
  if (topic && COMMANDS[topic]) {
    const command = COMMANDS[topic];
    process.stdout.write(`\n${paint('bold', `AETHRYN ${topic}`)}\n`);
    process.stdout.write(`  ${command.description}\n`);
    process.stdout.write(`  ${paint('gray', command.usage)}\n\n`);
    return;
  }
  process.stdout.write(`\n${paint('bold', 'AETHRYN')} ${paint('gray', `v${AETHRYN_VERSION}`)} — игровой движок с языком Aethryn Script\n`);
  process.stdout.write(`${paint('gray', 'Использование: aethryn <команда> [опции]\n')}\n`);
  const names = Object.keys(COMMANDS);
  const width = Math.max(...names.map((name) => name.length));
  for (const name of names) {
    const command = COMMANDS[name];
    process.stdout.write(`  ${paint('cyan', name.padEnd(width))}  ${command.description}\n`);
  }
  process.stdout.write(`\n${paint('gray', 'Общие опции:')}\n`);
  process.stdout.write('  --help      показать эту справку\n');
  process.stdout.write('  --version   показать версию\n');
  process.stdout.write(`\n${paint('gray', 'Документация: aethryn docs, aethryn docs язык, aethryn docs api\n')}\n`);
}

export async function main(argv) {
  const { positional, flags } = parseArgs(argv);

  if (flags.version || flags.v) {
    process.stdout.write(`${AETHRYN_VERSION}\n`);
    return;
  }

  const name = positional[0];
  if (!name || flags.help || name === 'help') {
    printHelp(positional[1]);
    return;
  }

  const command = COMMANDS[name];
  if (!command) {
    process.stderr.write(`${paint('red', '✖')} неизвестная команда «${name}»\n`);
    process.stdout.write(`${paint('gray', 'Доступные команды:')} ${Object.keys(COMMANDS).join(', ')}\n`);
    process.exitCode = 1;
    return;
  }

  const module = await command.module();
  const context = {
    args: positional.slice(1),
    flags,
    cwd: process.cwd(),
    version: AETHRYN_VERSION,
  };

  await module.run(context);
}

export { printHelp };
