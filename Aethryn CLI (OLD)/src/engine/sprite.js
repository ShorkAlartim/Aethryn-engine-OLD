import fs from 'node:fs';
import path from 'node:path';

/**
 * Спрайты AETHRYN — ASCII-арт.
 *
 * Формат файла `.spr`:
 *   # комментарий             -- строка-комментарий (символ '#' + пробел)
 *   // комментарий            -- тоже комментарий
 *   color X = #ff3366     -- цвет символа
 *   palette default = #ffffff
 *   .Xo.                  -- строка спрайта (символы '.' и ' ' прозрачные)
 *
 * Символ '#' может использоваться в самом арте: комментарием считается
 * только строка, у которой после '#' идёт пробел или ничего.
 *
 * Спрайт также можно собрать из строк прямо в скрипте:
 *   aeth.sprite.create{ rows = { "..#..", ".###." }, palette = { ["#"] = "#ff0" } }
 */

const DEFAULT_PALETTE = [
  '#ffffff', '#ff5f5f', '#5fff87', '#5fd7ff', '#ffd75f', '#ff87ff', '#87d7ff', '#d7d7d7',
];

export function parseSprite(source, options = {}) {
  const palette = new Map();
  const rows = [];

  const lines = source.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    const trimmed = line.trim();

    if (/^\s*color\s+(\S+)\s*=\s*(\S+)/i.test(trimmed)) {
      const match = /^\s*color\s+(\S+)\s*=\s*(\S+)/i.exec(trimmed);
      if (match) palette.set(match[1][0], parseHexColor(match[2]));
      continue;
    }
    if (/^\s*palette\s+(\S+)\s*=\s*(\S+)/i.test(trimmed)) {
      const match = /^\s*palette\s+(\S+)\s*=\s*(\S+)/i.exec(trimmed);
      if (match) palette.set(match[1], parseHexColor(match[2]));
      continue;
    }
    if (trimmed === '') continue;
    // комментарий: «# » или «//» (символ «#» в арте остаётся рисунком)
    if (trimmed.startsWith('//')) continue;
    if (trimmed.startsWith('#') && (trimmed.length === 1 || /\s/.test(trimmed[1]))) continue;

    const cells = [];
    for (const character of line) {
      const transparent = character === '.' || character === ' ';
      cells.push({
        ch: transparent ? ' ' : character,
        color: transparent ? null : palette.get(character) ?? defaultColor(character, palette),
        transparent,
      });
    }
    rows.push(cells);
  }

  if (!rows.length) rows.push([]);

  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  for (const row of rows) {
    while (row.length < width) row.push({ ch: ' ', color: null, transparent: true });
  }

  return {
    rows,
    width,
    height: rows.length,
    name: options.name ?? 'sprite',
  };
}

function defaultColor(character, palette) {
  if (palette.has(character)) return palette.get(character);
  let hash = 0;
  for (let i = 0; i < character.length; i++) hash = (hash * 31 + character.charCodeAt(i)) >>> 0;
  return parseHexColor(DEFAULT_PALETTE[hash % DEFAULT_PALETTE.length]);
}

export function parseHexColor(value) {
  if (Array.isArray(value)) return value;
  const text = String(value ?? '#ffffff').trim();
  if (text.startsWith('#')) {
    const hex = text.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
      ];
    }
    if (hex.length >= 6) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
      ];
    }
  }
  const named = {
    white: '#ffffff', black: '#000000', red: '#ff0000', green: '#00ff00',
    blue: '#0000ff', yellow: '#ffff00', cyan: '#00ffff', magenta: '#ff00ff',
    gray: '#808080', grey: '#808080', orange: '#ffa500', purple: '#800080',
  };
  if (named[text.toLowerCase()]) return parseHexColor(named[text.toLowerCase()]);
  return [255, 255, 255];
}

export function loadSpriteFile(filePath, options = {}) {
  const source = fs.readFileSync(filePath, 'utf8');
  return parseSprite(source, { ...options, name: options.name ?? path.basename(filePath) });
}
