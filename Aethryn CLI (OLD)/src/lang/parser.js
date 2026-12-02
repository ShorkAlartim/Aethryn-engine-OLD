import { AethrynSyntaxError } from './diagnostics.js';
import { tokenize } from './lexer.js';

/**
 * Парсер Aethryn Script (рекурсивный спуск).
 * AST — простые объекты вида { type, ... }.
 */

const BINARY_PRECEDENCE = {
  or: [1, 1],
  and: [2, 2],
  '<': [3, 3], '>': [3, 3], '<=': [3, 3], '>=': [3, 3], '~=': [3, 3], '==': [3, 3],
  '|': [4, 4],
  '~': [5, 5],
  '&': [6, 6],
  '<<': [7, 7], '>>': [7, 7],
  '..': [9, 8], // правоассоциативно
  '+': [10, 10], '-': [10, 10],
  '*': [11, 11], '/': [11, 11], '//': [11, 11], '%': [11, 11],
  '^': [14, 13], // правоассоциативно
};

const UNARY_PRECEDENCE = 12;

export function parse(source, chunkName = 'chunk') {
  const parser = new Parser(source, chunkName);
  return parser.parseProgram();
}

class Parser {
  constructor(source, chunkName) {
    this.chunkName = chunkName;
    this.tokens = tokenize(source, chunkName);
    this.pos = 0;
  }

  // --- работа с токенами ---------------------------------------------------

