import test from 'node:test';
import assert from 'node:assert/strict';
import { createRuntime } from '../src/lang/runtime.js';
import { rawGet } from '../src/lang/values.js';
import { Scope } from '../src/lang/interpreter.js';

async function runAsync(source) {
  const runtime = createRuntime({ projectRoot: process.cwd(), output: () => {} });
  const chunk = runtime.interpreter.load(source, 'test');
  return runtime.interpreter.runChunk(chunk, []);
}

test('интерпретатор: переменные и арифметика', async () => {
  const values = await runAsync('local a = 2 local b = 3 return a + b, a * b, a / b, a % b, a ^ b');
  assert.equal(values[0], 5);
  assert.equal(values[1], 6);
  assert.equal(values[2], 2 / 3);
  assert.equal(values[3], 2);
  assert.equal(values[4], 8);
});

test('интерпретатор: функции, замыкания и рекурсия', async () => {
  const values = await runAsync(`
    local function counter()
      local n = 0
      return function() n = n + 1 return n end
    end
    local c = counter()
    c() c()
    local function fib(n) if n < 2 then return n end return fib(n - 1) + fib(n - 2) end
    return c(), fib(10)
  `);
  assert.equal(values[0], 3);
  assert.equal(values[1], 55);
});

test('интерпретатор: таблицы и итерация', async () => {
  const values = await runAsync(`
    local t = { 10, 20, 30, name = "test" }
    local total = 0
    for _, value in ipairs(t) do total = total + value end
    return total, t.name, #t
  `);
  assert.equal(values[0], 60);
  assert.equal(values[1], 'test');
  assert.equal(values[2], 3);
});

test('интерпретатор: несколько возвращаемых значений', async () => {
  const values = await runAsync('local function two() return 1, 2 end local a, b = two() return a, b');
  assert.deepEqual(values, [1, 2]);
});

test('интерпретатор: varargs', async () => {
  const values = await runAsync(`
    local function sum(...)
      local total = 0
      for _, value in ipairs({ ... }) do total = total + value end
      return total
    end
    return sum(1, 2, 3, 4)
  `);
  assert.equal(values[0], 10);
});

test('интерпретатор: методы и self', async () => {
  const values = await runAsync(`
    local Account = {}
    Account.__index = Account
    function Account.new(balance) return setmetatable({ balance = balance }, Account) end
    function Account:deposit(amount) self.balance = self.balance + amount return self.balance end
    local account = Account.new(100)
    return account:deposit(50)
  `);
  assert.equal(values[0], 150);
});

test('интерпретатор: метаметоды __index и __tostring', async () => {
  const values = await runAsync(`
    local Base = {}
    Base.__index = Base
    Base.__tostring = function() return "BASE!" end
    local object = setmetatable({}, Base)
    return tostring(object), object.missing
  `);
  assert.equal(values[0], 'BASE!');
  assert.equal(values[1], null);
});

test('интерпретатор: __call позволяет вызывать таблицу', async () => {
  const values = await runAsync(`
    local callable = setmetatable({}, { __call = function(self, x) return x * 2 end })
    return callable(21)
  `);
  assert.equal(values[0], 42);
});

test('интерпретатор: pcall перехватывает ошибки', async () => {
  const values = await runAsync('local ok, err = pcall(function() error("бум") end) return ok, err');
  assert.equal(values[0], false);
  assert.equal(values[1], 'бум');
});

test('интерпретатор: xpcall вызывает обработчик', async () => {
  const values = await runAsync(`
    local ok, handled = xpcall(function() error("ошибка") end, function(e) return "обработано: " .. e end)
    return ok, handled
  `);
  assert.equal(values[0], false);
  assert.equal(values[1], 'обработано: ошибка');
});

test('интерпретатор: корутины', async () => {
  const values = await runAsync(`
    local co = coroutine.create(function(a)
      local b = coroutine.yield(a + 1)
      return b * 2
    end)
    local ok1, first = coroutine.resume(co, 1)
    local ok2, second = coroutine.resume(co, 10)
    return ok1, first, ok2, second
  `);
  assert.deepEqual(values, [true, 2, true, 20]);
});

test('интерпретатор: goto и метки', async () => {
  const values = await runAsync(`
    local count = 0
    for i = 1, 5 do
      if i == 3 then goto continue end
      count = count + i
      ::continue::
    end
    return count
  `);
  assert.equal(values[0], 12);
});

test('интерпретатор: цикл while с break', async () => {
  const values = await runAsync('local i = 0 while true do i = i + 1 if i > 4 then break end end return i');
  assert.equal(values[0], 5);
});

test('интерпретатор: глобальные переменные видны между вызовами', async () => {
  const runtime = createRuntime({ projectRoot: process.cwd(), output: () => {} });
  const chunk = runtime.interpreter.load('counter = 0 function bump() counter = counter + 1 end', 'test');
  await runtime.interpreter.runChunk(chunk, []);
  await runtime.interpreter.call(rawGet(runtime.interpreter.globals, 'bump'), []);
  await runtime.interpreter.call(rawGet(runtime.interpreter.globals, 'bump'), []);
  assert.equal(rawGet(runtime.interpreter.globals, 'counter'), 2);
});

test('интерпретатор: require подключает модуль проекта', async () => {
  const runtime = createRuntime({
    projectRoot: new URL('./fixtures', import.meta.url).pathname,
    output: () => {},
  });
  const chunk = runtime.interpreter.load('local m = require("math_helper") return m.double(21), m.name()', 'test');
  const values = await runtime.interpreter.runChunk(chunk, []);
  assert.equal(values[0], 42);
  assert.equal(values[1], 'math_helper');
});

test('интерпретатор: повторяющийся цикл (repeat)', async () => {
  const values = await runAsync('local i = 0 repeat i = i + 1 until i >= 3 return i');
  assert.equal(values[0], 3);
});

test('интерпретатор: отдельное выражение-инструкция вычисляется', async () => {
  const values = await runAsync('local x = 5 x * 2');
  assert.equal(values.length, 0);
});

test('интерпретатор: returnLastExpression возвращает значение выражения (REPL)', async () => {
  const runtime = createRuntime({ projectRoot: process.cwd(), output: () => {} });
  const chunk = runtime.interpreter.load('local x = 5\nx * 2', 'repl');
  const values = await runtime.interpreter.runChunk(chunk, [], { returnLastExpression: true });
  assert.equal(values[0], 10);
});

test('интерпретатор: область видимости REPL сохраняется между чанками', async () => {
  const runtime = createRuntime({ projectRoot: process.cwd(), output: () => {} });
  const scope = new Scope(runtime.interpreter.globalScope);
  const first = runtime.interpreter.load('local x = 7', 'repl');
  await runtime.interpreter.runChunk(first, [], { scope });
  const second = runtime.interpreter.load('x + 1', 'repl');
  const values = await runtime.interpreter.runChunk(second, [], { scope, returnLastExpression: true });
  assert.equal(values[0], 8);
});
