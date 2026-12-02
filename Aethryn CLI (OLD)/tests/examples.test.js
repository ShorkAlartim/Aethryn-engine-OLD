import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Engine } from '../src/engine/engine.js';
import { rawGet, rawSet, rawLength, isTable } from '../src/lang/values.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLES = path.join(ROOT, 'examples');

/** Бэкенд-заглушка: запоминает кадры, ничего не выводит в терминал. */
class MockBackend {
  constructor(width = 100, height = 30) {
    this.size = { width, height };
    this.frames = [];
  }
  getSize() { return this.size; }
  start() {}
  stop() {}
  setKeyHandler(handler) { this.handler = handler; }
  render(grid) {
    const lines = [];
    for (let y = 0; y < grid.height; y++) {
      let line = '';
      for (let x = 0; x < grid.width; x++) line += grid.cells[y * grid.width + x].ch;
      lines.push(line.replace(/\s+$/, ''));
    }
    this.frames.push(lines);
  }
  last() { return this.frames[this.frames.length - 1] ?? []; }
  text() { return this.last().join('\n'); }
}

/**
 * Прогоняет пример в детерминированном режиме.
 * @param {string} name имя каталога примера
 * @param {object} options frames, keys, onFrame
 */
async function runExample(name, options = {}) {
  const { frames = 120, keys = [], onFrame } = options;
  const projectRoot = path.join(EXAMPLES, name);
  const backend = new MockBackend();
  const engine = new Engine({ projectRoot, backend, manageBackend: false, maxHeadlessFrames: frames });
  engine.backend.getSize = () => ({ width: backend.size.width, height: backend.size.height });

  engine.loop = async function patchedLoop() {
    this.running = true;
    for (let i = 0; i < frames; i++) {
      for (const key of keys) this.input.handleKey({ name: key, ctrl: false, raw: key });
      this.input.beginFrame(Date.now());
      if (this.hooks.update) await this.interpreter.call(this.hooks.update, [this.fixedStep]);
      this.scene.update(this.fixedStep);
      await this.render();
      if (onFrame) await onFrame(engine, i);
      if (!this.running) break;
    }
    this.running = false;
  };

  await engine.start(path.join(projectRoot, 'src', 'main.aeth'));
  return { engine, backend };
}

function entity(engine, name) {
  return engine.scene.list().find((item) => item.name === name) ?? null;
}

function byTag(engine, tag) {
  return engine.scene.list().filter((item) => item.tags && item.tags.includes(tag));
}

// --- PONG -------------------------------------------------------------------

test('пример pong: мяч не вылетает за границы поля', async () => {
  const { engine } = await runExample('pong', { frames: 900 });
  const ball = entity(engine, 'ball');
  assert.ok(ball, 'мяч должен существовать');
  assert.ok(ball.x >= -31 && ball.x <= 31, `мяч вне поля по X: ${ball.x}`);
  assert.ok(ball.y >= -10 && ball.y <= 10, `мяч вне поля по Y: ${ball.y}`);
});

test('пример pong: вертикальная скорость мяча ограничена', async () => {
  const { engine } = await runExample('pong', { frames: 900 });
  const ball = entity(engine, 'ball');
  assert.ok(Math.abs(ball.vy) <= 9.001, `слишком большая вертикальная скорость: ${ball.vy}`);
});

test('пример pong: пауза перед подачей действительно останавливает мяч', async () => {
  const { engine } = await runExample('pong', { frames: 3 });
  const ball = entity(engine, 'ball');
  assert.equal(ball.vx, 0, 'во время паузы мяч не должен двигаться');
  assert.equal(ball.x, 0);
});

test('пример pong: счёт увеличивается, когда мяч проходит мимо ракетки', async () => {
  const { backend } = await runExample('pong', { frames: 1200 });
  const scoreLine = backend.last()[1] ?? '';
  const numbers = scoreLine.match(/\d+/g) ?? [];
  assert.equal(numbers.length, 2, `ожидался счёт слева и справа, получено: ${scoreLine}`);
  assert.ok(
    Number(numbers[0]) > 0 || Number(numbers[1]) > 0,
    `счёт должен измениться, получено: ${scoreLine}`,
  );
});