  peek(offset = 0) {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  get current() {
    return this.tokens[this.pos];
  }

  next() {
    const token = this.tokens[this.pos];
    if (this.pos < this.tokens.length - 1) this.pos++;
    return token;
  }

  check(type, value) {
    const token = this.current;
    return token.type === type && (value === undefined || token.value === value);
  }

  checkOp(value) {
    return this.check('op', value);
  }

  checkKeyword(value) {
    return this.check('keyword', value);
  }

  match(type, value) {
    if (this.check(type, value)) {
      this.next();
      return true;
    }
    return false;
  }

  expect(type, value, message) {
    if (!this.check(type, value)) {
      this.error(message ?? `ожидалось «${value ?? type}», получено «${this.current.value ?? this.current.type}»`);
    }
    return this.next();
  }

  error(message) {
    const token = this.current;
    throw new AethrynSyntaxError(message, token.line, token.col, this.chunkName);
  }

  // --- программа ------------------------------------------------------------

  parseProgram() {
    const body = this.parseBlock();
    if (!this.check('eof')) {
      this.error(`неожиданный символ «${this.current.value ?? this.current.type}»`);
    }
    return { type: 'Program', body };
  }

  /** @returns {Array} список инструкций блока */
  parseBlock() {
    const statements = [];
    while (true) {
      if (this.check('eof')) break;
      if (this.checkKeyword('end') || this.checkKeyword('else') || this.checkKeyword('elseif') || this.checkKeyword('until')) break;
      if (this.check('op', ';')) {
        this.next();
        continue;
      }
      if (this.checkKeyword('return')) {
        statements.push(this.parseReturn());
        break;
      }
      const statement = this.parseStatement();
      if (statement) statements.push(statement);
    }
    return statements;
  }

  parseStatement() {
    const token = this.current;

    if (token.type === 'keyword') {
      switch (token.value) {
        case 'local': return this.parseLocal();
        case 'if': return this.parseIf();
        case 'while': return this.parseWhile();
        case 'repeat': return this.parseRepeat();
        case 'for': return this.parseFor();
        case 'do': {
          this.next();
          const body = this.parseBlock();
          this.expect('keyword', 'end', 'ожидалось «end»');
          return { type: 'DoStatement', body };
        }
        case 'function': return this.parseFunctionStatement();
        case 'break': {
          this.next();
          return { type: 'BreakStatement' };
        }
        case 'goto': {
          this.next();
          const label = this.expect('name', undefined, 'ожидалось имя метки').value;
          return { type: 'GotoStatement', label };
        }
        default:
          break;
      }
    }

    if (this.checkOp(':')) {
      // ::метка::
      this.next();
      this.expect('op', ':', 'ожидалось «::»');
      const label = this.expect('name', undefined, 'ожидалось имя метки').value;
      this.expect('op', ':', 'ожидалось «::»');
      this.expect('op', ':', 'ожидалось «::»');
      return { type: 'LabelStatement', label };
    }

    // выражение или присваивание
    const first = this.parseExpression();
    if (this.checkOp('=') || this.checkOp(',')) {
      const targets = [first];
      while (this.match('op', ',')) {
        targets.push(this.parseExpression());
      }
      this.expect('op', '=', 'ожидалось «=»');
      for (const target of targets) {
        if (target.type !== 'Identifier' && target.type !== 'IndexExpression') {
          this.error('слева от «=» ожидалась переменная или обращение к полю');
        }
      }
      const values = this.parseExpressionList();
      return { type: 'AssignmentStatement', targets, values };
    }

    // Lua допускает любое выражение в качестве отдельной инструкции
    // (вызов, арифметика, обращение к полю и т.д.).
    return { type: 'ExpressionStatement', expression: first };
  }

  parseLocal() {
    this.expect('keyword', 'local');
    if (this.checkKeyword('function')) {
      this.next();
      const name = this.expect('name', undefined, 'ожидалось имя функции').value;
      const fn = this.parseFunctionBody(name, false);
      return { type: 'LocalFunctionStatement', name, function: fn };
    }
    const names = [this.expect('name', undefined, 'ожидалось имя переменной').value];
    while (this.match('op', ',')) {
      names.push(this.expect('name', undefined, 'ожидалось имя переменной').value);
    }
    if (this.checkOp('<')) {
      this.next();
      this.expect('name', undefined, 'ожидался атрибут переменной');
      this.expect('op', '>', 'ожидалось «>»');
    }
    let values = [];
    if (this.match('op', '=')) {
      values = this.parseExpressionList();
    }
    return { type: 'LocalStatement', names, values };
  }

  parseIf() {
    this.expect('keyword', 'if');
    const clauses = [];
    const condition = this.parseExpression();
    this.expect('keyword', 'then', 'ожидалось «then»');
    clauses.push({ condition, body: this.parseBlock() });
    while (this.checkKeyword('elseif')) {
      this.next();
      const elseIfCondition = this.parseExpression();
      this.expect('keyword', 'then', 'ожидалось «then»');
      clauses.push({ condition: elseIfCondition, body: this.parseBlock() });
    }
    let elseBody = null;
    if (this.checkKeyword('else')) {
      this.next();
      elseBody = this.parseBlock();
    }
    this.expect('keyword', 'end', 'ожидалось «end»');
    return { type: 'IfStatement', clauses, elseBody };
  }

  parseWhile() {
    this.expect('keyword', 'while');
    const condition = this.parseExpression();
    this.expect('keyword', 'do', 'ожидалось «do»');
    const body = this.parseBlock();
    this.expect('keyword', 'end', 'ожидалось «end»');
    return { type: 'WhileStatement', condition, body };
  }

  parseRepeat() {
    this.expect('keyword', 'repeat');
    const body = this.parseBlock();
    this.expect('keyword', 'until', 'ожидалось «until»');
    const condition = this.parseExpression();
    return { type: 'RepeatStatement', body, condition };
  }

  parseFor() {
    this.expect('keyword', 'for');
    const first = this.expect('name', undefined, 'ожидалось имя переменной').value;
    if (this.checkOp('=')) {
      this.next();
      const start = this.parseExpression();
      this.expect('op', ',', 'ожидалось «,»');
      const stop = this.parseExpression();
      let step = null;
      if (this.match('op', ',')) step = this.parseExpression();
      this.expect('keyword', 'do', 'ожидалось «do»');
      const body = this.parseBlock();
      this.expect('keyword', 'end', 'ожидалось «end»');
      return { type: 'NumericForStatement', name: first, start, stop, step, body };
    }
    const names = [first];
    while (this.match('op', ',')) {
      names.push(this.expect('name', undefined, 'ожидалось имя переменной').value);
    }
    this.expect('keyword', 'in', 'ожидалось «in»');
    const expressions = this.parseExpressionList();
    this.expect('keyword', 'do', 'ожидалось «do»');
    const body = this.parseBlock();
    this.expect('keyword', 'end', 'ожидалось «end»');
    return { type: 'GenericForStatement', names, expressions, body };
  }

  parseFunctionStatement() {
    this.expect('keyword', 'function');
    const first = this.expect('name', undefined, 'ожидалось имя функции').value;
    let target = { type: 'Identifier', name: first };
    let isMethod = false;
    let name = first;
    while (this.checkOp('.')) {
      this.next();
      const key = this.expect('name', undefined, 'ожидалось имя поля').value;
      target = { type: 'IndexExpression', object: target, index: { type: 'StringLiteral', value: key } };
      name = `${name}.${key}`;
    }
    if (this.checkOp(':')) {
      this.next();
      const key = this.expect('name', undefined, 'ожидалось имя метода').value;
      target = { type: 'IndexExpression', object: target, index: { type: 'StringLiteral', value: key } };
      name = `${name}:${key}`;
      isMethod = true;
    }
    const fn = this.parseFunctionBody(name, isMethod);
    return { type: 'FunctionStatement', target, function: fn, name };
  }

  parseFunctionBody(name, isMethod) {
    this.expect('op', '(', 'ожидалось «(»');
    const params = [];
    let isVararg = false;
    if (!this.checkOp(')')) {
      while (true) {
        if (this.checkOp('...')) {
          this.next();
          isVararg = true;
          break;
        }
        params.push(this.expect('name', undefined, 'ожидалось имя параметра').value);
        if (!this.match('op', ',')) break;
      }
    }
    this.expect('op', ')', 'ожидалось «)»');
    const body = this.parseBlock();
    this.expect('keyword', 'end', 'ожидалось «end»');
    if (isMethod) params.unshift('self');
    return {
      type: 'FunctionExpression',
      params,
      isVararg,
      body,
      name: name ?? '<anonymous>',
      isMethod: isMethod || false,
    };
  }

  parseReturn() {
    this.expect('keyword', 'return');
    const expressions = [];
    if (!this.check('keyword', 'end') && !this.check('eof') && !this.checkOp(';')
      && !this.checkKeyword('else') && !this.checkKeyword('elseif') && !this.checkKeyword('until')) {
      expressions.push(...this.parseExpressionList());
    }
    this.match('op', ';');
    return { type: 'ReturnStatement', expressions };
  }

  // --- выражения ------------------------------------------------------------

  parseExpressionList() {
    const expressions = [this.parseExpression()];
    while (this.match('op', ',')) {
      expressions.push(this.parseExpression());
    }
    return expressions;
  }

  parseExpression(limit = 0) {
    let left;
    if (this.checkOp('-') || this.checkOp('#') || this.checkOp('~') || this.checkKeyword('not')) {
      const op = this.next().value;
      const operand = this.parseExpression(UNARY_PRECEDENCE);
      left = { type: 'UnaryExpression', operator: op, operand };
    } else {
      left = this.parsePrimary();
    }

    while (true) {
      const token = this.current;
      let op = null;
      if (token.type === 'op' && BINARY_PRECEDENCE[token.value]) op = token.value;
      else if (token.type === 'keyword' && (token.value === 'and' || token.value === 'or')) op = token.value;
      if (!op) break;

      const [leftPriority, rightPriority] = BINARY_PRECEDENCE[op];
      if (leftPriority <= limit) break;
      this.next();
      const right = this.parseExpression(rightPriority);
      if (op === 'and' || op === 'or') {
        left = { type: 'LogicalExpression', operator: op, left, right };
      } else {
        left = { type: 'BinaryExpression', operator: op, left, right };
      }
    }
    return left;
  }

  parsePrimary() {
    const token = this.current;
    let expression;

    if (token.type === 'number') {
      this.next();
      expression = { type: 'NumberLiteral', value: token.value };
    } else if (token.type === 'string') {
      this.next();
      expression = { type: 'StringLiteral', value: token.value };
    } else if (token.type === 'keyword') {
      if (token.value === 'nil') {
        this.next();
        expression = { type: 'NilLiteral' };
      } else if (token.value === 'true') {
        this.next();
        expression = { type: 'TrueLiteral' };
      } else if (token.value === 'false') {
        this.next();
        expression = { type: 'FalseLiteral' };
      } else if (token.value === 'function') {
        this.next();
        expression = this.parseFunctionBody(null, false);
      } else {
        this.error(`неожиданное ключевое слово «${token.value}»`);
      }
    } else if (token.type === 'op') {
      if (token.value === '...') {
        this.next();
        expression = { type: 'VarargExpression' };
      } else if (token.value === '(') {
        this.next();
        const inner = this.parseExpression();
        this.expect('op', ')', 'ожидалось «)»');
        expression = { type: 'ParenthesizedExpression', expression: inner };
      } else if (token.value === '{') {
        expression = this.parseTable();
      } else {
        this.error(`неожиданный символ «${token.value}»`);
      }
    } else if (token.type === 'name') {
      this.next();
      expression = { type: 'Identifier', name: token.value };
    } else {
      this.error(`неожиданный токен «${token.value ?? token.type}»`);
    }

    return this.parseSuffixes(expression);
  }

  parseSuffixes(expression) {
    let current = expression;
    while (true) {
      if (this.checkOp('.')) {
        this.next();
        const key = this.expect('name', undefined, 'ожидалось имя поля').value;
        current = { type: 'IndexExpression', object: current, index: { type: 'StringLiteral', value: key } };
        continue;
      }
      if (this.checkOp('[')) {
        this.next();
        const key = this.parseExpression();
        this.expect('op', ']', 'ожидалось «]»');
        current = { type: 'IndexExpression', object: current, index: key };
        continue;
      }
      if (this.checkOp(':') && !(this.peek(1).type === 'op' && this.peek(1).value === ':')) {
        this.next();
        const method = this.expect('name', undefined, 'ожидалось имя метода').value;
        const args = this.parseCallArguments();
        current = { type: 'CallExpression', callee: current, method, args };
        continue;
      }
      if (this.checkOp('(') || this.checkOp('{') || this.current.type === 'string') {
        const args = this.parseCallArguments();
        current = { type: 'CallExpression', callee: current, method: null, args };
        continue;
      }
      break;
    }
    return current;
  }

  parseTable() {
    this.expect('op', '{', 'ожидалось «{»');
    const fields = [];
    while (!this.checkOp('}')) {
      if (this.check('op', '[')) {
        this.next();
        const key = this.parseExpression();
        this.expect('op', ']', 'ожидалось «]»');
        this.expect('op', '=', 'ожидалось «=»');
        fields.push({ key, value: this.parseExpression() });
      } else if (this.current.type === 'name' && this.peek(1).type === 'op' && this.peek(1).value === '=') {
        const key = this.next().value;
        this.next(); // '='
        fields.push({ key: { type: 'StringLiteral', value: key }, value: this.parseExpression() });
      } else {
        fields.push({ key: null, value: this.parseExpression() });
      }
      if (!this.match('op', ',') && !this.match('op', ';')) break;
    }
    this.expect('op', '}', 'ожидалось «}»');
    return { type: 'TableExpression', fields };
  }

  parseCallArguments() {
    if (this.checkOp('(')) {
      this.next();
      const args = [];
      if (!this.checkOp(')')) {
        args.push(...this.parseExpressionList());
      }
      this.expect('op', ')', 'ожидалось «)»');
      return args;
    }
    if (this.checkOp('{')) {
      return [this.parseTable()];
    }
    if (this.current.type === 'string') {
      const token = this.next();
      return [{ type: 'StringLiteral', value: token.value }];
    }
    this.error('ожидались аргументы вызова');
    return [];
  }
}
