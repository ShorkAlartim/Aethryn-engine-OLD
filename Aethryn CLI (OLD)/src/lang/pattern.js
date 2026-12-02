import { LuaError } from './interpreter.js';

/**
 * Движок шаблонов Lua (совместим с `string.find`, `string.match`, `string.gmatch`, `string.gsub`).
 * Поддерживаются: классы %a %c %d %g %l %p %s %u %w %x %z, наборы [] и [^],
 * квантификаторы * + - ?, якоря ^ $, захваты (), позиционные (), балансировка %bxy,
 * фронтир %f[...], обратные ссылки %1-%9.
 */

const ESCAPE = '%';

class PatternError extends Error {}

function fail(message) {
  throw new LuaError(message);
}

function classEnd(pattern, p) {
  const ch = pattern[p++];
  if (ch === ESCAPE) {
    if (p >= pattern.length) fail('незавершённый шаблон: % в конце');
    return p + 1;
  }
  if (ch === '[') {
    if (pattern[p] === '^') p++;
    do {
      if (p >= pattern.length) fail('незакрытый набор символов в шаблоне');
      const c = pattern[p++];
      if (c === ESCAPE && p < pattern.length) p++;
    } while (pattern[p] !== ']');
    return p + 1;
  }
  return p;
}

function isClassLetter(ch) {
  return 'acdglpsuwxz'.includes(ch.toLowerCase());
}

function matchClass(pattern, p, ec, ch) {
  const spec = pattern[p];
  if (spec === ESCAPE) {
    const letter = pattern[p + 1];
    switch (letter.toLowerCase()) {
      case 'a': return isAlpha(ch);
      case 'c': return isControl(ch);
      case 'd': return ch >= '0' && ch <= '9';
      case 'g': return ch > ' ' && ch !== '\x7f';
      case 'l': return ch >= 'a' && ch <= 'z';
      case 'p': return isPunctuation(ch);
      case 's': return ch === ' ' || (ch >= '\t' && ch <= '\r');
      case 'u': return ch >= 'A' && ch <= 'Z';
      case 'w': return isAlpha(ch) || (ch >= '0' && ch <= '9');
      case 'x': return /[0-9a-fA-F]/.test(ch);
      case 'z': return ch === '\0';
      default: return ch === letter;
    }
  }
  if (spec === '[') {
    let i = p + 1;
    let negate = false;
    if (pattern[i] === '^') {
      negate = true;
      i++;
    }
    let found = false;
    while (i < ec - 1) {
      let c = pattern[i];
      if (c === ESCAPE) {
        i++;
        c = pattern[i];
      }
      if (pattern[i + 1] === '-' && i + 2 < ec - 1) {
        const end = pattern[i + 2];
        if (end === ESCAPE) i++;
        if (c <= ch && ch <= end) found = true;
        i += 3;
      } else {
        if (c === ch) found = true;
        i++;
      }
    }
    return negate ? !found : found;
  }
  return ch === spec;
}

function isAlpha(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
}
function isControl(ch) {
  const code = ch.charCodeAt(0);
  return code < 32 || code === 127;
}
function isPunctuation(ch) {
  const code = ch.charCodeAt(0);
  return (code >= 33 && code <= 47) || (code >= 58 && code <= 64)
    || (code >= 91 && code <= 96) || (code >= 123 && code <= 126);
}

