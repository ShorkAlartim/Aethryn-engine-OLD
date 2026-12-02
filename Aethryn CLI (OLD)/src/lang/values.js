/**
 * Типы значений Aethryn Script.
 *
 * nil      -> null
 * boolean  -> JS boolean
 * number   -> JS number
 * string   -> JS string
 * table    -> LuaTable
 * function -> JS function (встроенная) или LuaFunction (из интерпретатора)
 */

export class LuaTable {
  constructor(array = [], hash = null) {
    /** @type {Array<any>} массивная часть (индексы 1..n) */
    this.array = array;
    /** @type {Map<any, any>} хеш-часть */
    this.hash = hash || new Map();
    /** @type {LuaTable|null} */
    this.metatable = null;
  }
}

export function isTable(value) {
  return value instanceof LuaTable;
}

export function isIntegerKey(key) {
  return typeof key === 'number' && Number.isInteger(key) && key >= 1 && key <= 9007199254740991;
}

export function rawGet(table, key) {
  if (isIntegerKey(key) && key <= table.array.length) {
    const value = table.array[key - 1];
    return value === undefined ? null : value;
  }
  const value = table.hash.get(key);
  return value === undefined ? null : value;
}

export function rawSet(table, key, value) {
  if (value === null || value === undefined) {
    if (isIntegerKey(key) && key <= table.array.length) {
      table.array[key - 1] = null;
    } else {
      table.hash.delete(key);
    }
    return;
  }
  if (isIntegerKey(key) && key <= table.array.length) {
    table.array[key - 1] = value;
    return;
  }
  if (isIntegerKey(key) && key === table.array.length + 1) {
    table.array.push(value);
    return;
  }
  table.hash.set(key, value);
}

export function rawLength(table) {
  let n = table.array.length;
  while (n > 0 && (table.array[n - 1] === null || table.array[n - 1] === undefined)) n--;
  return n;
}

export function rawCount(table) {
  let count = 0;
  for (let i = 0; i < table.array.length; i++) {
    if (table.array[i] !== null && table.array[i] !== undefined) count++;
  }
  for (const value of table.hash.values()) {
    if (value !== null && value !== undefined) count++;
  }
  return count;
}

/**
 * Итерация `next`: возвращает [ключ, значение] либо [null, null].
 */
export function tableNext(table, key) {
  const arrayLen = rawLength(table);
  if (key === null || key === undefined) {
    if (arrayLen >= 1) return [1, table.array[0]];
    for (const [k, v] of table.hash) return [k, v];
    return [null, null];
  }
  if (isIntegerKey(key) && key <= arrayLen) {
    for (let i = key; i < arrayLen; i++) {
      const value = table.array[i];
      if (value !== null && value !== undefined) return [i + 1, value];
    }
    for (const [k, v] of table.hash) return [k, v];
    return [null, null];
  }
  let found = false;
  for (const [k, v] of table.hash) {
    if (found) return [k, v];
    if (k === key) found = true;
  }
  return [null, null];
}

export function typeName(value) {
  if (value === null || value === undefined) return 'nil';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'string') return 'string';
  if (typeof value === 'function') return 'function';
  if (value instanceof LuaTable) return 'table';
  return 'userdata';
}

export function truthy(value) {
  return !(value === null || value === undefined || value === false);
}

export function toNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    const parsed = Number(trimmed);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

/** Строковое представление числа в стиле Lua. */
export function numberToString(value) {
  if (Number.isInteger(value)) return String(value);
  if (!Number.isFinite(value)) return value > 0 ? 'inf' : value < 0 ? '-inf' : 'nan';
  return String(value);
}
