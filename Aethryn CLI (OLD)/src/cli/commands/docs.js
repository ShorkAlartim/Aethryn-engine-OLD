import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR, paint, heading, info, failure } from '../utils.js';

/**
 * `aethryn docs` — встроенная документация на русском языке.
 */

const TOPICS = {
  'быстрый старт': ['01-быстрый-старт.md', 'README.md'],
  'структура проекта': ['02-структура-проекта.md'],
  'язык': ['03-язык-aethryn-script.md'],
  'язык aethryn script': ['03-язык-aethryn-script.md'],
  'api': ['04-api-движка.md'],
  'api движка': ['04-api-движка.md'],
  'cli': ['05-cli.md'],
  'команды': ['05-cli.md'],
  'студия': ['06-студия-tui.md'],
  'рендеринг': ['07-рендеринг.md'],
  '3d': ['07-рендеринг.md'],
  'физика': ['08-физика.md'],
  'примеры': ['09-примеры.md'],
  'вопросы': ['10-вопросы-и-планы.md'],
  'планы': ['10-вопросы-и-планы.md'],
  'разработка': ['11-разработка-движка.md'],
  'lua': ['12-совместимость-с-lua.md'],
  'совместимость': ['12-совместимость-с-lua.md'],
  'шпаргалка': ['шпаргалка.md'],
  'cheatsheet': ['шпаргалка.md'],
};

function findDocs() {
  const docsDir = path.join(ROOT_DIR, 'docs');
  if (!fs.existsSync(docsDir)) return [];
  return fs.readdirSync(docsDir).filter((name) => name.endsWith('.md')).sort();
}

export async function run({ args, cwd }) {
  const docsDir = path.join(ROOT_DIR, 'docs');
  const topic = args.join(' ').trim().toLowerCase();

  if (!fs.existsSync(docsDir)) {
    failure('документация не найдена (каталог docs/ отсутствует)');
    process.exitCode = 1;
    return;
  }

  if (!topic) {
    heading('Документация AETHRYN');
    for (const file of findDocs()) {
      info(file);
    }
    process.stdout.write(`\n${paint('gray', 'Открыть тему:')} aethryn docs язык\n`);
    process.stdout.write(`${paint('gray', 'Короткий справочник:')} aethryn docs шпаргалка\n`);
    return;
  }

  const candidates = TOPICS[topic] ?? [];
  for (const candidate of candidates) {
    const full = path.join(docsDir, candidate);
    if (fs.existsSync(full)) {
      process.stdout.write(fs.readFileSync(full, 'utf8'));
      return;
    }
  }

  // поиск по содержимому
  const files = findDocs();
  const matches = [];
  for (const file of files) {
    const content = fs.readFileSync(path.join(docsDir, file), 'utf8').toLowerCase();
    if (content.includes(topic)) matches.push(file);
  }

  if (matches.length === 1) {
    process.stdout.write(fs.readFileSync(path.join(docsDir, matches[0]), 'utf8'));
    return;
  }

  if (matches.length > 1) {
    heading(`Найдено несколько тем: ${topic}`);
    for (const match of matches) info(match);
    return;
  }

  failure(`тема «${topic}» не найдена`);
  info(`доступные темы: ${Object.keys(TOPICS).join(', ')}`);
  process.exitCode = 1;
}
