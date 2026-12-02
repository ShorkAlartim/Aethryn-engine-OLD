import { parse } from './parser.js';
import {
  LuaTable, isTable, rawGet, rawSet, rawLength, tableNext,
  typeName, truthy, toNumber, numberToString,
} from './values.js';
import { AethrynRuntimeError } from './diagnostics.js';

/** Ошибка уровня Lua: значение ошибки может быть любым типом. */
export class LuaError extends Error {
  constructor(value, traceback = []) {
    super(typeof value === 'string' ? value : 'ошибка (таблица)');
    this.name = 'LuaError';
    this.value = value;
    this.traceback = traceback;
  }
}

/** Пользовательская функция (замыкание). */
export class LuaFunction {
  constructor({ params, isVararg, body, env, name, chunkName }) {
    this.params = params;
    this.isVararg = isVararg;
    this.body = body;
    this.env = env;
    this.name = name ?? '<anonymous>';
    this.chunkName = chunkName ?? '<chunk>';
  }
}

class BreakSignal {
  constructor() { this.name = 'BreakSignal'; }
}

class GotoSignal {
  constructor(label) {
    this.name = 'GotoSignal';
    this.label = label;
  }
}

class ReturnSignal {
  constructor(values) {
    this.name = 'ReturnSignal';
    this.values = values;
  }
}

const VARARG = Symbol('vararg');

const ARITH_METAMETHODS = {
  '+': '__add', '-': '__sub', '*': '__mul', '/': '__div', '//': '__idiv',
  '%': '__mod', '^': '__pow', '..': '__concat',
};

const COMPARE_METAMETHODS = {
  '<': '__lt', '<=': '__le', '>': '__lt', '>=': '__le',
};

/** Область видимости (цепочка блоков). */
export class Scope {
  constructor(parent, globalTable = null) {
    this.parent = parent;
    this.globalTable = globalTable;
    this.vars = globalTable ? null : new Map();
  }

  lookup(name) {
    let scope = this;
    while (scope) {
      if (scope.globalTable) {
        const value = rawGet(scope.globalTable, name);
        if (value !== null) return { scope, value };
      } else if (scope.vars.has(name)) {
        return { scope, value: scope.vars.get(name) };
      }
      scope = scope.parent;
    }
    return null;
  }

  get(name) {
    const found = this.lookup(name);
    return found ? found.value : null;
  }

  setExisting(name, value) {
    const found = this.lookup(name);
    if (!found) return false;
    if (found.scope.globalTable) rawSet(found.scope.globalTable, name, value);
    else found.scope.vars.set(name, value);
    return true;
  }

  declare(name, value) {
    if (this.globalTable) rawSet(this.globalTable, name, value);
    else this.vars.set(name, value);
  }

  findVararg() {
    let scope = this;
    while (scope) {
      if (!scope.globalTable && scope.vars.has(VARARG)) return scope.vars.get(VARARG);
      scope = scope.parent;
    }
    return [];
  }
}

export class Interpreter {
  /**
   * @param {object} options
   * @param {LuaTable} [options.globals]
   * @param {(text:string)=>void} [options.output]
   * @param {(name:string)=>any} [options.require]
   * @param {Record<string, any>} [options.modules] таблица встроенных модулей
   */
  constructor(options = {}) {
    this.globals = options.globals instanceof LuaTable ? options.globals : new LuaTable();
    this.globalScope = new Scope(null, this.globals);
    this.output = options.output ?? ((text) => process.stdout.write(`${text}\n`));
    this.modules = options.modules ?? {};
    this.requireImpl = options.require ?? null;
    this.callDepth = 0;
    this.maxCallDepth = 190;
    this.callStack = [];
    this.activeCoroutine = null;
    this.stringMethods = new LuaTable();
    this.chunkCounter = 0;
    /** Значения последнего выполненного выражения-инструкции (для REPL). */
    this.lastExpressionValues = null;
  }

  // --- загрузка и выполнение ------------------------------------------------

  load(source, chunkName = 'main') {
    return { ast: parse(source, chunkName), chunkName };
  }

