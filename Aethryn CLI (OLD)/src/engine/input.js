/**
 * Состояние ввода AETHRYN.
 *
 * Терминал в raw-режиме не сообщает об отпускании клавиш, поэтому движок
 * восстанавливает «удержание» по потоку авто-повторов:
 *
 *   • первое повторение приходит через задержку терминала (обычно ~500 мс),
 *     поэтому сразу после нажатия клавиша живёт заметно дольше обычного;
 *   • дальше повторы идут часто (15–60 мс), и пауза в ~150 мс означает,
 *     что клавишу отпустили.
 *
 * Каждая клавиша отслеживается независимо, поэтому можно удерживать
 * несколько клавиш одновременно: вперёд + в сторону + поворот.
 */

const DEFAULT_REPEAT_DELAY = 500; // мс: типичная задержка первого авто-повтора
const MIN_REPEAT_DELAY = 200;
const MAX_REPEAT_DELAY = 1500;
const RELEASE_MARGIN = 120; // мс: запас на «клавиша отпущена»
const REPEAT_TIMEOUT = 150; // мс: минимум ожидания следующего повтора
const REPEAT_FAST = 80; // мс: промежуток меньше — точно авто-повтор
const MAX_REPEAT_INTERVAL = 400; // мс: больше — это не авто-повтор
const STALE_KEY_MS = 2000; // мс: когда забывать неактивные клавиши

const ACTION_ALIASES = {
  left: ['left', 'a'],
  right: ['right', 'd'],
  up: ['up', 'w'],
  down: ['down', 's'],
  space: ['space'],
  enter: ['enter'],
  escape: ['escape'],
  shift: ['shift'],
  jump: ['space', 'up', 'w'],
  fire: ['space', 'enter'],
  // точечные действия (не смешиваются с WASD)
  turn_left: ['left'],
  turn_right: ['right'],
  look_up: ['up'],
  look_down: ['down'],
  strafe_left: ['a'],
  strafe_right: ['d'],
  forward: ['w'],
  backward: ['s'],
};

export class InputState {
  constructor() {
    /** @type {Map<string, {down: boolean, first: number, last: number, repeats: number, interval: number|null, lastGap: number|null}>} */
    this.keys = new Map();
    this.pressed = new Set();
    this.released = new Set();
    this.queue = [];
    this.now = Date.now();
    /** Задержка первого авто-повтора терминала (узнаётся по ходу игры). */
    this.repeatDelay = DEFAULT_REPEAT_DELAY;
    /** Интервал между авто-повторами (узнаётся по ходу игры). */
    this.repeatInterval = 60;
  }

  /**
   * Клавиша или событие из терминала.
   * @param {object} key событие клавиатуры
   * @param {number} at время события (мс) — по умолчанию системное
   */
  handleKey = (key, at = Date.now()) => {
    if (!key || key.name === 'unknown') return;
    this.queue.push({ ...key, at });
  };

  /** Перенос событий в состояние кадра. */
  beginFrame(now = Date.now()) {
    this.now = now;
    this.pressed.clear();
    this.released.clear();

    for (const event of this.queue) {
      this.applyEvent(event);
    }
    this.queue.length = 0;

    // клавиши, которые перестали повторяться, считаются отпущенными
    for (const [name, record] of this.keys) {
      if (!record.down) continue;
      if (now - record.last > this.timeoutFor(record)) {
        record.down = false;
        this.released.add(name);
      }
    }

    // чистим устаревшие записи
    for (const [name, record] of [...this.keys]) {
      if (!record.down && now - record.last > STALE_KEY_MS) this.keys.delete(name);
    }
  }

  /**
   * Обработать одно событие клавиатуры.
   *
   * Событие для уже нажатой клавиши — это авто-повтор (или быстрый
   * повторный набор того же ключа). Событие для не нажатой — новое нажатие.
   */
  applyEvent(event) {
    const name = event.ctrl ? `ctrl+${event.name}` : event.name;

    // Shift виден только в кодировке символа — считаем его нажатым,
    // пока терминал присылает события с этим модификатором.
    if (event.shift && !event.ctrl) this.touch('shift', event.at);

    const record = this.keys.get(name);
    if (record && record.down) {
      const gap = event.at - record.last;
      if (this.isRepeat(record, gap)) {
        this.markRepeat(record, gap, event.at);
        return;
      }
      // тот же ключ нажат снова — считаем это новым нажатием
      this.pressed.add(name);
      record.first = event.at;
      record.last = event.at;
      record.repeats = 0;
      record.lastGap = gap > 0 && gap <= MAX_REPEAT_INTERVAL ? gap : null;
      return;
    }

    this.pressed.add(name);
    this.keys.set(name, {
      down: true,
      first: event.at,
      last: event.at,
      repeats: 0,
      interval: record?.interval ?? null,
      lastGap: null,
    });
  }

