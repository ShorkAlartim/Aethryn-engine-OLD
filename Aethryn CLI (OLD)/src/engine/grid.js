/**
 * Сетка символов — «холст» AETHRYN в терминале.
 * Каждая ячейка хранит символ, цвет текста, цвет фона и глубину (для 3D).
 */

export class CellGrid {
  constructor(width = 80, height = 24) {
    this.resize(width, height);
  }

  resize(width, height) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.cells = new Array(this.width * this.height);
    for (let i = 0; i < this.cells.length; i++) {
      this.cells[i] = { ch: ' ', fg: null, bg: null, depth: Infinity };
    }
  }

  clear() {
    for (const cell of this.cells) {
      cell.ch = ' ';
      cell.fg = null;
      cell.bg = null;
      cell.depth = Infinity;
    }
  }

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  get(x, y) {
    if (!this.inBounds(x, y)) return null;
    return this.cells[y * this.width + x];
  }

  /**
   * @param {number} x
   * @param {number} y
   * @param {string} ch
   * @param {[number,number,number]|null} fg
   * @param {number} [depth]
   * @param {[number,number,number]|null} [bg]
   */
  set(x, y, ch, fg = null, depth = Infinity, bg = null) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (!this.inBounds(x, y)) return;
    const cell = this.cells[y * this.width + x];
    if (depth > cell.depth) return;
    cell.ch = ch;
    cell.fg = fg;
    if (bg !== null) cell.bg = bg;
    cell.depth = depth;
  }

  /** Текст без переносов; лишние символы обрезаются. */
  text(x, y, value, fg = null, depth = Infinity) {
    const text = String(value ?? '');
    for (let i = 0; i < text.length; i++) {
      this.set(x + i, y, text[i], fg, depth);
    }
  }

  /** Заливка прямоугольника символом. */
  rect(x, y, width, height, ch = ' ', fg = null) {
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        this.set(x + column, y + row, ch, fg);
      }
    }
  }
}