function doMatch(src, pattern, s, p, cap) {
  while (true) {
    if (p >= pattern.length) return s;
    const pc = pattern[p];

    if (pc === '(') {
      if (pattern[p + 1] === ')') {
        // позиционный захват: не потребляет символов
        const snapshot = captureSnapshot(cap);
        cap.push({ start: s, len: 0 });
        const result = doMatch(src, pattern, s, p + 2, cap);
        if (result === null) captureRestore(cap, snapshot);
        return result;
      }
      return startCapture(src, pattern, s, p + 1, cap);
    }
    if (pc === ')') return endCapture(src, pattern, s, p, cap);
    if (pc === '$' && p + 1 === pattern.length) {
      return s === src.length ? s : null;
    }
    if (pc === ESCAPE && p + 1 < pattern.length) {
      const next = pattern[p + 1];
      if (next === 'b') return matchBalance(src, pattern, s, p + 2);
      if (next === 'f') {
        const ep = classEnd(pattern, p + 2);
        const previous = s > 0 ? src[s - 1] : '\0';
        const current = s < src.length ? src[s] : '\0';
        if (!matchClass(pattern, p + 2, ep, previous) && matchClass(pattern, p + 2, ep, current)) {
          p = ep;
          continue;
        }
        return null;
      }
      if (isClassLetter(next)) {
        const ep = classEnd(pattern, p);
        const matched = s < src.length && matchClass(pattern, p, ep, src[s]);
        const quantifier = pattern[ep];
        switch (quantifier) {
          case '?': {
            if (matched) {
              const result = doMatch(src, pattern, s + 1, ep + 1, cap);
              if (result !== null) return result;
            }
            p = ep + 1;
            continue;
          }
          case '+': return matched ? maxExpand(src, pattern, s + 1, p, ep, cap) : null;
          case '*': return maxExpand(src, pattern, s, p, ep, cap);
          case '-': return minExpand(src, pattern, s, p, ep, cap);
          default: {
            if (!matched) return null;
            s++;
            p = ep;
            continue;
          }
        }
      }
    }

    const ep = classEnd(pattern, p);
    const matched = s < src.length && matchClass(pattern, p, ep, src[s]);
    const quantifier = pattern[ep];
    switch (quantifier) {
      case '?': {
        if (matched) {
          const result = doMatch(src, pattern, s + 1, ep + 1, cap);
          if (result !== null) return result;
        }
        p = ep + 1;
        continue;
      }
      case '+': return matched ? maxExpand(src, pattern, s + 1, p, ep, cap) : null;
      case '*': return maxExpand(src, pattern, s, p, ep, cap);
      case '-': return minExpand(src, pattern, s, p, ep, cap);
      default: {
        if (!matched) return null;
        s++;
        p = ep;
        continue;
      }
    }
  }
}

function maxExpand(src, pattern, s, p, ep, cap) {
  let count = 0;
  while (s + count < src.length && matchClass(pattern, p, ep, src[s + count])) count++;
  while (count >= 0) {
    const snapshot = captureSnapshot(cap);
    const result = doMatch(src, pattern, s + count, ep + 1, cap);
    if (result !== null) return result;
    captureRestore(cap, snapshot);
    count--;
  }
  return null;
}

function minExpand(src, pattern, s, p, ep, cap) {
  while (true) {
    const snapshot = captureSnapshot(cap);
    const result = doMatch(src, pattern, s, ep + 1, cap);
    if (result !== null) return result;
    captureRestore(cap, snapshot);
    if (s < src.length && matchClass(pattern, p, ep, src[s])) s++;
    else return null;
  }
}

/** Снимок состояния захватов для отката при неудачном совпадении. */
function captureSnapshot(cap) {
  return cap.map((capture) => ({ ...capture }));
}

function captureRestore(cap, snapshot) {
  cap.length = 0;
  for (const capture of snapshot) cap.push(capture);
}

function startCapture(src, pattern, s, p, cap) {
  const snapshot = captureSnapshot(cap);
  cap.push({ start: s, len: -1 });
  const result = doMatch(src, pattern, s, p, cap);
  if (result === null) captureRestore(cap, snapshot);
  return result;
}

function endCapture(src, pattern, s, p, cap) {
  let level = cap.length - 1;
  while (level >= 0 && cap[level].len !== -1) level--;
  if (level < 0) fail('незакрытый шаблон: )');
  const snapshot = captureSnapshot(cap);
  cap[level].len = s - cap[level].start;
  const result = doMatch(src, pattern, s, p + 1, cap);
  if (result === null) captureRestore(cap, snapshot);
  return result;
}

