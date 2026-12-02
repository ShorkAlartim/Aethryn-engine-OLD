import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenize } from '../src/lang/lexer.js';
import { AethrynSyntaxError } from '../src/lang/diagnostics.js';

test('лексика: числа, строки и имена', () => {
  const tokens = tokenize('local x = 42 -- комментарий\nlocal s = "привет"', 'test');
  assert.equal(tokens[0].type, 'keyword');
  assert.equal(tokens[0].value, 'local');
  assert.equal(tokens[1].type, 'name');
  assert.equal(tokens[2].value, '=');
  assert.equal(tokens[3].type, 'number');
  assert.equal(tokens[3].value, 42);
  assert.equal(tokens[7].type, 'string');
  assert.equal(tokens[7].value, 'привет');
  assert.equal(tokens[tokens.length - 1].type, 'eof');
});

test('лексика: шестнадцатеричные числа и escape-последовательности', () => {
  const tokens = tokenize('0xFF "a\\nb"');
  assert.equal(tokens[0].value, 255);
  assert.equal(tokens[1].value, 'a\nb');
});

test('лексика: длинные строки и комментарии', () => {
  const tokens = tokenize('--[[ блок\nкомментария ]] local s = [[текст]]');
  assert.equal(tokens[0].type, 'keyword');
  assert.equal(tokens[0].value, 'local');
  assert.equal(tokens[1].type, 'name');
  assert.equal(tokens[3].value, 'текст');
});

test('лексика: ошибка на незакрытой строке', () => {
  assert.throws(() => tokenize('local s = "не закрыта'), AethrynSyntaxError);
});

test('лексика: операторы учитываются целиком', () => {
  const tokens = tokenize('a .. b // c ... d');
  const operators = tokens.filter((token) => token.type === 'op').map((token) => token.value);
  assert.deepEqual(operators, ['..', '//', '...']);
});
