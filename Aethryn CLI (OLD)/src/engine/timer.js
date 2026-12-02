/**
 * Таймеры AETHRYN: отложенные и повторяющиеся вызовы.
 */

export class TimerManager {
  constructor() {
    this.timers = new Map();
    this.nextId = 1;
  }

  after(delay, callback) {
    const id = this.nextId++;
    this.timers.set(id, { id, delay: Math.max(0, delay), elapsed: 0, callback, repeat: false });
    return id;
  }

  every(delay, callback) {
    const id = this.nextId++;
    this.timers.set(id, { id, delay: Math.max(0.0001, delay), elapsed: 0, callback, repeat: true });
    return id;
  }

  cancel(id) {
    return this.timers.delete(id);
  }

  clear() {
    this.timers.clear();
  }

  update(delta) {
    const due = [];
    for (const timer of [...this.timers.values()]) {
      timer.elapsed += delta;
      if (timer.elapsed >= timer.delay) {
        timer.elapsed -= timer.delay;
        due.push(timer);
        if (!timer.repeat) this.timers.delete(timer.id);
      }
    }
    return due.map((timer) => timer.callback);
  }
}
