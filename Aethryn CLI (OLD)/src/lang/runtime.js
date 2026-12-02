import fs from 'node:fs';
import path from 'node:path';
import { Interpreter } from './interpreter.js';
import { createStandardLibrary } from './stdlib.js';
import { LuaTable, isTable, rawGet } from './values.js';
import { AethrynSyntaxError } from './diagnostics.js';

/**
 * Среда выполнения Aethryn Script: интерпретатор + стандартная библиотека +
 * загрузчик модулей проекта.
 */

export const SCRIPT_EXTENSIONS = ['.aeth', '.lua'];

export function createRuntime(options = {}) {
  const {
    projectRoot = process.cwd(),
    output = (text) => process.stdout.write(`${text}\n`),
    globals = new LuaTable(),
    builtins = {},
  } = options;

  const interpreter = new Interpreter({ globals, output });
  const { modules } = createStandardLibrary(interpreter);
  for (const [name, value] of Object.entries(builtins)) modules[name] = value;

  const moduleCache = new Map();

  const resolveModulePath = (name) => {
    const candidates = [];
    const relative = name.replace(/\./g, path.sep);
    const currentChunk = interpreter.currentChunk;
    if (currentChunk && !path.isAbsolute(name)) {
      const base = path.dirname(currentChunk);
      for (const extension of SCRIPT_EXTENSIONS) {
        candidates.push(path.resolve(base, `${relative}${extension}`));
        candidates.push(path.resolve(base, relative, `index${extension}`));
      }
    }
    for (const extension of SCRIPT_EXTENSIONS) {
      candidates.push(path.resolve(projectRoot, 'src', `${relative}${extension}`));
      candidates.push(path.resolve(projectRoot, 'src', relative, `index${extension}`));
      candidates.push(path.resolve(projectRoot, `${relative}${extension}`));
    }
    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    }
    return null;
  };

  interpreter.requireImpl = function* requireImpl(name) {
    if (moduleCache.has(name)) return [moduleCache.get(name)];
    if (modules[name]) {
      moduleCache.set(name, modules[name]);
      return [modules[name]];
    }
    const filePath = resolveModulePath(name);
    if (!filePath) {
      throw new Error(`модуль «${name}» не найден`);
    }
    const source = fs.readFileSync(filePath, 'utf8');
    let chunk;
    try {
      chunk = interpreter.load(source, filePath);
    } catch (error) {
      if (error instanceof AethrynSyntaxError) {
        throw new Error(`синтаксическая ошибка в модуле «${name}»:\n${error.format()}`);
      }
      throw error;
    }
    const values = yield* interpreter.execChunk(chunk, [name]);
    let module = values.length ? values[0] : null;
    if (module === null || module === undefined) {
      module = new LuaTable();
    }
    if (!isTable(module)) {
      throw new Error(`модуль «${name}» должен возвращать таблицу`);
    }
    moduleCache.set(name, module);
    moduleCache.set(filePath, module);
    return [module];
  };

  return {
    interpreter,
    modules,
    moduleCache,
    projectRoot,
    /** Загрузить и выполнить файл скрипта. */
    async runFile(filePath, args = []) {
      const source = fs.readFileSync(filePath, 'utf8');
      const chunk = interpreter.load(source, filePath);
      return interpreter.runChunk(chunk, args);
    },
  };
}

export { LuaTable, rawGet };