  /** Выполняет модуль/скрипт; возвращает массив значений. */
  *execChunk(chunk, args = [], options = {}) {
    // Постоянная область видимости (REPL): переменные сохраняются между строками.
    const env = options.scope ?? new Scope(this.globalScope);
    env.declare(VARARG, args);
    const previousChunk = this.currentChunk;
    this.currentChunk = chunk.chunkName;
    const previousLast = this.lastExpressionValues;
    this.lastExpressionValues = null;
    this.callDepth++;
    if (this.callDepth > this.maxCallDepth) {
      this.callDepth--;
      this.currentChunk = previousChunk;
      throw new LuaError('переполнение стека вызовов');
    }
    this.callStack.push(chunk.chunkName);
    try {
      let result = [];
      let hasReturn = false;
      try {
        yield* this.execBlock(chunk.ast.body, env);
      } catch (error) {
        if (error instanceof ReturnSignal) {
          result = error.values;
          hasReturn = true;
        } else if (error instanceof BreakSignal) throw new LuaError('«break» вне цикла');
        else throw error;
      }
      if (options.returnLastExpression && !hasReturn && this.lastExpressionValues) {
        return this.lastExpressionValues;
      }
      return result;
    } finally {
      this.callDepth--;
      this.callStack.pop();
      this.currentChunk = previousChunk;
      this.lastExpressionValues = previousLast;
    }
  }

  /** Асинхронная обёртка: удобно для вызова из хоста. */
  async runChunk(chunk, args = [], options = {}) {
    const gen = this.execChunk(chunk, args, options);
    let result = gen.next();
    while (!result.done) {
      result = gen.next();
    }
    return result.value;
  }

  /** Асинхронный вызов функции из хоста. */
  async call(fnValue, args = []) {
    const gen = this.callValue(fnValue, args);
    let result = gen.next();
    while (!result.done) {
      throw new LuaError('попытка использовать yield вне корутины');
    }
    return result.value;
  }

  // --- вызовы ---------------------------------------------------------------

  *callValue(fn, args = []) {
    if (typeof fn === 'function') {
      const result = yield* fn(...args);
      if (Array.isArray(result)) return result;
      return [result === undefined ? null : result];
    }
    if (fn instanceof LuaFunction) {
      return yield* this.callLuaFunction(fn, args);
    }
    if (isTable(fn)) {
      const handler = fn.metatable ? rawGet(fn.metatable, '__call') : null;
      if (handler !== null) {
        const values = yield* this.callValue(handler, [fn, ...args]);
        return values;
      }
    }
    throw new LuaError(`попытка вызвать значение типа «${typeName(fn)}»`);
  }

  *callLuaFunction(fn, args) {
    const callEnv = new Scope(fn.env);
    if (fn.isVararg) {
      const extra = args.slice(fn.params.length);
      callEnv.declare(VARARG, extra);
    }
    for (let i = 0; i < fn.params.length; i++) {
      callEnv.declare(fn.params[i], i < args.length ? args[i] : null);
    }
    this.callDepth++;
    if (this.callDepth > this.maxCallDepth) {
      this.callDepth--;
      throw new LuaError('переполнение стека вызовов');
    }
    this.callStack.push(fn.name);
    try {
      yield* this.execBlock(fn.body, callEnv);
      return [];
    } catch (error) {
      if (error instanceof ReturnSignal) return error.values;
      if (error instanceof BreakSignal) throw new LuaError('«break» вне цикла');
      throw error;
    } finally {
      this.callDepth--;
      this.callStack.pop();
    }
  }

  // --- исполнение блоков и инструкций ---------------------------------------

  *execBlock(statements, env) {
    let index = 0;
    while (index < statements.length) {
      const statement = statements[index];
      try {
        yield* this.execStatement(statement, env);
      } catch (error) {
        if (error instanceof GotoSignal) {
          const target = statements.findIndex(
            (s) => s.type === 'LabelStatement' && s.label === error.label,
          );
          if (target !== -1) {
            index = target;
            continue;
          }
        }
        throw error;
      }
      index++;
    }
  }