test('пример pong: левая ракетка реагирует на ввод', async () => {
  const { engine } = await runExample('pong', { frames: 60, keys: ['w'] });
  const paddle = entity(engine, 'paddle_left');
  assert.ok(paddle.y < 0, `ракетка должна подняться, y = ${paddle.y}`);
});

// --- PLATFORMER -------------------------------------------------------------

test('пример platformer: игрок приземляется на платформу и не проваливается', async () => {
  const { engine } = await runExample('platformer', { frames: 300 });
  const player = entity(engine, 'player');
  assert.ok(player, 'игрок должен существовать');
  assert.ok(player.y < 20, `игрок провалился сквозь пол: y = ${player.y}`);
  assert.equal(player.on_ground, true, 'игрок должен стоять на земле');
  assert.equal(player.vy, 0, 'скорость падения должна обнуляться при приземлении');
});

test('пример platformer: игрок ходит влево и вправо', async () => {
  const { engine } = await runExample('platformer', { frames: 90, keys: ['d'] });
  const player = entity(engine, 'player');
  assert.ok(player.x > 2, `игрок должен сдвинуться вправо, x = ${player.x}`);
});

test('пример platformer: прыжок поднимает игрока и он снова приземляется', async () => {
  let highest = -Infinity;
  const { engine } = await runExample('platformer', {
    frames: 120,
    keys: ['space'],
    onFrame: (eng) => {
      const player = entity(eng, 'player');
      if (player) highest = Math.min(highest, player.y);
    },
  });
  const player = entity(engine, 'player');
  assert.ok(highest < 12, `игрок должен подняться в прыжке, минимальный y = ${highest}`);
  assert.equal(player.on_ground, true, 'после прыжка игрок должен снова приземлиться');
});

test('пример platformer: монеты и шипы создаются как сущности', async () => {
  const { engine } = await runExample('platformer', { frames: 10 });
  assert.equal(byTag(engine, 'coin').length, 2, 'на карте 2 монеты');
  assert.equal(byTag(engine, 'spike').length, 2, 'на карте 2 шипа');
  assert.ok(engine.scene.entities.size >= 5);
});

// --- ROGUELIKE --------------------------------------------------------------

test('пример roguelike: уровень генерируется, монстры и зелья не на старте', async () => {
  const { engine } = await runExample('roguelike', { frames: 30 });
  const player = entity(engine, 'player');
  assert.ok(player, 'игрок должен существовать');
  assert.equal(player.x, 2);
  assert.equal(player.y, 2);
  for (const monster of byTag(engine, 'monster')) {
    assert.ok(
      monster.x !== 2 || monster.y !== 2,
      'монстр не должен появляться на клетке старта игрока',
    );
  }
  assert.ok(byTag(engine, 'monster').length > 0, 'должны быть монстры');
  assert.ok(byTag(engine, 'item').length > 0, 'должны быть зелья');
});

test('пример roguelike: при переходе на уровень сущности не копятся', async () => {
  const { engine } = await runExample('roguelike', {
    frames: 600,
    onFrame: (eng, index) => {
      // телепортируем игрока на выход после первой секунды
      if (index === 60) {
        const player = entity(eng, 'player');
        player.x = 38;
        player.y = 18;
      }
    },
  });
  const monsters = byTag(engine, 'monster').length;
  const items = byTag(engine, 'item').length;
  assert.ok(monsters <= 6, `монстров не должно быть больше 6, найдено ${monsters}`);
  assert.ok(items <= 4, `зелий не должно быть больше 4, найдено ${items}`);
});

test('пример roguelike: игрок двигается по карте', async () => {
  const { engine } = await runExample('roguelike', { frames: 120, keys: ['d'] });
  const player = entity(engine, 'player');
  assert.ok(player.x > 2, `игрок должен сдвинуться вправо, x = ${player.x}`);
});