function matchBalance(src, pattern, s, p) {
  if (p + 1 >= pattern.length) fail('неверный шаблон: %b');
  if (s >= src.length || src[s] !== pattern[p]) return null;
  const open = pattern[p];
  const close = pattern[p + 1];
  let depth = 1;
  let i = s + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === close) {
      depth--;
      if (depth === 0) return i + 1;
    } else if (ch === open) {
      depth++;
    }
    i++;
  }
  return null;
}

function captureValues(src, cap) {
  const values = [];
  for (const capture of cap) {
    if (capture.len === -1) values.push(null);
    else values.push(src.slice(capture.start, capture.start + capture.len));
  }
  return values;
}

/** `string.find` */
export function patternFind(src, pattern, init = 1) {
  const start = Math.max(0, Math.min(init - 1, src.length));
  const anchored = pattern.startsWith('^');
  let p = anchored ? 1 : 0;
  let s = start;
  while (true) {
    const cap = [];
    const end = doMatch(src, pattern, s, p, cap);
    if (end !== null) {
      const result = [s + 1, end];
      if (cap.length) result.push(...captureValues(src, cap));
      return result;
    }
    if (anchored || s >= src.length) break;
    s++;
  }
  return [null];
}

/** `string.match` */
export function patternMatch(src, pattern, init = 1) {
  const start = Math.max(0, Math.min(init - 1, src.length));
  const anchored = pattern.startsWith('^');
  const p = anchored ? 1 : 0;
  let s = start;
  while (true) {
    const cap = [];
    const end = doMatch(src, pattern, s, p, cap);
    if (end !== null) {
      if (cap.length) return captureValues(src, cap);
      return [src.slice(s, end)];
    }
    if (anchored || s >= src.length) break;
    s++;
  }
  return [null];
}

/** `string.gmatch` — возвращает итератор (индексы в порядке совпадений). */
export function patternGmatch(src, pattern) {
  let position = 0;
  return function* iterator() {
    while (position <= src.length) {
      const cap = [];
      const end = doMatch(src, pattern, position, 0, cap);
      if (end !== null) {
        const values = cap.length ? captureValues(src, cap) : [src.slice(position, end)];
        position = end > position ? end : position + 1;
        return values;
      }
      position++;
    }
    return [null];
  };
}

/**
 * `string.gsub`.
 * @param {(value:string, captures:string[])=>any} [replFunction] генератор-функция замены
 */
export function* patternGsub(src, pattern, replacement, maxCount = Infinity, replFunction = null) {
  const anchored = pattern.startsWith('^');
  const p = anchored ? 1 : 0;
  let result = '';
  let position = 0;
  let count = 0;

  while (count < maxCount) {
    const cap = [];
    const end = doMatch(src, pattern, position, p, cap);
    if (end !== null) {
      count++;
      const whole = src.slice(position, end);
      const captures = captureValues(src, cap);
      if (replFunction) {
        const values = yield* replFunction(whole, captures);
        const value = Array.isArray(values) ? values[0] : values;
        result += value === null || value === undefined ? whole : String(value);
      } else if (typeof replacement === 'string') {
        result += applyReplacement(replacement, whole, captures);
      } else if (replacement && Array.isArray(replacement)) {
        const value = replacement[Number(captures[0])];
        result += value === null || value === undefined ? whole : String(value);
      } else {
        result += whole;
      }
      if (end > position) {
        position = end;
      } else {
        if (position < src.length) result += src[position];
        position++;
      }
    } else {
      if (position < src.length) result += src[position];
      position++;
    }
    if (anchored) break;
    if (position > src.length) break;
  }
  if (position < src.length) result += src.slice(position);
  return [result, count];
}

function applyReplacement(template, whole, captures) {
  return template.replace(/%([%0-9])/g, (match, digit) => {
    if (digit === '%') return '%';
    if (digit === '0') return whole;
    const value = captures[Number(digit) - 1];
    return value === null || value === undefined ? '' : value;
  });
}

export { PatternError };