  /** Обновить время последнего события клавиши (без «нажатия»). */
  touch(name, at) {
    const record = this.keys.get(name);
    if (record) {
      record.last = at;
      record.repeats++;
      return;
    }
    this.keys.set(name, {
      down: true, first: at, last: at, repeats: 1, interval: null, lastGap: null,
    });
  }

  /**
   * Похоже ли это событие на авто-повтор?
   *
   * Первый повтор приходит через задержку терминала (~500 мс) — отличить
   * его от повторного нажатия можно только по времени: настоящий повторный
   * набор обычно быстрее. Дальше ориентируемся на измеренный интервал.
   */
  isRepeat(record, gap) {
    // одинаковый ритм событий — однозначно авто-повтор
    if (record.lastGap !== null && Math.abs(gap - record.lastGap) < 30) return true;
    // человек не успевает нажать одну клавишу дважды быстрее 80 мс
    if (gap < REPEAT_FAST) return true;
    // первый авто-повтор: терминал ждёт перед началом повторов
    if (record.repeats === 0) {
      return gap >= Math.max(REPEAT_FAST, this.repeatDelay * 0.5);
    }
    const interval = record.interval ?? this.repeatInterval;
    return gap <= Math.max(MAX_REPEAT_INTERVAL, interval * 2.5);
  }

  /** Зафиксировать авто-повтор и уточнить параметры терминала. */
  markRepeat(record, gap, at) {
    if (record.repeats === 0) {
      const delay = at - record.first;
      if (delay >= MIN_REPEAT_DELAY) {
        this.repeatDelay = Math.min(
          MAX_REPEAT_DELAY,
          Math.max(MIN_REPEAT_DELAY, Math.round(this.repeatDelay * 0.6 + delay * 0.4)),
        );
      }
    } else if (gap > 0 && gap <= MAX_REPEAT_INTERVAL) {
      const interval = record.interval
        ? Math.round(record.interval * 0.6 + gap * 0.4)
        : gap;
      record.interval = interval;
      this.repeatInterval = Math.round(this.repeatInterval * 0.6 + interval * 0.4);
    }
    record.repeats++;
    record.last = at;
    if (gap > 0 && gap <= MAX_REPEAT_INTERVAL) record.lastGap = gap;
  }

  /** Сколько ждать следующего события, прежде чем считать клавишу отпущенной. */
  timeoutFor(record) {
    if (record.repeats > 0) {
      const interval = record.interval ?? this.repeatInterval;
      return Math.max(REPEAT_TIMEOUT, interval * 3);
    }
    return this.repeatDelay + RELEASE_MARGIN;
  }

  isDown(action) {
    const now = this.now ?? Date.now();
    const aliases = ACTION_ALIASES[action] ?? [action];
    return aliases.some((alias) => {
      const record = this.keys.get(alias);
      if (!record || !record.down) return false;
      return now - record.last <= this.timeoutFor(record);
    });
  }

  wasPressed(action) {
    const aliases = ACTION_ALIASES[action] ?? [action];
    return aliases.some((alias) => this.pressed.has(alias));
  }

  wasReleased(action) {
    const aliases = ACTION_ALIASES[action] ?? [action];
    return aliases.some((alias) => this.released.has(alias));
  }

  /** -1..1 по горизонтали/вертикали. */
  axis(name) {
    const horizontal = Number(this.isDown('right')) - Number(this.isDown('left'));
    const vertical = Number(this.isDown('down')) - Number(this.isDown('up'));
    if (name === 'horizontal') return horizontal;
    if (name === 'vertical') return vertical;
    return 0;
  }

  /** Список сейчас нажатых клавиш (для отладки и HUD). */
  downKeys() {
    const now = this.now ?? Date.now();
    const result = [];
    for (const [name, record] of this.keys) {
      if (record.down && now - record.last <= this.timeoutFor(record)) result.push(name);
    }
    return result;
  }

  clear() {
    this.keys.clear();
    this.pressed.clear();
    this.released.clear();
    this.queue.length = 0;
    this.repeatDelay = DEFAULT_REPEAT_DELAY;
    this.repeatInterval = 60;
  }
}