  *execStatement(statement, env) {
    switch (statement.type) {
      case 'LocalStatement': {
        const values = yield* this.evalMulti(statement.values, env);
        statement.names.forEach((name, i) => {
          env.declare(name, i < values.length ? values[i] : null);
        });
        return;
      }
      case 'AssignmentStatement': {
        const values = yield* this.evalMulti(statement.values, env);
        for (let i = 0; i < statement.targets.length; i++) {
          const value = i < values.length ? values[i] : null;
          yield* this.assign(statement.targets[i], value, env);
        }
        return;
      }
      case 'ExpressionStatement': {
        this.lastExpressionValues = yield* this.evalMulti(
          [statement.expression], env,
        );
        return;
      }
      case 'IfStatement': {
        for (const clause of statement.clauses) {
          const condition = yield* this.evalExpr(clause.condition, env);
          if (truthy(condition)) {
            yield* this.execBlock(clause.body, new Scope(env));
            return;
          }
        }
        if (statement.elseBody) {
          yield* this.execBlock(statement.elseBody, new Scope(env));
        }
        return;
      }
      case 'WhileStatement': {
        while (truthy(yield* this.evalExpr(statement.condition, env))) {
          const scope = new Scope(env);
          try {
            yield* this.execBlock(statement.body, scope);
          } catch (error) {
            if (error instanceof BreakSignal) break;
            throw error;
          }
        }
        return;
      }
      case 'RepeatStatement': {
        while (true) {
          const scope = new Scope(env);
          try {
            yield* this.execBlock(statement.body, scope);
          } catch (error) {
            if (error instanceof BreakSignal) break;
            throw error;
          }
          const condition = yield* this.evalExpr(statement.condition, scope);
          if (truthy(condition)) break;
        }
        return;
      }
      case 'NumericForStatement': {
        const start = toNumber(yield* this.evalExpr(statement.start, env));
        const stop = toNumber(yield* this.evalExpr(statement.stop, env));
        const step = statement.step
          ? toNumber(yield* this.evalExpr(statement.step, env))
          : 1;
        if (start === null || stop === null || step === null) {
          throw new LuaError('«for» ожидает числовые границы');
        }
        if (step === 0) throw new LuaError('шаг «for» не может быть нулём');
        for (let value = start; step > 0 ? value <= stop : value >= stop; value += step) {
          const scope = new Scope(env);
          scope.declare(statement.name, value);
          try {
            yield* this.execBlock(statement.body, scope);
          } catch (error) {
            if (error instanceof BreakSignal) break;
            throw error;
          }
        }
        return;
      }
      case 'GenericForStatement': {
        const control = yield* this.evalMulti(statement.expressions, env);
        const iterator = control[0] ?? null;
        const state = control[1] ?? null;
        let controlValue = control[2] ?? null;
        while (true) {
          const values = yield* this.callValue(iterator, [state, controlValue]);
          if (!values.length || values[0] === null) break;
          controlValue = values[0];
          const scope = new Scope(env);
          statement.names.forEach((name, i) => {
            scope.declare(name, i < values.length ? values[i] : null);
          });
          try {
            yield* this.execBlock(statement.body, scope);
          } catch (error) {
            if (error instanceof BreakSignal) break;
            throw error;
          }
        }
        return;
      }
      case 'DoStatement': {
        yield* this.execBlock(statement.body, new Scope(env));
        return;
      }
      case 'FunctionStatement': {
        const closure = this.makeClosure(statement.function, env);
        yield* this.assign(statement.target, closure, env);
        return;
      }
      case 'LocalFunctionStatement': {
        const closure = this.makeClosure(statement.function, env);
        env.declare(statement.name, closure);
        return;
      }
      case 'ReturnStatement': {
        const values = yield* this.evalMulti(statement.expressions, env);
        throw new ReturnSignal(values);
      }
      case 'BreakStatement': {
        throw new BreakSignal();
      }
      case 'LabelStatement': {
        return;
      }
      case 'GotoStatement': {
        throw new GotoSignal(statement.label);
      }
      default:
        throw new LuaError(`неизвестная инструкция «${statement.type}»`);
    }
  }

  makeClosure(node, env) {
    return new LuaFunction({
      params: node.params,
      isVararg: node.isVararg,
      body: node.body,
      env,
      name: node.name,
    });
  }

  *assign(target, value, env) {
    if (target.type === 'Identifier') {
      if (!env.setExisting(target.name, value)) {
        rawSet(this.globals, target.name, value);
      }
      return;
    }
    if (target.type === 'IndexExpression') {
      const object = yield* this.evalExpr(target.object, env);
      const key = yield* this.evalExpr(target.index, env);
      yield* this.setIndex(object, key, value);
      return;
    }
    throw new LuaError('некорректная цель присваивания');
  }

  // --- выражения ------------------------------------------------------------

