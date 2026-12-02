import { LuaTable, isTable, rawGet, rawSet, rawLength, rawCount, tableNext, typeName, truthy, toNumber, numberToString } from './values.js';
import { LuaError, LuaFunction } from './interpreter.js';
import { patternFind, patternMatch, patternGmatch, patternGsub } from './pattern.js';

/**
 * Стандартная библиотека Aethryn Script.
 * Встроенные функции — генераторы, возвращающие массив значений (как в Lua: несколько результатов).
 */

export function createStandardLibrary(interpreter, options = {}) {
  const { globals = interpreter.globals, modules = interpreter.modules } = options;

  const def = (table, name, fn) => rawSet(table, name, fn);

  // --- базовые функции -------------------------------------------------------

  def(globals, 'print', function* print(...args) {
    const parts = [];
    for (const arg of args) {
      parts.push(yield* interpreter.toString(arg));
    }
    interpreter.output(parts.join('\t'));
    return [];
  });

  def(globals, 'type', function* type(...args) {
    return [typeName(args[0] ?? null)];
  });

  def(globals, 'tostring', function* tostring(...args) {
    return [yield* interpreter.toString(args[0] ?? null)];
  });

  def(globals, 'tonumber', function* tonumber(...args) {
    const value = args[0];
    const base = args.length > 1 ? args[1] : null;
    if (base !== null && base !== undefined) {
      const text = String(value ?? '').trim();
      const parsed = parseInt(text, Number(base));
      return [Number.isNaN(parsed) ? null : parsed];
    }
    if (typeof value === 'number') return [value];
    if (typeof value !== 'string') return [null];
    const trimmed = value.trim();
    if (/^0[xX][0-9a-fA-F]+$/.test(trimmed)) return [parseInt(trimmed.slice(2), 16)];
    const parsed = Number(trimmed);
    return [Number.isNaN(parsed) ? null : parsed];
  });

  def(globals, 'next', function* next(...args) {
    const table = args[0];
    if (!isTable(table)) throw new LuaError('«next» ожидает таблицу');
    const [key, value] = tableNext(table, args.length > 1 ? args[1] : null);
    return [key, value];
  });

  def(globals, 'pairs', function* pairs(...args) {
    const table = args[0];
    if (!isTable(table)) throw new LuaError('«pairs» ожидает таблицу');
    const metatable = table.metatable;
    const handler = metatable ? rawGet(metatable, '__pairs') : null;
    if (handler !== null && typeof handler === 'function') {
      const values = yield* interpreter.callValue(handler, [table]);
      return values;
    }
    return [next, table, null];
  });

  def(globals, 'ipairs', function* ipairs(...args) {
    const table = args[0];
    if (!isTable(table)) throw new LuaError('«ipairs» ожидает таблицу');
    const iterator = function* iterator(state, control) {
      const index = Number(control) + 1;
      const value = rawGet(state, index);
      if (value === null) return [null];
      return [index, value];
    };
    return [iterator, table, 0];
  });

  def(globals, 'select', function* select(...args) {
    const selector = args[0];
    if (selector === '#') return [args.length - 1];
    const index = Number(selector);
    if (!Number.isFinite(index) || index < 1) throw new LuaError('«select»: неверный индекс');
    return args.slice(Math.floor(index));
  });

  def(globals, 'error', function* error(...args) {
    const value = args.length ? args[0] : null;
    throw new LuaError(value);
  });

  def(globals, 'assert', function* assert(...args) {
    const value = args[0];
    if (!truthy(value)) {
      const message = args.length > 1 ? args[1] : 'утверждение не выполнено!';
      throw new LuaError(message);
    }
    return [value];
  });

  def(globals, 'pcall', function* pcall(...args) {
    const fn = args[0];
    if (fn === null || fn === undefined) throw new LuaError('«pcall» ожидает функцию');
    try {
      const values = yield* interpreter.callValue(fn, args.slice(1));
      return [true, ...values];
    } catch (error) {
      if (error instanceof LuaError) return [false, error.value];
      if (error && error.name === 'BreakSignal') throw error;
      return [false, error instanceof Error ? error.message : String(error)];
    }
  });

  def(globals, 'xpcall', function* xpcall(...args) {
    const fn = args[0];
    const handler = args[1];
    try {
      const values = yield* interpreter.callValue(fn, args.slice(2));
      return [true, ...values];
    } catch (error) {
      const value = error instanceof LuaError ? error.value : (error instanceof Error ? error.message : String(error));
      const handled = yield* interpreter.callValue(handler, [value]);
      return [false, handled.length ? handled[0] : null];
    }
  });

  def(globals, 'rawequal', function* rawequal(...args) {
    return [args[0] === args[1]];
  });

  def(globals, 'rawget', function* rawget(...args) {
    if (!isTable(args[0])) throw new LuaError('«rawget» ожидает таблицу');
    return [rawGet(args[0], args[1])];
  });

  def(globals, 'rawset', function* rawset(...args) {
    if (!isTable(args[0])) throw new LuaError('«rawset» ожидает таблицу');
    rawSet(args[0], args[1], args[2] ?? null);
    return [args[0]];
  });

  def(globals, 'rawlen', function* rawlen(...args) {
    const value = args[0];
    if (typeof value === 'string') return [[...value].length];
    if (isTable(value)) return [rawLength(value)];
    throw new LuaError('«rawlen» ожидает строку или таблицу');
  });

  def(globals, 'setmetatable', function* setmetatable(...args) {
    const table = args[0];
    const metatable = args[1] ?? null;
    if (!isTable(table)) throw new LuaError('«setmetatable» ожидает таблицу');
    if (table.metatable) throw new LuaError('у таблицы уже есть метатаблица');
    table.metatable = isTable(metatable) ? metatable : null;
    return [table];
  });

  def(globals, 'getmetatable', function* getmetatable(...args) {
    const value = args[0];
    if (!isTable(value)) return [null];
    if (!value.metatable) return [null];
    const protectedMeta = rawGet(value.metatable, '__metatable');
    return [protectedMeta !== null ? protectedMeta : value.metatable];
  });

  def(globals, 'collectgarbage', function* collectgarbage(...args) {
    return [0];
  });

  def(globals, 'require', function* require(...args) {
    const name = args[0];
    if (typeof name !== 'string') throw new LuaError('«require» ожидает имя модуля');
    if (interpreter.requireImpl) {
      return yield* interpreter.requireImpl(name);
    }
    if (modules[name]) return [modules[name]];
    throw new LuaError(`модуль «${name}» не найден`);
  });

  rawSet(globals, '_G', globals);
  rawSet(globals, '_VERSION', 'Aethryn Script 0.1');

  // --- библиотека string ----------------------------------------------------

  const string = new LuaTable();
  modules.string = string;
  rawSet(globals, 'string', string);

  def(string, 'len', function* len(...args) {
    return [[...String(args[0] ?? '')].length];
  });

  def(string, 'sub', function* sub(...args) {
    const text = [...String(args[0] ?? '')];
    let start = args.length > 1 ? Math.floor(Number(args[1])) : 1;
    let end = args.length > 2 && args[2] !== null ? Math.floor(Number(args[2])) : -1;
    if (start < 0) start = Math.max(text.length + start + 1, 1);
    else if (start === 0) start = 1;
    if (end < 0) end = text.length + end + 1;
    else if (end > text.length) end = text.length;
    if (start > end) return [''];
    return [text.slice(start - 1, end).join('')];
  });

  def(string, 'upper', function* upper(...args) {
    return [String(args[0] ?? '').toUpperCase()];
  });

  def(string, 'lower', function* lower(...args) {
    return [String(args[0] ?? '').toLowerCase()];
  });

  def(string, 'rep', function* rep(...args) {
    const text = String(args[0] ?? '');
    const count = Math.max(0, Math.floor(Number(args[1] ?? 0)));
    const separator = args.length > 2 ? String(args[2]) : '';
    return [new Array(count).fill(text).join(separator)];
  });

  def(string, 'reverse', function* reverse(...args) {
    return [[...String(args[0] ?? '')].reverse().join('')];
  });

  def(string, 'byte', function* byte(...args) {
    const bytes = [...Buffer.from(String(args[0] ?? ''), 'utf8')];
    const start = args.length > 1 ? Math.max(1, Math.floor(Number(args[1]))) : 1;
    const end = args.length > 2 ? Math.min(bytes.length, Math.floor(Number(args[2]))) : start;
    const result = [];
    for (let i = start; i <= end; i++) result.push(bytes[i - 1]);
    return result;
  });

  def(string, 'char', function* char(...args) {
    const bytes = args.map((value) => Number(value) & 0xff);
    return [Buffer.from(bytes).toString('binary')];
  });

  def(string, 'format', function* format(...args) {
    const template = String(args[0] ?? '');
    const values = args.slice(1);
    let index = 0;
    let output = '';
    let last = 0;
    const specifierPattern = /%([-+ #0]*)(\d+)?(?:\.(\d+))?([%diouxXeEfgGqsc])/g;
    let match;
    while ((match = specifierPattern.exec(template)) !== null) {
      // текст между спецификаторами копируем как есть
      output += template.slice(last, match.index);
      last = match.index + match[0].length;
      const [, flags, width, precision, specifier] = match;
      const value = values[index++];
      let text;
      switch (specifier) {
        case 'd': case 'i': {
          const number = Math.trunc(Number(value ?? 0));
          text = String(number);
          if (flags.includes('+') && number >= 0) text = `+${text}`;
          break;
        }
        case 'u': text = String(Math.abs(Math.trunc(Number(value ?? 0)))); break;
        case 'o': text = (Math.trunc(Number(value ?? 0)) >>> 0).toString(8); break;
        case 'x': text = Math.trunc(Number(value ?? 0)).toString(16); break;
        case 'X': text = Math.trunc(Number(value ?? 0)).toString(16).toUpperCase(); break;
        case 'e': case 'E': case 'f': case 'g': case 'G': {
          const number = Number(value ?? 0);
          const digits = precision !== undefined ? Number(precision) : 6;
          if (specifier === 'f') text = number.toFixed(digits);
          else if (specifier === 'e' || specifier === 'E') text = number.toExponential(digits);
          else text = String(Number(number.toPrecision(digits)));
          if (specifier === 'E') text = text.toUpperCase();
          break;
        }
        case 'q': {
          const textValue = String(value ?? '');
          text = `"${textValue.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
          break;
        }
        case 'c': text = String.fromCharCode(Number(value ?? 0)); break;
        case 's': {
          text = yield* interpreter.toString(value ?? null);
          if (precision !== undefined) text = text.slice(0, Number(precision));
          break;
        }
        case '%': text = '%'; break;
        default: text = match[0];
      }
      if (width !== undefined) {
        const size = Number(width);
        if (flags.includes('-')) text = text.padEnd(size, ' ');
        else if (flags.includes('0') && /^[+-]?\d/.test(text)) text = `${text[0]}${text.slice(1).padStart(size - 1, '0')}`;
        else text = text.padStart(size, ' ');
      }
      output += text;
    }
    // хвост шаблона после последнего спецификатора
    output += template.slice(last);
    return [output];
  });

  def(string, 'find', function* find(...args) {
    const text = String(args[0] ?? '');
    const pattern = String(args[1] ?? '');
    const init = args.length > 2 ? Math.max(1, Math.floor(Number(args[2]))) : 1;
    const plain = truthy(args[3]);
    if (plain) {
      const index = text.indexOf(pattern, init - 1);
      if (index === -1) return [null];
      return [index + 1, index + pattern.length];
    }
    const result = patternFind(text, pattern, init);
    return result;
  });

  def(string, 'match', function* match(...args) {
    const text = String(args[0] ?? '');
    const pattern = String(args[1] ?? '');
    const init = args.length > 2 ? Math.max(1, Math.floor(Number(args[2]))) : 1;
    const result = patternMatch(text, pattern, init);
    return result;
  });

  def(string, 'gmatch', function* gmatch(...args) {
    const text = String(args[0] ?? '');
    const pattern = String(args[1] ?? '');
    return [patternGmatch(text, pattern)];
  });

  def(string, 'gsub', function* gsub(...args) {
    const text = String(args[0] ?? '');
    const pattern = String(args[1] ?? '');
    const replacement = args[2];
    const maxCount = args.length > 3 && args[3] !== null ? Math.floor(Number(args[3])) : Infinity;
    if (typeof replacement === 'function' || replacement instanceof LuaFunction) {
      const replacer = function* replacer(whole, captures) {
        const values = yield* interpreter.callValue(replacement, [whole, ...captures]);
        return [values.length ? values[0] : null];
      };
      const result = yield* patternGsub(text, pattern, null, maxCount, replacer);
      return result;
    }
    if (isTable(replacement)) {
      const replacer = function* replacer(whole) {
        const value = rawGet(replacement, whole);
        return [value];
      };
      const result = yield* patternGsub(text, pattern, null, maxCount, replacer);
      return result;
    }
    const result = yield* patternGsub(text, pattern, String(replacement ?? ''), maxCount, null);
    return result;
  });

  // дополнительные (не из Lua, но удобны) функции
  def(string, 'split', function* split(...args) {
    const text = String(args[0] ?? '');
    const separator = args.length > 1 ? String(args[1]) : ' ';
    const parts = separator ? text.split(separator) : [...text];
    const result = new LuaTable();
    parts.forEach((part, index) => { result.array[index] = part; });
    return [result];
  });

  def(string, 'trim', function* trim(...args) {
    return [String(args[0] ?? '').trim()];
  });

  def(string, 'startswith', function* startswith(...args) {
    return [String(args[0] ?? '').startsWith(String(args[1] ?? ''))];
  });

  def(string, 'endswith', function* endswith(...args) {
    return [String(args[0] ?? '').endsWith(String(args[1] ?? ''))];
  });

  // методы вида `("текст"):upper()`
  for (const name of ['len', 'sub', 'upper', 'lower', 'rep', 'reverse', 'byte', 'char',
    'format', 'find', 'match', 'gmatch', 'gsub', 'split', 'trim', 'startswith', 'endswith']) {
    rawSet(interpreter.stringMethods, name, rawGet(string, name));
  }

  // --- библиотека table -----------------------------------------------------

  const table = new LuaTable();
  modules.table = table;
  rawSet(globals, 'table', table);

  def(table, 'insert', function* insert(...args) {
    const target = args[0];
    if (!isTable(target)) throw new LuaError('«table.insert» ожидает таблицу');
    if (args.length >= 3) {
      const position = Math.floor(Number(args[1]));
      const value = args[2];
      const size = rawLength(target);
      for (let i = size; i >= position; i--) {
        rawSet(target, i + 1, rawGet(target, i));
      }
      rawSet(target, position, value);
    } else {
      const size = rawLength(target);
      rawSet(target, size + 1, args[1] ?? null);
    }
    return [];
  });

  def(table, 'remove', function* remove(...args) {
    const target = args[0];
    if (!isTable(target)) throw new LuaError('«table.remove» ожидает таблицу');
    const size = rawLength(target);
    const position = args.length > 1 ? Math.floor(Number(args[1])) : size;
    if (size === 0) return [null];
    const value = rawGet(target, position);
    for (let i = position; i < size; i++) {
      rawSet(target, i, rawGet(target, i + 1));
    }
    rawSet(target, size, null);
    return [value];
  });

  def(table, 'concat', function* concat(...args) {
    const target = args[0];
    if (!isTable(target)) throw new LuaError('«table.concat» ожидает таблицу');
    const separator = args.length > 1 ? String(args[1]) : '';
    const start = args.length > 2 ? Math.floor(Number(args[2])) : 1;
    const end = args.length > 3 ? Math.floor(Number(args[3])) : rawLength(target);
    const parts = [];
    for (let i = start; i <= end; i++) {
      const value = rawGet(target, i);
      if (typeof value === 'string') parts.push(value);
      else if (typeof value === 'number') parts.push(numberToString(value));
      else throw new LuaError('«table.concat»: элементы должны быть строками или числами');
    }
    return [parts.join(separator)];
  });

  def(table, 'sort', function* sort(...args) {
    const target = args[0];
    if (!isTable(target)) throw new LuaError('«table.sort» ожидает таблицу');
    const comparator = args[1];
    const values = [];
    const size = rawLength(target);
    for (let i = 1; i <= size; i++) values.push(rawGet(target, i));

    const compare = function* compare(a, b) {
      if (comparator) {
        const result = yield* interpreter.callValue(comparator, [a, b]);
        const value = result[0];
        // компаратор может возвращать булево значение (true, если a < b)
        if (typeof value === 'boolean') return value ? -1 : 1;
        const number = Number(value ?? 0);
        return number < 0 ? -1 : number > 0 ? 1 : 0;
      }
      if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : 0;
      const textA = yield* interpreter.toString(a);
      const textB = yield* interpreter.toString(b);
      return textA < textB ? -1 : textA > textB ? 1 : 0;
    };

    // сортировка слиянием (стабильная)
    const sortRange = function* sortRange(items) {
      if (items.length <= 1) return items;
      const middle = Math.floor(items.length / 2);
      const left = yield* sortRange(items.slice(0, middle));
      const right = yield* sortRange(items.slice(middle));
      const merged = [];
      let i = 0;
      let j = 0;
      while (i < left.length && j < right.length) {
        const order = yield* compare(left[i], right[j]);
        if (order <= 0) merged.push(left[i++]);
        else merged.push(right[j++]);
      }
      while (i < left.length) merged.push(left[i++]);
      while (j < right.length) merged.push(right[j++]);
      return merged;
    };

    const sorted = yield* sortRange(values);
    sorted.forEach((value, index) => rawSet(target, index + 1, value));
    return [];
  });

  def(table, 'unpack', function* unpack(...args) {
    const target = args[0];
    if (!isTable(target)) throw new LuaError('«table.unpack» ожидает таблицу');
    const start = args.length > 1 ? Math.floor(Number(args[1])) : 1;
    const end = args.length > 2 && args[2] !== null ? Math.floor(Number(args[2])) : rawLength(target);
    const values = [];
    for (let i = start; i <= end; i++) values.push(rawGet(target, i));
    return values;
  });

  def(table, 'pack', function* pack(...args) {
    const result = new LuaTable();
    args.forEach((value, index) => { result.array[index] = value; });
    result.hash.set('n', args.length);
    return [result];
  });

  def(table, 'count', function* count(...args) {
    if (!isTable(args[0])) throw new LuaError('«table.count» ожидает таблицу');
    return [rawCount(args[0])];
  });

  def(globals, 'unpack', rawGet(table, 'unpack'));

  // --- библиотека math ------------------------------------------------------

  const math = new LuaTable();
  modules.math = math;
  rawSet(globals, 'math', math);
  rawSet(math, 'pi', Math.PI);
  rawSet(math, 'huge', Infinity);

  const mathFn = (name, fn) => def(math, name, function* (...args) {
    return [fn(...args.map((value) => Number(value ?? 0)))];
  });

  mathFn('floor', Math.floor);
  mathFn('ceil', Math.ceil);
  mathFn('abs', Math.abs);
  mathFn('sqrt', Math.sqrt);
  mathFn('sin', Math.sin);
  mathFn('cos', Math.cos);
  mathFn('tan', Math.tan);
  mathFn('asin', Math.asin);
  mathFn('acos', Math.acos);
  mathFn('atan', Math.atan);
  mathFn('exp', Math.exp);
  mathFn('rad', (value) => (value * Math.PI) / 180);
  mathFn('deg', (value) => (value * 180) / Math.PI);
  mathFn('fmod', (a, b) => a % b);
  mathFn('pow', (a, b) => a ** b);
  mathFn('atan2', (a, b) => Math.atan2(a, b));
  mathFn('modf', (value) => Number.isInteger(value) ? value : value - Math.trunc(value));

  def(math, 'max', function* max(...args) {
    return [args.reduce((acc, value) => (Number(value) > Number(acc) ? value : acc), args[0])];
  });
  def(math, 'min', function* min(...args) {
    return [args.reduce((acc, value) => (Number(value) < Number(acc) ? value : acc), args[0])];
  });
  def(math, 'log', function* log(...args) {
    const value = Number(args[0] ?? 0);
    return [args.length > 1 ? Math.log(value) / Math.log(Number(args[1])) : Math.log(value)];
  });
  def(math, 'floor_div', function* floorDiv(...args) {
    return [Math.floor(Number(args[0]) / Number(args[1]))];
  });

  let randomState = Math.random;
  def(math, 'random', function* random(...args) {
    if (!args.length) return [randomState()];
    if (args.length === 1) {
      const upper = Math.floor(Number(args[0]));
      return [Math.floor(randomState() * upper) + 1];
    }
    const lower = Math.floor(Number(args[0]));
    const upper = Math.floor(Number(args[1]));
    return [Math.floor(randomState() * (upper - lower + 1)) + lower];
  });
  def(math, 'randomseed', function* randomseed(...args) {
    randomState = () => Math.random();
    return [];
  });

  // --- библиотека os --------------------------------------------------------

  const os = new LuaTable();
  modules.os = os;
  rawSet(globals, 'os', os);

  def(os, 'time', function* time(...args) {
    return [Math.floor(Date.now() / 1000)];
  });
  def(os, 'clock', function* clock(...args) {
    return [performance.now() / 1000];
  });
  def(os, 'date', function* date(...args) {
    const format = args.length ? String(args[0]) : '%c';
    const date = args.length > 1 ? new Date(Number(args[1]) * 1000) : new Date();
    const pad = (value) => String(value).padStart(2, '0');
    const replacements = {
      '%Y': String(date.getFullYear()),
      '%m': pad(date.getMonth() + 1),
      '%d': pad(date.getDate()),
      '%H': pad(date.getHours()),
      '%M': pad(date.getMinutes()),
      '%S': pad(date.getSeconds()),
      '%y': pad(date.getFullYear() % 100),
      '%p': date.getHours() < 12 ? 'AM' : 'PM',
      '%A': ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'][date.getDay()],
      '%B': ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'][date.getMonth()],
    };
    const text = format.replace(/%[A-Za-z%]/g, (match) => {
      if (match === '%%') return '%';
      return replacements[match] ?? match;
    });
    return [text];
  });
  def(os, 'getenv', function* getenv(...args) {
    const value = process.env[String(args[0] ?? '')];
    return [value === undefined ? null : value];
  });
  def(os, 'exit', function* exit(...args) {
    const code = args.length ? Number(args[0]) : 0;
    throw new ProcessExit(code);
  });

  // --- библиотека io --------------------------------------------------------

  const io = new LuaTable();
  modules.io = io;
  rawSet(globals, 'io', io);

  def(io, 'write', function* write(...args) {
    const parts = [];
    for (const arg of args) parts.push(yield* interpreter.toString(arg));
    interpreter.output(parts.join(''));
    return [];
  });

  // --- библиотека coroutine -------------------------------------------------

  const coroutine = new LuaTable();
  modules.coroutine = coroutine;
  rawSet(globals, 'coroutine', coroutine);

  def(coroutine, 'create', function* create(...args) {
    const fn = args[0];
    if (typeof fn !== 'function' && !(fn instanceof LuaFunction)) {
      throw new LuaError('«coroutine.create» ожидает функцию');
    }
    const thread = interpreter.createCoroutine(fn);
    const handle = new LuaTable();
    rawSet(handle, '__thread', thread);
    return [handle];
  });

  def(coroutine, 'resume', function* resume(...args) {
    const handle = args[0];
    if (!isTable(handle)) throw new LuaError('«coroutine.resume» ожидает корутину');
    const thread = rawGet(handle, '__thread');
    if (!thread) throw new LuaError('«coroutine.resume» ожидает корутину');
    const result = interpreter.resumeCoroutine(thread, args.slice(1));
    return result;
  });

  def(coroutine, 'yield', function* yieldFn(...args) {
    if (!interpreter.activeCoroutine) {
      throw new LuaError('попытка вызвать yield вне корутины');
    }
    const sent = yield args;
    return Array.isArray(sent) ? sent : [sent];
  });

  def(coroutine, 'status', function* status(...args) {
    const handle = args[0];
    if (!isTable(handle)) return ['dead'];
    const thread = rawGet(handle, '__thread');
    if (!thread) return ['dead'];
    return [thread.status];
  });

  def(coroutine, 'running', function* running(...args) {
    if (!interpreter.activeCoroutine) return [null];
    const handle = new LuaTable();
    rawSet(handle, '__thread', interpreter.activeCoroutine);
    return [handle];
  });

  def(coroutine, 'isyieldable', function* isyieldable(...args) {
    return [Boolean(interpreter.activeCoroutine)];
  });

  def(coroutine, 'wrap', function* wrap(...args) {
    const fn = args[0];
    const thread = interpreter.createCoroutine(fn);
    const wrapper = function* wrapper(...callArgs) {
      const result = interpreter.resumeCoroutine(thread, callArgs);
      if (!result[0]) throw new LuaError(result[1]);
      return result.slice(1);
    };
    return [wrapper];
  });

  return { globals, modules };
}

/** Исключение, используемое `os.exit`. */
export class ProcessExit extends Error {
  constructor(code = 0) {
    super(`выход из процесса (${code})`);
    this.name = 'ProcessExit';
    this.code = code;
  }
}

export { toNumber, truthy };
