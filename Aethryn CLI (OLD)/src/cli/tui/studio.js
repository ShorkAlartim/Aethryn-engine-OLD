import fs from 'node:fs';
import path from 'node:path';
import { CellGrid } from '../../engine/grid.js';
import { TerminalBackend } from '../../engine/terminal.js';
import { Engine } from '../../engine/engine.js';
import { findProjectRoot, projectManifest, findEntryFile } from '../utils.js';

/**
 * AETHRYN Studio — терминальная студия: дерево файлов, редактор кода,
 * инспектор сцены, журнал и запуск игры прямо в терминале.
 */

const HELP_LINES = [
  ['Tab', 'переключить панель (файлы / код / журнал)'],
  ['↑ ↓', 'навигация по списку или по строкам кода'],
  ['← →', 'движение курсора по строке'],
  ['Enter', 'новая строка / открыть файл'],
  ['Backspace', 'удалить символ'],
  ['Ctrl+S', 'сохранить файл'],
  ['Ctrl+R', 'запустить / остановить игру'],
  ['Ctrl+Q', 'выйти из студии'],
  ['PgUp / PgDn', 'прокрутка журнала'],
  ['F1', 'эта справка'],
];

const SYNTAX = {
  keyword: /\b(local|function|end|if|then|else|elseif|for|while|do|repeat|until|return|break|and|or|not|nil|true|false|in|goto)\b/g,
  string: /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g,
  number: /\b\d+(\.\d+)?\b/g,
  comment: /(--\[\[[\s\S]*?\]\]|--[^\n]*)/g,
};

const COLORS = {
  keyword: [120, 190, 255],
  string: [150, 220, 150],
  number: [255, 200, 120],
  comment: [120, 125, 145],
  plain: [215, 215, 230],
  accent: [255, 210, 110],
  dim: [130, 135, 155],
  error: [255, 110, 110],
  good: [120, 220, 140],
};

export class Studio {
  constructor(options = {}) {
    this.projectRoot = options.projectRoot ?? process.cwd();
    this.manifest = options.manifest ?? projectManifest(this.projectRoot);
    this.backend = options.backend ?? new TerminalBackend({
      onResize: (size) => this.resize(size.width, size.height),
    });
    this.grid = new CellGrid(80, 24);
    this.files = [];
    this.fileIndex = 0;
    this.buffer = [''];
    this.filePath = null;
    this.cursor = { line: 0, column: 0 };
    this.scroll = 0;
    this.logScroll = 0;
    this.focus = 'files';
    this.status = 'Готов к работе. F1 — справка.';
    this.showHelp = false;
    this.mode = 'studio';
    this.gameEngine = null;
    this.gamePromise = null;
    this.dirty = false;
    this.logs = [];
    this.running = false;
    this.timer = null;
  }

  // --- служебное -------------------------------------------------------------

  resize(width, height) {
    this.grid.resize(Math.max(40, width), Math.max(12, height));
  }