  *evalExpr(node, env) {
    switch (node.type) {
      case 'NilLiteral': return null;
      case 'TrueLiteral': return true;
      case 'FalseLiteral': return false;
      case 'NumberLiteral': return node.value;
      case 'StringLiteral': return node.value;
      case 'VarargExpression': {
        const varargs = env.findVararg();
        return varargs.length ? varargs[0] : null;
      }
      case 'Identifier': {
        return env.get(node.name);
      }
      case 'ParenthesizedExpression': {
        return yield* this.evalSingle(node.expression, env);
      }
      case 'IndexExpression': {
        const object = yield* this.evalExpr(node.object, env);
        const key = yield* this.evalExpr(node.index, env);
        return yield* this.index(object, key);
      }
      case 'CallExpression': {
        const values = yield* this.evalCall(node, env);
        return values.length ? values[0] : null;
      }
      case 'FunctionExpression': {
        return this.makeClosure(node, env);
      }
      case 'TableExpression': {
        const table = new LuaTable();
        let arrayIndex = 1;
        for (const field of node.fields) {
          if (field.key === null) {
            if (field.value.type === 'VarargExpression') {
              // varargs в последнем поле разворачиваются в несколько элементов
              const varargs = env.findVararg();
              for (const value of varargs) {
                table.array[arrayIndex - 1] = value;
                arrayIndex++;
              }
              continue;
            }
            const value = yield* this.evalExpr(field.value, env);
            table.array[arrayIndex - 1] = value;
            arrayIndex++;
          } else {
            const key = yield* this.evalExpr(field.key, env);
            const value = yield* this.evalExpr(field.value, env);
            rawSet(table, key, value);
          }
        }
        return table;
      }
      case 'UnaryExpression': {
        const operand = yield* this.evalExpr(node.operand, env);
        return yield* this.unary(node.operator, operand);
      }
      case 'LogicalExpression': {
        const left = yield* this.evalExpr(node.left, env);
        if (node.operator === 'and') {
          return truthy(left) ? yield* this.evalExpr(node.right, env) : left;
        }
        return truthy(left) ? left : yield* this.evalExpr(node.right, env);
      }
      case 'BinaryExpression': {
        const left = yield* this.evalExpr(node.left, env);
        const right = yield* this.evalExpr(node.right, env);
        return yield* this.binary(node.operator, left, right);
      }
      default:
        throw new LuaError(`неизвестное выражение «${node.type}»`);
    }
  }

  /** Вычисление выражения с приведением к одному значению. */
  *evalSingle(node, env) {
    if (node.type === 'CallExpression') {
      const values = yield* this.evalCall(node, env);
      return values.length ? values[0] : null;
    }
    if (node.type === 'VarargExpression') {
      const varargs = env.findVararg();
      return varargs.length ? varargs[0] : null;
    }
    return yield* this.evalExpr(node, env);
  }