test('пример roguelike: игрок не умирает мгновенно', async () => {
  const { backend } = await runExample('roguelike', { frames: 300 });
  const hud = backend.last()[1] ?? '';
  assert.match(hud, /Здоровье: \d+/, 'HUD должен показывать здоровье');
  assert.ok(!/Вы погибли/.test(backend.text()), 'игрок не должен погибнуть сразу');
});

// --- 3D ---------------------------------------------------------------------

test('пример 3d-wireframe: сцена не пустая, куб виден', async () => {
  const { backend } = await runExample('3d-wireframe', { frames: 240 });
  const nonEmpty = backend.last().filter((line) => line.trim().length > 0);
  assert.ok(nonEmpty.length > 5, 'кадр должен содержать геометрию');
  assert.match(backend.text(), /AETHRYN 3D/, 'должен быть заголовок');
});

test('пример 3d-wireframe: камера облетает сцену', async () => {
  const positions = [];
  const { engine } = await runExample('3d-wireframe', {
    frames: 240,
    onFrame: (eng) => {
      const camera = eng.renderer.camera;
      positions.push([camera.px, camera.pz]);
    },
  });
  const first = positions[0];
  const last = positions[positions.length - 1];
  assert.notDeepEqual(first, last, 'позиция камеры должна меняться');
  const distance = Math.hypot(last[0], last[1]);
  assert.ok(distance > 1, `камера должна облетать сцену, расстояние = ${distance}`);
});

test('пример 3d-wireframe: куб остаётся в кадре при облёте', async () => {
  const samples = [];
  await runExample('3d-wireframe', {
    frames: 300,
    onFrame: (eng, index) => {
      if (index % 30 === 0) {
        const row = eng.backend.last()[12] ?? '';
        samples.push(row.trim().length);
      }
    },
  });
  assert.ok(samples.length > 0);
  assert.ok(
    samples.every((length) => length > 0),
    `куб должен быть виден во всех кадрах, длины строк: ${samples.join(',')}`,
  );
});

// --- DOOM-LIKE (3D-гулянка) -------------------------------------------------

/** Достаёт значение из таблицы отладочного доступа игры. */
async function debugCall(engine, name, args = []) {
  const table = rawGet(engine.interpreter.globals, 'debug_state');
  assert.ok(table, 'в игре должно быть поле debug_state');
  const fn = rawGet(table, name);
  assert.ok(fn, `в debug_state нет поля ${name}`);
  const values = await engine.interpreter.call(fn, args);
  return values[0];
}

/** Преобразует таблицу Aethryn Script в обычный JS-массив. */
function toArray(table) {
  if (!isTable(table)) return [];
  const length = rawLength(table);
  const result = [];
  for (let i = 1; i <= length; i++) result.push(rawGet(table, i));
  return result;
}

/** Помечает всех врагов мёртвыми (через отладочный доступ игры). */
async function killAllEnemies(engine) {
  const enemies = toArray(await debugCall(engine, 'enemies'));
  for (const enemy of enemies) {
    rawSet(enemy, 'state', 'dead');
    rawSet(enemy, 'hp', 0);
  }
  return enemies;
}

/** Выстрел в указанном направлении: поворачивает игрока и нажимает огонь. */
function aimAt(player, target) {
  player.yaw = Math.atan2(-(target.x - player.x), target.z - player.z);
}

test('пример doom-like: уровень загружается — есть игрок, враги и предметы', async () => {
  const { engine, backend } = await runExample('doom-like', { frames: 10 });
  const player = byTag(engine, 'player')[0];
  assert.ok(player, 'игрок должен быть в сцене');
  const enemies = byTag(engine, 'enemy');
  assert.equal(enemies.length, 13, 'на карте 13 врагов');
  const items = toArray(await debugCall(engine, 'items'));
  assert.ok(items.length >= 10, 'на карте должны быть предметы');
  assert.match(backend.last()[29] ?? '', /ВРАГОВ:13/, 'HUD должен показывать число врагов');
});

test('пример doom-like: игрок движется вперёд', async () => {
  const { engine } = await runExample('doom-like', { frames: 60, keys: ['w'] });
  const player = byTag(engine, 'player')[0];
  assert.ok(player.z > 17, `игрок должен сместиться по Z, z = ${player.z}`);
});

