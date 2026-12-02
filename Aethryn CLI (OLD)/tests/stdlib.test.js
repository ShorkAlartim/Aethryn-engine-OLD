import test from 'node:test';
import assert from 'node:assert/strict';
import { createRuntime } from '../src/lang/runtime.js';

async function evalIn(source) {
  const runtime = createRuntime({ projectRoot: process.cwd(), output: () => {} });
  const chunk = runtime.interpreter.load(source, 'test');
  const values = await runtime.interpreter.runChunk(chunk, []);
  return values;
}

test('stdlib: строковые функции', async () => {
  const values = await evalIn(`
    return string.upper("abc"),
           string.sub("AETHRYN", 1, 3),
           ("hello"):lower(),
           string.rep("ab", 3),
           string.reverse("abc"),
           #"привет"
  `);
  assert.equal(values[0], 'ABC');
  assert.equal(values[1], 'AET');
  assert.equal(values[2], 'hello');
  assert.equal(values[3], 'ababab');
  assert.equal(values[4], 'cba');
  assert.equal(values[5], 6);
});

test('stdlib: шаблоны Lua (find/match/gmatch/gsub)', async () => {
  const values = await evalIn(`
    local start, finish = string.find("AETHRYN 2026", "%d+")
    local word = string.match("hello world", "(%w+)%s+(%w+)")
    local parts = {}
    for item in string.gmatch("a,b,c", "[^,]+") do table.insert(parts, item) end
    local replaced, count = string.gsub("one two", "%a+", function(w) return w:upper() end)
    return start, finish, word, table.concat(parts, "|"), replaced, count
  `);
  assert.equal(values[0], 9);
  assert.equal(values[1], 12);
  assert.equal(values[2], 'hello');
  assert.equal(values[3], 'a|b|c');
  assert.equal(values[4], 'ONE TWO');
  assert.equal(values[5], 2);
});

test('stdlib: таблицы', async () => {
  const values = await evalIn(`
    local t = { 3, 1, 2 }
    table.sort(t)
    local sorted = table.concat(t, ",")
    table.insert(t, 4)
    local removed = table.remove(t)
    return sorted, removed, #t, table.unpack({ 7, 8 })
  `);
  assert.equal(values[0], '1,2,3');
  assert.equal(values[1], 4);
  assert.equal(values[2], 3);
  assert.equal(values[3], 7);
  assert.equal(values[4], 8);
});

test('stdlib: сортировка с компаратором', async () => {
  const values = await evalIn(`
    local words = { "bbb", "a", "cc" }
    table.sort(words, function(a, b) return #a < #b end)
    return table.concat(words, ",")
  `);
  assert.equal(values[0], 'a,cc,bbb');
});

test('stdlib: математика', async () => {
  const values = await evalIn(`
    return math.floor(3.7), math.ceil(3.2), math.max(1, 9, 5), math.min(4, 2, 8),
           math.sqrt(16), math.abs(-3), math.pi > 3.14
  `);
  assert.deepEqual(values, [3, 4, 9, 2, 4, 3, true]);
});

test('stdlib: type/tostring/tonumber', async () => {
  const values = await evalIn(`
    return type(nil), type(1), type("s"), type({}), type(print),
           tostring(12), tonumber("42"), tonumber("не число")
  `);
  assert.equal(values[0], 'nil');
  assert.equal(values[1], 'number');
  assert.equal(values[2], 'string');
  assert.equal(values[3], 'table');
  assert.equal(values[4], 'function');
  assert.equal(values[5], '12');
  assert.equal(values[6], 42);
  assert.equal(values[7], null);
});

test('stdlib: select и assert', async () => {
  const values = await evalIn(`
    local ok, err = pcall(function() assert(false, "сообщение") end)
    return select("#", 1, 2, 3), select(2, "a", "b", "c"), ok, err
  `);
  // select(2, ...) не в последней позиции возвращает только первое значение
  assert.equal(values[0], 3);
  assert.equal(values[1], 'b');
  assert.equal(values[2], false);
  assert.equal(values[3], 'сообщение');
});
