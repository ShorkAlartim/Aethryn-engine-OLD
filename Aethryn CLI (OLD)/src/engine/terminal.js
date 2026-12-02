/**
 * Терминальный бэкенд AETHRYN: вывод кадра в терминал + ввод клавиш.
 * Работает в «альтернативном экране», чтобы не портить вывод пользователя.
 */

const ESC = '\x1b';

export const KEY_NAMES = {
  '\r': 'enter',
  '\n': 'enter',
  '\t': 'tab',
  '\x7f': 'backspace',
  '\x08': 'backspace',
  '\x1b': 'escape',
  ' ': 'space',
};

export class TerminalBackend {
  constructor(options = {}) {
    this.stdout = options.stdout ?? process.stdout;
    this.stdin = options.stdin ?? process.stdin;
    this.started = false;
    this.keyHandler = null;
    this.buffer = '';
    this.onResize = options.onResize ?? null;
    this.resizeHandler = () => {
      if (this.onResize) this.onResize(this.getSize());
    };
  }

  get isInteractive() {
    return Boolean(this.stdout.isTTY);
  }

  getSize() {
    return {
      width: Math.max(20, this.stdout.columns || 80),
      height: Math.max(10, this.stdout.rows || 24),
    };
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.stdout.write(`${ESC}[?1049h`); // альтернативный экран
    this.stdout.write(`${ESC}[?25l`); // скрыть курсор
    this.stdout.write(`${ESC}[2J`); // очистить
    if (this.stdin.isTTY) this.stdin.setRawMode(true);
    this.stdin.resume();
    this.stdin.setEncoding('utf8');
    this.stdin.on('data', this.handleData);
    this.stdout.on('resize', this.resizeHandler);
  }

  stop() {
    if (!this.started) return;
    this.started = false;
    this.stdin.off('data', this.handleData);
    this.stdout.off('resize', this.resizeHandler);
    if (this.stdin.isTTY) this.stdin.setRawMode(false);
    this.stdin.pause();
    this.stdout.write(`${ESC}[?25h`); // показать курсор
    this.stdout.write(`${ESC}[?1049l`); // выход из альтернативного экрана
  }

  /** Вывод одного кадра. */
  render(grid) {
    const lines = [];
    let currentColor = null;
    let currentBg = null;
    let line = '';

    const flushStyles = () => {
      if (currentColor !== null) {
        line += `${ESC}[39m`;
        currentColor = null;
      }
      if (currentBg !== null) {
        line += `${ESC}[49m`;
        currentBg = null;
      }
    };

    for (let y = 0; y < grid.height; y++) {
      line = '';
      for (let x = 0; x < grid.width; x++) {
        const cell = grid.cells[y * grid.width + x];
        const fgKey = cell.fg ? cell.fg.join(',') : null;
        const bgKey = cell.bg ? cell.bg.join(',') : null;
        if (fgKey !== currentColor) {
          flushStyles();
          if (cell.fg) {
            line += `${ESC}[38;2;${cell.fg[0]};${cell.fg[1]};${cell.fg[2]}m`;
            currentColor = fgKey;
          }
        }
        if (bgKey !== currentBg) {
          if (currentBg !== null) line += `${ESC}[49m`;
          if (cell.bg) {
            line += `${ESC}[48;2;${cell.bg[0]};${cell.bg[1]};${cell.bg[2]}m`;
            currentBg = bgKey;
          }
        }
        line += cell.ch ?? ' ';
      }
      flushStyles();
      lines.push(line);
    }
    this.stdout.write(`${ESC}[H${lines.join('\n')}`);
  }

  /** Прямой вывод текста (HUD, сообщения). */
  write(text) {
    this.stdout.write(text);
  }

  setKeyHandler(handler) {
    this.keyHandler = handler;
  }

  handleData = (chunk) => {
    this.buffer += chunk;
    while (this.buffer.length > 0) {
      const key = this.decodeKey();
      if (!key) break;
      if (this.keyHandler) this.keyHandler(key);
    }
  };

  decodeKey() {
    const buffer = this.buffer;
    if (buffer.length === 0) return null;

    if (buffer[0] === ESC) {
      // escape-последовательности
      if (buffer.length === 1) {
        this.buffer = '';
        return { name: 'escape', code: 'escape', ctrl: false, shift: false, raw: buffer };
      }
      const match = /^\x1b\[(A|B|C|D|H|F|\d+~|O?P?)/.exec(buffer);
      if (match) {
        this.buffer = buffer.slice(match[0].length);
        const sequence = match[1];
        const map = {
          A: 'up', B: 'down', C: 'right', D: 'left', H: 'home', F: 'end',
          '1~': 'home', '2~': 'insert', '3~': 'delete', '4~': 'end',
          '5~': 'pageup', '6~': 'pagedown', '11~': 'f1', '12~': 'f2',
          '13~': 'f3', '14~': 'f4', '15~': 'f5', '17~': 'f6', '18~': 'f7',
          '19~': 'f8', '20~': 'f9', '21~': 'f10', '23~': 'f11', '24~': 'f12',
          OP: 'f1', OQ: 'f2', OR: 'f3', OS: 'f4',
        };
        return {
          name: map[sequence] ?? 'unknown',
          code: sequence,
          ctrl: false,
          shift: false,
          raw: match[0],
        };
      }
      // неизвестная последовательность — пропускаем
      this.buffer = buffer.slice(1);
      return { name: 'escape', code: 'escape', ctrl: false, shift: false, raw: ESC };
    }

    const code = buffer.codePointAt(0);
    const char = String.fromCodePoint(code);
    this.buffer = buffer.slice(char.length);

    if (KEY_NAMES[char]) {
      return { name: KEY_NAMES[char], code: char, ctrl: false, shift: false, raw: char };
    }
    if (code < 32) {
      const letter = String.fromCharCode(code + 96);
      return {
        name: letter,
        code: char,
        ctrl: true,
        shift: false,
        raw: char,
      };
    }
    if (code === 127) {
      return { name: 'backspace', code: char, ctrl: false, shift: false, raw: char };
    }
    return {
      name: char.toLowerCase(),
      code: char,
      ctrl: false,
      shift: char !== char.toLowerCase(),
      raw: char,
    };
  };
}