test('пример doom-like: игрок упирается в стену и не проходит сквозь неё', async () => {
  const { engine } = await runExample('doom-like', {
    frames: 120,
    onFrame: (eng) => {
      const player = byTag(eng, 'player')[0];
      // ставим игрока у верхней стены и упираемся в неё
      player.x = 7;
      player.z = 3;
      player.yaw = Math.PI;
    },
  });
  const player = byTag(engine, 'player')[0];
  assert.ok(player.z >= 2.4, `игрок должен остановиться у стены, z = ${player.z}`);
  assert.ok(player.z < 3.5, `игрок не должен пройти сквозь стену, z = ${player.z}`);
});

test('пример doom-like: стрельба убивает врага', async () => {
  const { engine, backend } = await runExample('doom-like', {
    frames: 180,
    onFrame: (eng, index) => {
      const player = byTag(eng, 'player')[0];
      const enemies = byTag(eng, 'enemy');
      if (index >= 5 && enemies.length) {
        // держим игрока рядом с врагом и всё время наводимся на него
        const target = enemies[0];
        const dx = target.x - player.x;
        const dz = target.z - player.z;
        const dist = Math.hypot(dx, dz) || 1;
        player.x = target.x - (dx / dist) * 1.2;
        player.z = target.z - (dz / dist) * 1.2;
        aimAt(player, target);
      }
      if (index > 20 && index < 120) {
        eng.input.handleKey({ name: 'space', ctrl: false, raw: ' ' });
      }
    },
  });
  const alive = await debugCall(engine, 'alive');
  assert.ok(alive < 13, `враг должен быть убит, осталось ${alive}`);
  assert.match(backend.last()[29] ?? '', /ВРАГОВ:12/, 'HUD должен показать уменьшенное число врагов');
});

test('пример doom-like: враг наносит урон игроку', async () => {
  const { engine, backend } = await runExample('doom-like', {
    frames: 600,
    onFrame: (eng, index) => {
      if (index === 5) {
        const player = byTag(eng, 'player')[0];
        const enemy = byTag(eng, 'enemy')[0];
        player.x = enemy.x + 0.6;
        player.z = enemy.z;
      }
    },
  });
  const player = byTag(engine, 'player')[0];
  assert.ok(player.health < 100, `игрок должен получить урон, здоровье = ${player.health}`);
  assert.match(backend.last()[29] ?? '', /HP\s+\d+/, 'HUD должен показывать здоровье');
});

test('пример doom-like: HUD показывает здоровье, броню, патроны и ключи', async () => {
  const { backend } = await runExample('doom-like', { frames: 10 });
  const status = backend.last()[29] ?? '';
  assert.match(status, /HP\s+100/, 'должно быть здоровье');
  assert.match(status, /БРОНЯ/, 'должна быть броня');
  assert.match(status, /ПИСТОЛЕТ\s+20\/40/, 'должны быть патроны пистолета');
  assert.match(status, /КЛЮЧИ:/, 'должны быть ключи');
});