  /** Вычисление списка выражений: последнее выражение раскрывается в несколько значений. */
  *evalMulti(nodes, env) {
    const values = [];
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const isLast = i === nodes.length - 1;
      if (node.type === 'CallExpression') {
        const callValues = yield* this.evalCall(node, env);
        if (isLast) values.push(...callValues);
        else if (callValues.length) values.push(callValues[0]);
      } else if (node.type === 'VarargExpression') {
        const varargs = env.findVararg();
        if (isLast) values.push(...varargs);
        else if (varargs.length) values.push(varargs[0]);
      } else {
        values.push(yield* this.evalExpr(node, env));
      }
    }
    return values;
  }

  *evalCall(node, env) {
    let fn;
    const args = [];
    if (node.method) {
      const object = yield* this.evalExpr(node.callee, env);
      fn = yield* this.index(object, node.method);
      if (fn === null) {
        throw new LuaError(`попытка вызвать несуществующий метод «${node.method}»`);
      }
      args.push(object);
    } else {
      fn = yield* this.evalExpr(node.callee, env);
    }
    const argValues = yield* this.evalMulti(node.args, env);
    args.push(...argValues);
    return yield* this.callValue(fn, args);
  }

  // --- операции, метаметоды -------------------------------------------------

  *index(object, key) {
    if (isTable(object)) {
      const raw = rawGet(object, key);
      if (raw !== null) return raw;
      const metatable = object.metatable;
      if (metatable) {
        const handler = rawGet(metatable, '__index');
        if (handler !== null) {
          if (isTable(handler)) return yield* this.index(handler, key);
          if (typeof handler === 'function') {
            const values = yield* this.callValue(handler, [object, key]);
            return values.length ? values[0] : null;
          }
        }
      }
      return null;
    }
    if (typeof object === 'string') {
      const method = rawGet(this.stringMethods, key);
      if (method !== null) return method;
    }
    if (object !== null && typeof object === 'object') {
      // «host-объект» — объект движка (сущность, ресурс и т.п.)
      const value = object[key];
      return value === undefined ? null : value;
    }
    throw new LuaError(`попытка обратиться к полю значения типа «${typeName(object)}»`);
  }

  *setIndex(object, key, value) {
    if (isTable(object)) {
      const exists = rawGet(object, key) !== null;
      if (exists) {
        rawSet(object, key, value);
        return;
      }
      const metatable = object.metatable;
      const handler = metatable ? rawGet(metatable, '__newindex') : null;
      if (handler !== null) {
        if (isTable(handler)) {
          yield* this.setIndex(handler, key, value);
          return;
        }
        if (typeof handler === 'function') {
          yield* this.callValue(handler, [object, key, value]);
          return;
        }
      }
      rawSet(object, key, value);
      return;
    }
    if (object !== null && typeof object === 'object') {
      object[key] = value;
      return;
    }
    throw new LuaError(`попытка присвоить полю значения типа «${typeName(object)}»`);
  }

  *setHostField(object, key, value) {
    object[key] = value;
  }

  *unary(operator, operand) {
    if (operator === 'not') return !truthy(operand);
    if (operator === '-') {
      if (typeof operand === 'number') return -operand;
      return yield* this.arithmetic('-', 0, operand);
    }
    if (operator === '#') {
      if (typeof operand === 'string') return [...operand].length;
      if (Array.isArray(operand)) return operand.length;
      if (isTable(operand)) {
        const metatable = operand.metatable;
        const handler = metatable ? rawGet(metatable, '__len') : null;
        if (handler !== null) {
          const values = yield* this.callValue(handler, [operand]);
          return values.length ? values[0] : null;
        }
        return rawLength(operand);
      }
      throw new LuaError(`«#» не применим к типу «${typeName(operand)}»`);
    }
    if (operator === '~') {
      if (typeof operand === 'number') return ~Math.trunc(operand);
      throw new LuaError(`«~» не применим к типу «${typeName(operand)}»`);
    }
    throw new LuaError(`неизвестный унарный оператор «${operator}»`);
  }

  *binary(operator, left, right) {
    switch (operator) {
      case '==': return yield* this.equals(left, right);
      case '~=': return !(yield* this.equals(left, right));
      case '<': return yield* this.compare('<', left, right);
      case '<=': return yield* this.compare('<=', left, right);
      case '>': return yield* this.compare('>', left, right);
      case '>=': return yield* this.compare('>=', left, right);
      case '+': case '-': case '*': case '/': case '//': case '%': case '^':
        return yield* this.arithmetic(operator, left, right);
      case '..': {
        if (typeof left === 'string' && typeof right === 'string') return left + right;
        if (typeof left === 'number' && typeof right === 'string') return numberToString(left) + right;
        if (typeof left === 'string' && typeof right === 'number') return left + numberToString(right);
        return yield* this.metamethod(ARITH_METAMETHODS['..'], left, right, null);
      }
      case '&': case '|': case '~': case '<<': case '>>': {
        if (typeof left === 'number' && typeof right === 'number') {
          const a = Math.trunc(left);
          const b = Math.trunc(right);
          switch (operator) {
            case '&': return a & b;
            case '|': return a | b;
            case '~': return a ^ b;
            case '<<': return a << b;
            case '>>': return a >> b;
            default: break;
          }
        }
        throw new LuaError(`«${operator}» не применим к типу «${typeName(left)}»`);
      }
      default:
        throw new LuaError(`неизвестный оператор «${operator}»`);
    }
  }

  *arithmetic(operator, left, right) {
    if (typeof left === 'number' && typeof right === 'number') {
      switch (operator) {
        case '+': return left + right;
        case '-': return left - right;
        case '*': return left * right;
        case '/': return left / right;
        case '//': return Math.floor(left / right);
        case '%': return left - Math.floor(left / right) * right;
        case '^': return left ** right;
        default: break;
      }
    }
    return yield* this.metamethod(ARITH_METAMETHODS[operator], left, right, null);
  }

  *equals(left, right) {
    if (left === right) return true;
    if (left === null || right === null) return false;
    if (typeof left !== typeof right) return false;
    if (typeof left !== 'object') return false;
    const handler = this.findMetamethod(left, right, '__eq');
    if (handler) {
      const values = yield* this.callValue(handler, [left, right]);
      return truthy(values.length ? values[0] : null);
    }
    return false;
  }

  *compare(operator, left, right) {
    let result;
    if (typeof left === 'number' && typeof right === 'number') {
      switch (operator) {
        case '<': result = left < right; break;
        case '<=': result = left <= right; break;
        case '>': result = left > right; break;
        case '>=': result = left >= right; break;
        default: break;
      }
      return result;
    }
    if (typeof left === 'string' && typeof right === 'string') {
      const comparison = left < right ? -1 : left > right ? 1 : 0;
      switch (operator) {
        case '<': return comparison < 0;
        case '<=': return comparison <= 0;
        case '>': return comparison > 0;
        case '>=': return comparison >= 0;
        default: break;
      }
    }
    const metamethod = operator === '<' || operator === '>' ? '__lt' : '__le';
    const handler = this.findMetamethod(left, right, metamethod);
    if (handler) {
      const values = yield* this.callValue(handler, [left, right]);
      return truthy(values.length ? values[0] : null);
    }
    throw new LuaError(`невозможно сравнить «${typeName(left)}» и «${typeName(right)}»`);
  }

  findMetamethod(left, right, name) {
    const tables = [left, right].filter(isTable);
    for (const table of tables) {
      const metatable = table.metatable;
      if (!metatable) continue;
      const handler = rawGet(metatable, name);
      if (handler !== null) return handler;
    }
    return null;
  }

  *metamethod(name, left, right, fallback) {
    const handler = this.findMetamethod(left, right, name);
    if (!handler) {
      throw new LuaError(
        `неподдерживаемая операция над типами «${typeName(left)}» и «${typeName(right)}»`,
      );
    }
    const values = yield* this.callValue(handler, [left, right]);
    return values.length ? values[0] : fallback;
  }

  /** Преобразование значения в строку с учётом __tostring. */
  *toString(value) {
    if (typeof value === 'string') return value;
    if (value === null) return 'nil';
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'number') return numberToString(value);
    if (typeof value === 'function') return `function: 0x${addressOf(value)}`;
    if (value instanceof LuaFunction) return `function: 0x${addressOf(value)}`;
    if (isTable(value)) {
      const metatable = value.metatable;
      const handler = metatable ? rawGet(metatable, '__tostring') : null;
      if (handler !== null) {
        const values = yield* this.callValue(handler, [value]);
        const text = values.length ? values[0] : null;
        return typeof text === 'string' ? text : String(text);
      }
      return `table: 0x${addressOf(value)}`;
    }
    return String(value);
  }

  // --- корутины -------------------------------------------------------------

  createCoroutine(fn) {
    const self = this;
    const thread = {
      status: 'suspended',
      fn,
      args: [],
      gen: null,
    };
    thread.gen = (function* coroutineDriver() {
      const values = yield* self.callValue(fn, thread.args);
      return values;
    })();
    return thread;
  }

  resumeCoroutine(thread, args = []) {
    if (thread.status === 'dead') {
      return [false, 'невозможно возобновить завершённую корутину'];
    }
    if (thread.status === 'running') {
      return [false, 'невозможно возобновить уже запущенную корутину'];
    }
    thread.args = args;
    thread.status = 'running';
    const previous = this.activeCoroutine;
    this.activeCoroutine = thread;
    try {
      const result = thread.gen.next(args);
      if (result.done) {
        thread.status = 'dead';
        return [true, ...(result.value ?? [])];
      }
      thread.status = 'suspended';
      const yielded = Array.isArray(result.value) ? result.value : [result.value];
      return [true, ...yielded];
    } catch (error) {
      thread.status = 'dead';
      if (error instanceof LuaError) return [false, error.value];
      throw error;
    } finally {
      this.activeCoroutine = previous;
    }
  }
}

// --- вспомогательное --------------------------------------------------------

const addresses = new WeakMap();
let addressCounter = 0x1000;

export function addressOf(value) {
  if (typeof value !== 'object' && typeof value !== 'function') return '0';
  if (!addresses.has(value)) {
    addresses.set(value, (addressCounter += 0x40).toString(16));
  }
  return addresses.get(value);
}

export { tableNext, toNumber, numberToString, rawGet, rawSet, rawLength };
