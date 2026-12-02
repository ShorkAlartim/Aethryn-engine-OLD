import { AethrynSyntaxError } from './diagnostics.js';

/**
 * Лексер Aethryn Script.
 * Синтаксис вдохновлён Lua 5.4: комментарии `--`, длинные строки/комментарии `[[ ]]`,
 * числа (dec/hex), строки с экранированием, операторы и ключевые слова.
 */

export const KEYWORDS = new Set([
  'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function',
  'goto', 'if', 'in', 'local', 'nil', 'not', 'or', 'repeat', 'return', 'then',
  'true', 'until', 'while',
]);

const OPERATORS = [
  '...', '..', '==', '~=', '<=', '>=', '//', '<<', '>>',
  '+', '-', '*', '/', '%', '^', '#', '<', '>', '=', '(', ')', '{', '}', '[', ']',
  ';', ':', ',', '.', '~', '&', '|',
];

const ESCAPES = {
  a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v',
  '\\': '\\', '"': '"', "'": "'", '\n': '\n',
};

export function tokenize(source, chunkName = 'chunk') {
  const tokens = [];
  let index = 0;
  let line = 1;
  let col = 1;
  const length = source.length;

  const peek = (offset = 0) => source[index + offset];
  const advance = () => {
    const ch = source[index++];
    if (ch === '\n') {
      line++;
      col = 1;
    } else {
      col++;
    }
    return ch;
  };
  const fail = (message) => {
    throw new AethrynSyntaxError(message, line, col, chunkName);
  };

  const push = (type, value, tokenLine = line, tokenCol = col) => {
    tokens.push({ type, value, line: tokenLine, col: tokenCol });
  };

  /**
   * Пытается прочитать длинную скобку `[[...]]` / `[=[...]=]`.
   * Возвращает строку или null, если позиция не является длинной скобкой.
   */
  const readLongBracket = () => {
    const startLine = line;
    const startCol = col;
    const startIndex = index;
    advance(); // '['
    let level = 0;
    while (peek() === '=') {
      level++;
      advance();
    }
    if (peek() !== '[') {
      index = startIndex;
      line = startLine;
      col = startCol;
      return null;
    }
    advance(); // второй '['
    if (peek() === '\n') advance(); // первый перевод строки игнорируется
    const closing = `]${'='.repeat(level)}]`;
    const end = source.indexOf(closing, index);
    if (end === -1) {
      throw new AethrynSyntaxError('незакрытая длинная строка', startLine, startCol, chunkName);
    }
    const text = source.slice(index, end);
    const newlines = text.split('\n').length - 1;
    if (newlines > 0) {
      line += newlines;
      col = text.length - text.lastIndexOf('\n');
    } else {
      col += text.length;
    }
    index = end + closing.length;
    col += closing.length;
    return text;
  };

  const readString = (quote) => {
    const startLine = line;
    const startCol = col;
    advance(); // открывающая кавычка
    let out = '';
    while (true) {
      if (index >= length) {
        throw new AethrynSyntaxError('незакрытая строка', startLine, startCol, chunkName);
      }
      const ch = advance();
      if (ch === quote) break;
      if (ch === '\n') {
        throw new AethrynSyntaxError('незакрытая строка', startLine, startCol, chunkName);
      }
      if (ch !== '\\') {
        out += ch;
        continue;
      }
      if (index >= length) fail('незакрытая строка');
      const esc = advance();
      if (esc === 'x') {
        const hex = source.substr(index, 2);
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) fail('неверная \\x escape-последовательность');
        index += 2;
        col += 2;
        out += String.fromCharCode(parseInt(hex, 16));
      } else if (esc === 'z') {
        while (peek() === ' ' || peek() === '\t' || peek() === '\n' || peek() === '\r') advance();
      } else if (esc === 'u') {
        if (peek() !== '{') fail('ожидалась { после \\u');
        advance();
        let hex = '';
        while (peek() && peek() !== '}') hex += advance();
        if (peek() !== '}') fail('незакрытая \\u{...} escape-последовательность');
        advance();
        out += String.fromCodePoint(parseInt(hex, 16));
      } else if (esc >= '0' && esc <= '9') {
        let digits = esc;
        while (peek() >= '0' && peek() <= '9' && digits.length < 3) digits += advance();
        out += String.fromCharCode(parseInt(digits, 10));
      } else if (esc in ESCAPES) {
        out += ESCAPES[esc];
      } else {
        fail(`неизвестная escape-последовательность \\${esc}`);
      }
    }
    return out;
  };

  const readNumber = () => {
    if (peek() === '0' && (peek(1) === 'x' || peek(1) === 'X')) {
      advance();
      advance();
      let hex = '';
      while (/[0-9a-fA-F]/.test(peek() || '')) hex += advance();
      if (!hex) fail('неверное шестнадцатеричное число');
      return parseInt(hex, 16);
    }
    let text = '';
    while (/[0-9]/.test(peek() || '')) text += advance();
    if (peek() === '.') {
      text += advance();
      while (/[0-9]/.test(peek() || '')) text += advance();
    }
    if (peek() === 'e' || peek() === 'E') {
      text += advance();
      if (peek() === '+' || peek() === '-') text += advance();
      while (/[0-9]/.test(peek() || '')) text += advance();
    }
    if (!/[0-9]/.test(text)) fail('неверное число');
    const value = Number(text);
    if (Number.isNaN(value)) fail(`неверное число: ${text}`);
    return value;
  };

  while (index < length) {
    const ch = peek();

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      advance();
      continue;
    }

    // комментарии
    if (ch === '-' && peek(1) === '-') {
      advance();
      advance();
      if (peek() === '[') {
        const before = { index, line, col };
        const text = readLongBracket();
        if (text !== null) continue;
        index = before.index;
        line = before.line;
        col = before.col;
      }
      while (index < length && peek() !== '\n') advance();
      continue;
    }

    const tokenLine = line;
    const tokenCol = col;

    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(peek(1) || ''))) {
      const value = readNumber();
      push('number', value, tokenLine, tokenCol);
      continue;
    }

    if (ch === '"' || ch === "'") {
      const value = readString(ch);
      push('string', value, tokenLine, tokenCol);
      continue;
    }

    if (ch === '[') {
      const before = { index, line, col };
      const text = readLongBracket();
      if (text !== null) {
        push('string', text, tokenLine, tokenCol);
        continue;
      }
      index = before.index;
      line = before.line;
      col = before.col;
    }

    if (/[A-Za-z_]/.test(ch)) {
      let name = '';
      while (/[A-Za-z0-9_]/.test(peek() || '')) name += advance();
      if (KEYWORDS.has(name)) push('keyword', name, tokenLine, tokenCol);
      else push('name', name, tokenLine, tokenCol);
      continue;
    }

    let matched = null;
    for (const op of OPERATORS) {
      if (source.startsWith(op, index)) {
        matched = op;
        break;
      }
    }
    if (matched) {
      for (let i = 0; i < matched.length; i++) advance();
      push('op', matched, tokenLine, tokenCol);
      continue;
    }

    fail(`неожиданный символ «${ch}»`);
  }

  push('eof', null, line, col);
  return tokens;
}