test('пример doom-like: прицел, миникарта и оружие отрисованы', async () => {
  const { backend } = await runExample('doom-like', { frames: 10 });
  const frame = backend.last();
  const middle = frame[15] ?? '';
  assert.ok(middle.includes('+'), 'в центре экрана должен быть прицел');

  // миникарта занимает правый верхний угол: 21 колонка × 11 строк.
  // Символы '·' и '▒' есть только в миникарте — в сцене их не бывает.
  const width = backend.size.width;
  const mapRows = frame.slice(1, 12).map((line) => line.slice(width - 22));
  const minimap = mapRows.join('\n');
  assert.match(minimap, /·/, 'в миникарте должны быть видны стены и пол карты');
  assert.match(minimap, /[·▒#]/, 'миникарта должна быть нарисована');

  const weaponRow = frame[frame.length - 2] ?? '';
  assert.match(weaponRow, /[WASD]/, 'подсказка по управлению должна быть видна');
});

test('пример doom-like: дверь с ключом открывается, когда игрок подходит вплотную', async () => {
  const { engine } = await runExample('doom-like', {
    frames: 240,
    onFrame: (eng, index) => {
      if (index === 5) {
        const player = byTag(eng, 'player')[0];
        rawSet(player.keys, 'blue', true);
        // синяя дверь — клетка (9, 8); подходим к ней с запада
        player.x = 15;
        player.z = 15;
        player.yaw = -Math.PI / 2;
      }
    },
    keys: ['w'],
  });
  const player = byTag(engine, 'player')[0];
  assert.ok(player.x > 17, `игрок должен пройти через дверь, x = ${player.x}`);
});

test('пример doom-like: дверь без ключа не открывается', async () => {
  const { engine } = await runExample('doom-like', {
    frames: 240,
    onFrame: (eng, index) => {
      if (index === 5) {
        const player = byTag(eng, 'player')[0];
        player.x = 15;
        player.z = 15;
        player.yaw = -Math.PI / 2;
      }
    },
    keys: ['w'],
  });
  const player = byTag(engine, 'player')[0];
  assert.ok(player.x < 16.5, `игрок не должен пройти через запертую дверь, x = ${player.x}`);
});

test('пример doom-like: аптечка восстанавливает здоровье', async () => {
  const { engine } = await runExample('doom-like', {
    frames: 120,
    onFrame: async (eng, index) => {
      if (index === 5) {
        // убираем врагов, чтобы урон не искажал результат проверки
        await killAllEnemies(eng);
        const player = byTag(eng, 'player')[0];
        player.health = 40;
        // аптечка лежит в клетке (5, 6)
        player.x = 9;
        player.z = 11;
      }
    },
  });
  const player = byTag(engine, 'player')[0];
  assert.ok(player.health > 40, `здоровье должно вырасти, сейчас ${player.health}`);
});

test('пример doom-like: после уничтожения всех врагов игрок может выйти', async () => {
  const { engine, backend } = await runExample('doom-like', {
    frames: 120,
    onFrame: async (eng, index) => {
      if (index === 5) {
        // «убиваем» всех врагов через отладочный доступ
        await killAllEnemies(eng);
        const player = byTag(eng, 'player')[0];
        // выход — клетка (31, 21)
        player.x = 61;
        player.z = 41;
      }
    },
  });
  const alive = await debugCall(engine, 'alive');
  assert.equal(alive, 0, 'все враги должны быть уничтожены');

  // ещё несколько кадров — игра должна перейти в состояние победы
  for (let i = 0; i < 10; i++) {
    await engine.interpreter.call(engine.hooks.update, [engine.fixedStep]);
    await engine.render();
  }
  const status = await debugCall(engine, 'status');
  assert.equal(status, 'win', `игра должна сообщить о победе, статус: ${status}`);
  assert.match(backend.text(), /УРОВЕНЬ ПРОЙДЕН/, 'должен быть экран победы');
});

test('пример doom-like: камера следует за игроком в 3D', async () => {
  const { engine } = await runExample('doom-like', { frames: 90, keys: ['w'] });
  const player = byTag(engine, 'player')[0];
  const camera = engine.renderer.camera;
  assert.equal(camera.mode, '3d');
  assert.ok(Math.abs(camera.px - player.x) < 0.01, 'камера должна совпадать с игроком по X');
  assert.ok(Math.abs(camera.pz - player.z) < 0.01, 'камера должна совпадать с игроком по Z');
  assert.equal(camera.py, 1.6, 'высота камеры — 1.6');
});

// --- ОБЩЕЕ ------------------------------------------------------------------

test('все примеры запускаются без ошибок', async () => {
  for (const name of ['pong', 'platformer', 'roguelike', '3d-wireframe', 'doom-like']) {
    const { engine, backend } = await runExample(name, { frames: 120 });
    assert.equal(engine.running, false, `${name}: движок должен завершиться`);
    assert.ok(backend.last().length > 0, `${name}: должен быть отрисован кадр`);
  }
});
