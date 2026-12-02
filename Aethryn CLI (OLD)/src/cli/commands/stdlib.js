import { createRuntime } from '../../lang/runtime.js';
import { rawGet } from '../../lang/values.js';
import { Engine } from '../../engine/engine.js';
import { createEngineApi } from '../../engine/api.js';
import { heading, info, paint } from '../utils.js';

/**
 * `aethryn stdlib` — справочник стандартной библиотеки.
 */

const DESCRIPTIONS = {
  base: 'print, type, tostring, tonumber, pairs, ipairs, next, select, error, pcall, xpcall, assert, rawequal, rawget, rawset, rawlen, setmetatable, getmetatable, require',
  string: 'len, sub, upper, lower, rep, reverse, byte, char, format, find, match, gmatch, gsub, split, trim, startswith, endswith',
  table: 'insert, remove, concat, sort, unpack, pack, count',
  math: 'floor, ceil, abs, max, min, sqrt, sin, cos, tan, asin, acos, atan, atan2, exp, log, pow, fmod, random, randomseed, pi, huge',
  os: 'time, clock, date, getenv, exit',
  io: 'write',
  coroutine: 'create, resume, yield, status, wrap, running, isyieldable',
  aeth: 'API движка: log, time, window, input, audio, timer, scene, entity, sprite, mesh, camera, draw, physics, vec2, vec3, color, files, random, json, save, events, system',
};

/** Печатает содержимое модуля и его под-таблиц (один уровень вложенности). */
function printModule(module, indent, depth = 0) {
  const names = new Set();
  for (const key of module.hash.keys()) names.add(String(key));
  for (let i = 0; i < module.array.length; i++) names.add(String(i + 1));
  for (const name of [...names].sort()) {
    const value = rawGet(module, name);
    if (value && typeof value === 'object' && value.hash && depth < 1) {
      info(`${indent}${paint('cyan', name)} ${paint('gray', '(таблица)')}`);
      printModule(value, `${indent}  `, depth + 1);
    } else {
      const kind = typeof value === 'function' ? 'функция' : 'значение';
      info(`${indent}${paint('cyan', name)} ${paint('gray', `(${kind})`)}`);
    }
  }
}

export async function run({ args, cwd }) {
  const runtime = createRuntime({ projectRoot: cwd });
  const modules = runtime.modules;

  if (args[0]) {
    const name = String(args[0]);
    let module = modules[name];
    if (!module && name === 'aeth') {
      // API движка доступен как модуль `aeth` только внутри игры.
      const engine = new Engine({ projectRoot: cwd, headless: true });
      module = createEngineApi(engine);
    }
    if (!module) {
      heading(`Модуль «${name}» не найден`);
      info(`доступные модули: ${Object.keys(modules).filter((key) => !key.startsWith('__')).join(', ')}, aeth`);
      return;
    }
    heading(`Модуль «${name}»`);
    printModule(module, '');
    return;
  }

  heading('Стандартная библиотека Aethryn Script');
  for (const [name, description] of Object.entries(DESCRIPTIONS)) {
    process.stdout.write(`  ${paint('cyan', name.padEnd(11))} ${paint('gray', description)}\n`);
  }
  process.stdout.write(`\n${paint('gray', 'Подробности:')} aethryn docs язык, aethryn docs api\n`);
}