  scanFiles() {
    const roots = ['src', 'assets', 'test', 'tests'];
    const files = [];
    const walk = (directory, prefix) => {
      if (!fs.existsSync(directory)) return;
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const relative = path.join(prefix, entry.name);
        if (entry.isDirectory()) {
          files.push({ type: 'dir', name: entry.name, path: relative });
          walk(path.join(directory, entry.name), relative);
        } else {
          files.push({ type: 'file', name: entry.name, path: relative });
        }
      }
    };
    for (const root of roots) walk(path.join(this.projectRoot, root), root);
    const extra = ['project.aeth', 'README.md'];
    for (const file of extra) {
      if (fs.existsSync(path.join(this.projectRoot, file))) {
        files.unshift({ type: 'file', name: file, path: file });
      }
    }
    this.files = files;
    if (this.fileIndex >= files.length) this.fileIndex = Math.max(0, files.length - 1);
  }

  openFile(file) {
    if (!file || file.type !== 'file') return;
    const full = path.join(this.projectRoot, file.path);
    try {
      const content = fs.readFileSync(full, 'utf8');
      this.buffer = content.split(/\r?\n/);
      this.filePath = file.path;
      this.cursor = { line: 0, column: 0 };
      this.scroll = 0;
      this.dirty = false;
      this.status = `Открыт ${file.path}`;
    } catch (error) {
      this.status = `Не удалось открыть ${file.path}: ${error.message}`;
    }
  }

  saveFile() {
    if (!this.filePath) return;
    const full = path.join(this.projectRoot, this.filePath);
    try {
      fs.writeFileSync(full, this.buffer.join('\n'), 'utf8');
      this.dirty = false;
      this.status = `Сохранено: ${this.filePath}`;
    } catch (error) {
      this.status = `Ошибка сохранения: ${error.message}`;
    }
  }

  // --- редактор --------------------------------------------------------------

  insertText(text) {
    const line = this.buffer[this.cursor.line] ?? '';
    this.buffer[this.cursor.line] = line.slice(0, this.cursor.column) + text + line.slice(this.cursor.column);
    this.cursor.column += text.length;
    this.dirty = true;
  }

  newline() {
    const line = this.buffer[this.cursor.line] ?? '';
    const before = line.slice(0, this.cursor.column);
    const after = line.slice(this.cursor.column);
    this.buffer[this.cursor.line] = before;
    this.buffer.splice(this.cursor.line + 1, 0, after);
    this.cursor.line++;
    this.cursor.column = 0;
    this.dirty = true;
  }

  backspace() {
    if (this.cursor.column > 0) {
      const line = this.buffer[this.cursor.line] ?? '';
      this.buffer[this.cursor.line] = line.slice(0, this.cursor.column - 1) + line.slice(this.cursor.column);
      this.cursor.column--;
    } else if (this.cursor.line > 0) {
      const current = this.buffer[this.cursor.line] ?? '';
      const previous = this.buffer[this.cursor.line - 1] ?? '';
      this.buffer[this.cursor.line - 1] = previous + current;
      this.buffer.splice(this.cursor.line, 1);
      this.cursor.line--;
      this.cursor.column = previous.length;
    }
    this.dirty = true;
  }

  deleteForward() {
    const line = this.buffer[this.cursor.line] ?? '';
    if (this.cursor.column < line.length) {
      this.buffer[this.cursor.line] = line.slice(0, this.cursor.column) + line.slice(this.cursor.column + 1);
    } else if (this.cursor.line < this.buffer.length - 1) {
      this.buffer[this.cursor.line] = line + (this.buffer[this.cursor.line + 1] ?? '');
      this.buffer.splice(this.cursor.line + 1, 1);
    }
    this.dirty = true;
  }

  // --- клавиши ---------------------------------------------------------------

  handleKey = (key) => {
    if (this.mode === 'game') return;

    if (key.ctrl) {
      switch (key.name) {
        case 's':
          this.saveFile();
          return;
        case 'r':
          if (this.gameEngine) this.stopGame();
          else this.startGame();
          return;
        case 'q':
          this.quit();
          return;
        case 'c':
          this.quit();
          return;
        default:
          return;
      }
    }

    switch (key.name) {
      case 'tab':
        this.focus = this.focus === 'files' ? 'code' : this.focus === 'code' ? 'log' : 'files';
        return;
      case 'f1':
        this.showHelp = !this.showHelp;
        return;
      case 'up':
        this.moveVertical(-1);
        return;
      case 'down':
        this.moveVertical(1);
        return;
      case 'left':
        this.moveHorizontal(-1);
        return;
      case 'right':
        this.moveHorizontal(1);
        return;
      case 'pageup':
        this.logScroll = Math.max(0, this.logScroll - 5);
        return;
      case 'pagedown':
        this.logScroll += 5;
        return;
      case 'home':
        this.cursor.column = 0;
        return;
      case 'end':
        this.cursor.column = (this.buffer[this.cursor.line] ?? '').length;
        return;
      case 'enter':
        if (this.focus === 'files') {
          this.openFile(this.files[this.fileIndex]);
        } else {
          this.newline();
        }
        return;
      case 'backspace':
        if (this.focus === 'code') this.backspace();
        return;
      case 'delete':
        if (this.focus === 'code') this.deleteForward();
        return;
      case 'escape':
        this.showHelp = false;
        return;
      default:
        break;
    }

    if (this.focus === 'code' && key.raw && key.raw.length >= 1 && key.raw >= ' ') {
      this.insertText(key.raw);
    }
  };

  moveVertical(delta) {
    if (this.focus === 'files') {
      this.fileIndex = Math.max(0, Math.min(this.files.length - 1, this.fileIndex + delta));
    } else if (this.focus === 'code') {
      this.cursor.line = Math.max(0, Math.min(this.buffer.length - 1, this.cursor.line + delta));
      this.cursor.column = Math.min(this.cursor.column, (this.buffer[this.cursor.line] ?? '').length);
    } else {
      this.logScroll = Math.max(0, this.logScroll + delta);
    }
  }

  moveHorizontal(delta) {
    if (this.focus !== 'code') return;
    this.cursor.column += delta;
    const lineLength = (this.buffer[this.cursor.line] ?? '').length;
    if (this.cursor.column < 0) {
      if (this.cursor.line > 0) {
        this.cursor.line--;
        this.cursor.column = (this.buffer[this.cursor.line] ?? '').length;
      } else {
        this.cursor.column = 0;
      }
    }
    if (this.cursor.column > lineLength) this.cursor.column = lineLength;
  }

  // --- игра ------------------------------------------------------------------

  startGame() {
    const entry = findEntryFile(this.projectRoot, this.manifest);
    if (!entry) {
      this.status = 'Точка входа не найдена (нужен src/main.aeth)';
      return;
    }
    const engine = new Engine({
      projectRoot: this.projectRoot,
      title: String(this.manifest?.title ?? 'AETHRYN'),
      backend: this.backend,
      manageBackend: false,
      showHud: true,
    });
    this.gameEngine = engine;
    this.mode = 'game';
    this.status = 'Игра запущена. Esc — вернуться в студию.';
    this.backend.setKeyHandler((key) => engine.input.handleKey(key));
    this.gamePromise = engine.start(entry)
      .catch((error) => {
        this.status = `Ошибка игры: ${error?.message ?? error}`;
      })
      .finally(() => {
        this.mode = 'studio';
        this.gameEngine = null;
        this.backend.setKeyHandler(this.handleKey);
        this.status = 'Игра остановлена.';
      });
  }

  stopGame() {
    if (this.gameEngine) {
      this.gameEngine.stop();
      this.status = 'Игра остановлена.';
    }
  }

  quit() {
    if (this.gameEngine) this.gameEngine.stop();
    this.running = false;
    clearInterval(this.timer);
    this.backend.stop();
  }

  // --- отрисовка -------------------------------------------------------------

  draw() {
    if (this.mode === 'game') return;
    const grid = this.grid;
    grid.clear();

    const width = grid.width;
    const height = grid.height;
    const headerHeight = 1;
    const footerHeight = 1;
    const contentHeight = height - headerHeight - footerHeight;

    const filesWidth = Math.min(28, Math.max(18, Math.floor(width * 0.25)));
    const logWidth = Math.min(38, Math.max(22, Math.floor(width * 0.3)));
    const codeWidth = width - filesWidth - logWidth - 4;

    // заголовок
    const title = ` AETHRYN Studio `;
    const project = ` проект: ${path.basename(this.projectRoot)} `;
    grid.text(0, 0, title + project, COLORS.accent);
    grid.text(Math.max(0, width - 24), 0, `F1 помощь  Ctrl+Q выход `, COLORS.dim);

    // рамки панелей
    this.drawPanel(0, 1, filesWidth, contentHeight, 'ФАЙЛЫ');
    this.drawPanel(filesWidth + 1, 1, codeWidth, contentHeight, this.filePath ?? 'КОД');
    this.drawPanel(filesWidth + codeWidth + 2, 1, logWidth, contentHeight, 'СЦЕНА / ЖУРНАЛ');

    // файлы
    let y = 2;
    for (let i = 0; i < this.files.length && y < contentHeight; i++) {
      const file = this.files[i];
      const selected = i === this.fileIndex;
      const color = file.type === 'dir' ? COLORS.accent : selected ? COLORS.plain : COLORS.dim;
      const prefix = file.type === 'dir' ? '▾ ' : '  ';
      grid.text(2, y, `${prefix}${file.name}`.slice(0, filesWidth - 3), color);
      if (selected && this.focus === 'files') {
        grid.set(1, y, '▸', COLORS.accent);
      }
      y++;
    }

    // код
    this.drawCode(filesWidth + 2, 2, codeWidth - 1, contentHeight - 1);

    // журнал и сцена
    this.drawInspector(filesWidth + codeWidth + 3, 2, logWidth - 2, contentHeight - 1);

    // подвал
    const footer = ` ${this.dirty ? '● ' : ''}${this.status} `;
    grid.text(0, height - 1, footer.slice(0, width), COLORS.dim);

    if (this.showHelp) this.drawHelp();

    this.backend.render(grid);
  }

  drawPanel(x, y, width, height, title) {
    const grid = this.grid;
    grid.set(x, y, '┌', COLORS.dim);
    grid.set(x + width - 1, y, '┐', COLORS.dim);
    grid.text(x + 2, y, title.slice(0, Math.max(0, width - 4)), COLORS.accent);
    for (let row = y + 1; row < y + height - 1; row++) {
      grid.set(x, row, '│', COLORS.dim);
      grid.set(x + width - 1, row, '│', COLORS.dim);
    }
    grid.set(x, y + height - 1, '└', COLORS.dim);
    grid.set(x + width - 1, y + height - 1, '┘', COLORS.dim);
  }

  drawCode(x, y, width, height) {
    const grid = this.grid;
    const visible = Math.max(1, height);
    if (this.cursor.line < this.scroll) this.scroll = this.cursor.line;
    if (this.cursor.line >= this.scroll + visible) this.scroll = this.cursor.line - visible + 1;

    for (let i = 0; i < visible; i++) {
      const lineIndex = this.scroll + i;
      const line = this.buffer[lineIndex];
      if (line === undefined) continue;
      const row = y + i;
      const number = String(lineIndex + 1).padStart(4, ' ');
      grid.text(x, row, number, COLORS.dim);
      const active = lineIndex === this.cursor.line;
      this.drawHighlighted(x + 5, row, line, width - 5);
      if (active && this.focus === 'code') {
        grid.set(x + 5 + this.cursor.column, row, '▏', COLORS.accent);
      }
    }
  }

  drawHighlighted(x, y, line, width) {
    const segments = [];
    let index = 0;
    const matches = [];
    for (const [kind, pattern] of Object.entries(SYNTAX)) {
      pattern.lastIndex = 0;
      let match = pattern.exec(line);
      while (match) {
        matches.push({ kind, start: match.index, end: match.index + match[0].length });
        match = pattern.exec(line);
      }
      void index;
    }
    matches.sort((a, b) => a.start - b.start);

    let cursor = 0;
    for (const match of matches) {
      if (match.start < cursor) continue;
      if (match.start > cursor) {
        segments.push({ text: line.slice(cursor, match.start), color: COLORS.plain });
      }
      segments.push({ text: line.slice(match.start, match.end), color: COLORS[match.kind] ?? COLORS.plain });
      cursor = match.end;
    }
    if (cursor < line.length) segments.push({ text: line.slice(cursor), color: COLORS.plain });

    let offset = 0;
    for (const segment of segments) {
      if (offset >= width) break;
      const text = segment.text.slice(0, width - offset);
      this.grid.text(x + offset, y, text, segment.color);
      offset += text.length;
    }
  }

  drawInspector(x, y, width, height) {
    const grid = this.grid;
    let row = y;

    const engine = this.gameEngine;
    if (engine) {
      grid.text(x, row, `Игра: ${engine.scene.entities.size} сущностей`, COLORS.good);
      row++;
      grid.text(x, row, `FPS: ${engine.fps}   кадр: ${engine.frame}`, COLORS.dim);
      row++;
      row++;
      for (const entity of engine.scene.list().slice(0, 6)) {
        if (row >= y + height - 6) break;
        grid.text(x, row, `• ${entity.name} (${entity.x.toFixed(1)}, ${entity.y.toFixed(1)})`, COLORS.plain);
        row++;
      }
      row++;
    } else {
      grid.text(x, row, 'Игра не запущена (Ctrl+R)', COLORS.dim);
      row += 2;
    }

    const logs = engine ? engine.logs : this.logs;
    const visible = Math.max(1, y + height - row);
    const slice = logs.slice(Math.max(0, logs.length - visible - this.logScroll));
    let logRow = Math.max(row, y + height - slice.length);
    for (const entry of slice) {
      const color = entry.level === 'error' ? COLORS.error
        : entry.level === 'warn' ? COLORS.accent : COLORS.dim;
      grid.text(x, logRow, `[${entry.level}] ${entry.message}`.slice(0, width), color);
      logRow++;
    }
  }

  drawHelp() {
    const grid = this.grid;
    const width = Math.min(64, grid.width - 4);
    const height = Math.min(HELP_LINES.length + 6, grid.height - 2);
    const x = Math.floor((grid.width - width) / 2);
    const y = Math.floor((grid.height - height) / 2);

    for (let row = y; row < y + height; row++) {
      for (let column = x; column < x + width; column++) {
        grid.set(column, row, ' ', null, Infinity, [24, 26, 40]);
      }
    }
    grid.set(x, y, '┌', COLORS.accent);
    grid.set(x + width - 1, y, '┐', COLORS.accent);
    grid.set(x, y + height - 1, '└', COLORS.accent);
    grid.set(x + width - 1, y + height - 1, '┘', COLORS.accent);
    grid.text(x + 2, y, ' Справка AETHRYN Studio ', COLORS.accent);
    HELP_LINES.forEach(([key, description], index) => {
      const row = y + 2 + index;
      if (row >= y + height - 1) return;
      grid.text(x + 3, row, key.padEnd(12), COLORS.accent);
      grid.text(x + 16, row, description, COLORS.plain);
    });
  }

  // --- основной цикл ---------------------------------------------------------

  async start() {
    this.running = true;
    this.logs = [];
    this.scanFiles();

    const size = this.backend.getSize();
    this.resize(size.width, size.height);

    this.backend.start();
    this.backend.setKeyHandler(this.handleKey);

    // открыть точку входа
    const entry = findEntryFile(this.projectRoot, this.manifest);
    if (entry) {
      const relative = path.relative(this.projectRoot, entry);
      const index = this.files.findIndex((file) => file.path === relative);
      if (index !== -1) {
        this.fileIndex = index;
        this.openFile(this.files[index]);
      }
    }

    this.timer = setInterval(() => this.draw(), 120);
    this.draw();

    await new Promise((resolve) => {
      const check = setInterval(() => {
        if (!this.running) {
          clearInterval(check);
          resolve();
        }
      }, 100);
    });
  }
}

export async function run({ flags, cwd }) {
  const projectRoot = flags.project
    ? path.resolve(cwd, String(flags.project))
    : (findProjectRoot(cwd) ?? cwd);

  if (!process.stdout.isTTY) {
    process.stderr.write('\x1b[31m✖\x1b[0m студия требует интерактивный терминал (TTY)\n');
    process.exitCode = 1;
    return;
  }

  const studio = new Studio({ projectRoot });
  await studio.start();
}
