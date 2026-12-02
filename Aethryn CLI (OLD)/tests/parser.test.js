import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/lang/parser.js';
import { AethrynSyntaxError } from '../src/lang/diagnostics.js';

test('парсер: локальная переменная с несколькими значениями', () => {
  const ast = parse('local a, b = 1, 2');
  assert.equal(ast.body[0].type, 'LocalStatement');
  assert.deepEqual(ast.body[0].names, ['a', 'b']);
  assert.equal(ast.body[0].values.length, 2);
});

test('парсер: приоритет операций', () => {
  const ast = parse('local x = 1 + 2 * 3');
  const value = ast.body[0].values[0];
  assert.equal(value.type, 'BinaryExpression');
  assert.equal(value.operator, '+');
  assert.equal(value.right.operator, '*');
});

test('парсер: конкатенация правоассоциативна', () => {
  const ast = parse('local x = "a" .. "b" .. "c"');
  const value = ast.body[0].values[0];
  assert.equal(value.operator, '..');
  assert.equal(value.right.operator, '..');
});

test('парсер: вызов метода получает неявный self', () => {
  const ast = parse('function obj:method(a) return a end');
  assert.equal(ast.body[0].type, 'FunctionStatement');
  assert.equal(ast.body[0].function.params[0], 'self');
  assert.equal(ast.body[0].function.params[1], 'a');
});

test('парсер: таблица с полями и массивом', () => {
  const ast = parse('local t = { 1, 2, name = "x", ["k"] = 3 }');
  const table = ast.body[0].values[0];
  assert.equal(table.type, 'TableExpression');
  assert.equal(table.fields.length, 4);
  assert.equal(table.fields[2].key.type, 'StringLiteral');
});

test('парсер: циклы и условия', () => {
  const ast = parse('for i = 1, 10 do print(i) end');
  assert.equal(ast.body[0].type, 'NumericForStatement');
  assert.equal(ast.body[0].name, 'i');

  const generic = parse('for k, v in pairs(t) do end');
  assert.equal(generic.body[0].type, 'GenericForStatement');
  assert.deepEqual(generic.body[0].names, ['k', 'v']);
});

test('парсер: ошибка на неверном присваивании', () => {
  assert.throws(() => parse('1 = 2'), AethrynSyntaxError);
});

test('парсер: отдельное выражение разрешено (как в Lua)', () => {
  const ast = parse('x * 2');
  assert.equal(ast.body[0].type, 'ExpressionStatement');
  assert.equal(ast.body[0].expression.operator, '*');
});

test('парсер: метка ::name:: распознаётся как метка, а не как метод', () => {
  const ast = parse('::start::\ngoto start');
  assert.equal(ast.body[0].type, 'LabelStatement');
  assert.equal(ast.body[0].label, 'start');
});

test('парсер: varargs', () => {
  const ast = parse('local function f(...) return ... end');
  assert.equal(ast.body[0].type, 'LocalFunctionStatement');
  assert.equal(ast.body[0].function.isVararg, true);
});
