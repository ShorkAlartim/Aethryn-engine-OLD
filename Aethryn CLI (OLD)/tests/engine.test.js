import test from 'node:test';
import assert from 'node:assert/strict';
import { CellGrid } from '../src/engine/grid.js';
import { Renderer } from '../src/engine/renderer.js';
import { Scene } from '../src/engine/scene.js';
import { Engine } from '../src/engine/engine.js';
import { parseSprite } from '../src/engine/sprite.js';
import { InputState } from '../src/engine/input.js';
import { TimerManager } from '../src/engine/timer.js';
import { vec3, vecCross, vecNormalize } from '../src/engine/math.js';

test('сетка: запись и чтение ячеек', () => {
  const grid = new CellGrid(10, 5);
  grid.set(2, 3, 'X', [255, 0, 0]);
  assert.equal(grid.get(2, 3).ch, 'X');
  assert.deepEqual(grid.get(2, 3).fg, [255, 0, 0]);
  assert.equal(grid.get(20, 20), null);
});

test('сетка: текст обрезается по границам', () => {
  const grid = new CellGrid(5, 2);
  grid.text(3, 0, 'abcdef');
  assert.equal(grid.get(3, 0).ch, 'a');
  assert.equal(grid.get(4, 0).ch, 'b');
});

test('рендерер: 2D-камера переводит мировые координаты в экранные', () => {
  const grid = new CellGrid(80, 24);
  const renderer = new Renderer(grid);
  renderer.setCamera({ mode: '2d', x: 0, y: 0, zoom: 1 });
  const point = renderer.worldToScreen(0, 0);
  assert.equal(point.x, 40);
  assert.equal(point.y, 12);

  renderer.setCamera({ zoom: 2 });
  const zoomed = renderer.worldToScreen(1, 0);
  assert.equal(zoomed.x, 42);
});

test('рендерер: ASCII-спрайт рисуется в сетку', () => {
  const grid = new CellGrid(40, 20);
  const renderer = new Renderer(grid);
  renderer.setCamera({ mode: '2d', x: 0, y: 0, zoom: 1 });
  const sprite = parseSprite('AB\nCD');
  renderer.drawSprite(sprite, 0, 0);
  // спрайт центрируется в точке (0, 0) — это центр сетки 40x20
  assert.equal(grid.get(19, 9).ch, 'A');
  assert.equal(grid.get(20, 9).ch, 'B');
  assert.equal(grid.get(19, 10).ch, 'C');
  assert.equal(grid.get(20, 10).ch, 'D');
});

test('рендерер: 3D-проекция отбрасывает точки за камерой', () => {
  const grid = new CellGrid(80, 24);
  const renderer = new Renderer(grid);
  renderer.setCamera({ mode: '3d', px: 0, py: 0, pz: -5, yaw: 0, pitch: 0, fov: 70 });
  assert.ok(renderer.project(vec3(0, 0, 0)));
  assert.equal(renderer.project(vec3(0, 0, -10)), null);
});

test('сцена: создание, обновление и удаление сущностей', () => {
  const scene = new Scene('test');
  const entity = scene.create({ x: 0, y: 0, vx: 10 });
  scene.update(0.5);
  assert.equal(entity.x, 5);
  assert.equal(scene.entities.size, 1);
  assert.equal(scene.destroy(entity), true);
  assert.equal(scene.entities.size, 0);
});

test('спрайты: директивы color и прозрачные символы', () => {
  const sprite = parseSprite('color X = #ff0000\n..X.\n..X.');
  assert.equal(sprite.width, 4);
  assert.equal(sprite.height, 2);
  assert.equal(sprite.rows[0][0].transparent, true);
  assert.deepEqual(sprite.rows[0][2].color, [255, 0, 0]);
});

test('ввод: нажатие и удержание клавиш', () => {
  const input = new InputState();
  input.handleKey({ name: 'a', ctrl: false, raw: 'a' }, 1000);
  input.beginFrame(1000);
  assert.equal(input.wasPressed('left'), true);
  assert.equal(input.isDown('left'), true);

  input.beginFrame(2000);
  assert.equal(input.wasPressed('left'), false);
  assert.equal(input.isDown('left'), false);
});

test('ввод: escape и ctrl сочетания', () => {
  const input = new InputState();
  input.handleKey({ name: 'escape', ctrl: false, raw: '\x1b' }, 1000);
  input.beginFrame(1000);
  assert.equal(input.wasPressed('escape'), true);
});

test('таймеры: отложенный и повторяющийся вызов', () => {
  const timers = new TimerManager();
  let once = 0;
  let repeatedly = 0;
  timers.after(0.5, () => { once++; });
  timers.every(0.25, () => { repeatedly++; });

  for (const callback of timers.update(0.3)) callback();
  assert.equal(once, 0);
  for (const callback of timers.update(0.3)) callback();
  assert.equal(once, 1);
  assert.equal(repeatedly, 2);
});

test('математика: векторы', () => {
  const cross = vecCross(vec3(1, 0, 0), vec3(0, 1, 0));
  assert.deepEqual(cross, { x: 0, y: 0, z: 1 });
  const normalized = vecNormalize(vec3(0, 5, 0));
  assert.equal(normalized.y, 1);
});

// --- 3D-рендеринг -----------------------------------------------------------

/** Текстура 2×2 из одного цвета — удобно для проверок заливки. */
function solidTexture(ch = '#') {
  return parseSprite(`${ch}${ch}\n${ch}${ch}`);
}

test('рендерер: 3D-стена заливает экран по высоте', () => {
  const grid = new CellGrid(40, 20);
  const renderer = new Renderer(grid);
  renderer.setCamera({ mode: '3d', px: 0, py: 1.5, pz: 0, yaw: 0, pitch: 0, fov: 70 });
  renderer.begin();
  renderer.drawWall3d(0, 5, 4, 5, { floor: 0, ceiling: 3, texture: solidTexture('#'), textureScale: 4 });

  // стена находится в 5 клетках впереди (ось Z) и должна занять центр экрана
  const center = grid.get(20, 10);
  assert.equal(center.ch, '#', 'стена должна быть видна в центре экрана');
  assert.ok(grid.get(20, 10).depth > 0, 'у стены должна быть глубина');
  // пол и потолок остаются пустыми
  assert.equal(grid.get(20, 1).ch, ' ', 'над стеной должен быть пустой фон');
});

test('рендерер: 3D-стена с текстурой масштабируется по миру', () => {
  const grid = new CellGrid(40, 20);
  const renderer = new Renderer(grid);
  renderer.setCamera({ mode: '3d', px: 0, py: 1.5, pz: 0, yaw: 0, pitch: 0, fov: 70 });
  renderer.begin();
  renderer.drawWall3d(0, 4, 4, 4, { floor: 0, ceiling: 3, texture: parseSprite('ab\ncd'), textureScale: 2 });
  const chars = new Set();
  for (let x = 0; x < grid.width; x++) {
    const cell = grid.get(x, 10);
    if (cell.ch !== ' ') chars.add(cell.ch);
  }
  assert.ok(chars.size >= 2, `текстура должна давать разные символы, получили: ${[...chars]}`);
});

test('рендерер: пол рисуется горизонтальной плоскостью', () => {
  const grid = new CellGrid(40, 20);
  const renderer = new Renderer(grid);
  renderer.setCamera({ mode: '3d', px: 0, py: 1.5, pz: 0, yaw: 0, pitch: 0, fov: 70 });
  renderer.begin();
  renderer.drawPlane3d(0, { texture: solidTexture('_'), tile: 2, limit: { minX: -20, maxX: 20, minZ: -20, maxZ: 20 } });
  // низ экрана — пол, верх экрана — пусто
  assert.equal(grid.get(20, 19).ch, '_', 'пол должен быть внизу экрана');
  assert.equal(grid.get(20, 0).ch, ' ', 'над полом должно быть пусто');
});

test('рендерер: дальние стены бледнеют, ближние сохраняют текстуру', () => {
  const options = { floor: 0, ceiling: 3, texture: solidTexture('#'), textureScale: 2, density_range: 34, density_fade: 0.55 };

  const nearGrid = new CellGrid(40, 20);
  const nearRenderer = new Renderer(nearGrid);
  nearRenderer.setCamera({ mode: '3d', px: 0, py: 1.5, pz: 0, yaw: 0, pitch: 0, fov: 70 });
  nearRenderer.begin();
  nearRenderer.drawWall3d(0, 5, 4, 5, options);
  assert.equal(nearGrid.get(20, 10).ch, '#', 'ближняя стена должна сохранять текстуру');

  const farGrid = new CellGrid(40, 20);
  const farRenderer = new Renderer(farGrid);
  farRenderer.setCamera({ mode: '3d', px: 0, py: 1.5, pz: 0, yaw: 0, pitch: 0, fov: 70 });
  farRenderer.begin();
  farRenderer.drawWall3d(0, 30, 4, 30, options);
  assert.equal(farGrid.get(20, 10).ch, '░', 'дальняя стена должна стать бледной заливкой');
});

test('рендерер: z-буфер прячет дальние объекты', () => {
  const grid = new CellGrid(40, 20);
  const renderer = new Renderer(grid);
  renderer.setCamera({ mode: '3d', px: 0, py: 1.5, pz: 0, yaw: 0, pitch: 0, fov: 70 });
  renderer.begin();
  renderer.drawWall3d(0, 8, 4, 8, { floor: 0, ceiling: 3, texture: solidTexture('#') });
  renderer.drawWall3d(0, 4, 4, 4, { floor: 0, ceiling: 3, texture: solidTexture('@') });
  const cell = grid.get(20, 10);
  assert.equal(cell.ch, '@', 'ближняя стена должна перекрыть дальнюю');
  assert.ok(cell.depth < 8, 'глубина должна соответствовать ближней стене');
});

test('рендерер: биллборд рисуется в 3D и учитывает глубину', () => {
  const grid = new CellGrid(40, 20);
  const renderer = new Renderer(grid);
  renderer.setCamera({ mode: '3d', px: 0, py: 1.5, pz: 0, yaw: 0, pitch: 0, fov: 70 });
  renderer.begin();
  renderer.drawBillboard3d(parseSprite('X'), 0, 0, 4, { height: 2 });
  const cell = grid.get(20, 12);
  assert.equal(cell.ch, 'X', 'биллборд должен быть виден в центре экрана');
  assert.ok(cell.depth > 0, 'у биллборда должна быть глубина');
});

test('рендерер: спрайт в экранных координатах не зависит от камеры', () => {
  const grid = new CellGrid(40, 20);
  const renderer = new Renderer(grid);
  renderer.setCamera({ mode: '3d', px: 100, py: 50, pz: 100, yaw: 1, pitch: 0, fov: 70 });
  renderer.begin();
  // спрайт 2×2 центрируется в точке (10, 5)
  renderer.drawScreenSprite(parseSprite('AB\nCD'), 10, 5, { depth: -Infinity });
  assert.equal(grid.get(9, 4).ch, 'A');
  assert.equal(grid.get(10, 4).ch, 'B');
  assert.equal(grid.get(9, 5).ch, 'C');
  assert.equal(grid.get(10, 5).ch, 'D');
});

test('физика: рейкаст в 3D находит сущность на луче', () => {
  const scene = new Scene('test');
  const entity = scene.create({ x: -0.5, y: 0, z: 4, width: 1, height: 2, depth: 1 });
  const engine = new Engine({ projectRoot: '.', backend: { getSize: () => ({ width: 10, height: 10 }) }, manageBackend: false });
  engine.scene = scene;
  const hit = engine.raycast3d(0, 1, 0, 0, 1, 10);
  assert.ok(hit, 'рейкаст должен найти сущность');
  assert.equal(hit.entity, entity);
  assert.ok(hit.distance > 3 && hit.distance < 5, `расстояние должно быть около 4, получено ${hit.distance}`);
  assert.equal(engine.raycast3d(0, 1, 0, 5, 1, 0), null, 'в сторону сущности попадания быть не должно');
});

test('ввод: несколько клавиш удерживаются одновременно', () => {
  const input = new InputState();
  input.handleKey({ name: 'w', ctrl: false, shift: false }, 1000);
  input.handleKey({ name: 'd', ctrl: false, shift: false }, 1000);
  input.handleKey({ name: 'left', ctrl: false, shift: false }, 1000);
  input.beginFrame(1000);

  assert.ok(input.isDown('forward'), 'W должен быть нажат');
  assert.ok(input.isDown('strafe_right'), 'D должен быть нажат');
  assert.ok(input.isDown('turn_left'), 'стрелка влево должна быть нажата');
  assert.ok(input.wasPressed('forward'), 'W должен быть «нажат» в этом кадре');
  assert.ok(input.wasPressed('strafe_right'), 'D должен быть «нажат» в этом кадре');
  assert.ok(input.wasPressed('turn_left'), 'стрелка влево должна быть «нажата»');
});

test('ввод: удержание не обрывается на задержке авто-повтора терминала', () => {
  const input = new InputState();
  // нажатие в момент 0
  input.handleKey({ name: 'w', ctrl: false, shift: false }, 0);
  input.beginFrame(0);
  // терминал молчит первые 500 мс (задержка авто-повтора)
  for (let time = 100; time <= 450; time += 50) input.beginFrame(time);
  assert.ok(input.isDown('forward'), 'клавиша должна оставаться нажатой до первого авто-повтора');
  // первый авто-повтор пришёл на 500 мс
  input.handleKey({ name: 'w', ctrl: false, shift: false }, 500);
  input.beginFrame(500);
  assert.ok(input.isDown('forward'), 'клавиша должна оставаться нажатой');
  assert.equal(input.wasPressed('forward'), false, 'авто-повтор не должен считаться новым нажатием');
  // дальше повторы идут часто
  for (let time = 530; time <= 2000; time += 30) {
    input.handleKey({ name: 'w', ctrl: false, shift: false }, time);
    input.beginFrame(time);
  }
  assert.ok(input.isDown('forward'), 'клавиша должна оставаться нажатой при частых повторах');
  // клавишу отпустили — повторов больше нет
  input.beginFrame(2200);
  assert.equal(input.isDown('forward'), false, 'после паузы клавиша должна считаться отпущенной');
  assert.ok(input.wasReleased('forward'), 'должно быть событие «отпущено»');
});

test('ввод: удержание нескольких клавиш не мешает друг другу', () => {
  const input = new InputState();
  input.handleKey({ name: 'w', ctrl: false, shift: false }, 0);
  input.handleKey({ name: 'a', ctrl: false, shift: false }, 0);
  input.beginFrame(0);
  // W повторяется, A — нет (например, терминал повторяет только последнюю клавишу)
  for (let time = 500; time <= 2000; time += 30) {
    input.handleKey({ name: 'w', ctrl: false, shift: false }, time);
    input.beginFrame(time);
  }
  assert.ok(input.isDown('forward'), 'W должен оставаться нажатым');
  assert.equal(input.isDown('strafe_left'), false, 'A без повторов считается отпущенной');
});

test('ввод: Shift определяется по кодировке символа', () => {
  const input = new InputState();
  input.handleKey({ name: 'w', ctrl: false, shift: true }, 1000);
  input.beginFrame(1000);
  assert.ok(input.isDown('shift'), 'Shift должен считаться нажатым');
  input.beginFrame(3000);
  assert.equal(input.isDown('shift'), false, 'Shift без событий должен отпуститься');
});

test('ввод: Ctrl-сочетания не срабатывают повторно', () => {
  const input = new InputState();
  input.handleKey({ name: 's', ctrl: true, shift: false }, 0);
  input.beginFrame(0);
  assert.ok(input.wasPressed('ctrl+s'), 'Ctrl+S должен сработать');
  for (let time = 500; time <= 1200; time += 30) {
    input.handleKey({ name: 's', ctrl: true, shift: false }, time);
    input.beginFrame(time);
    assert.equal(input.wasPressed('ctrl+s'), false, 'авто-повтор не должен считаться нажатием');
  }
});

test('ввод: повторное нажатие той же клавиши распознаётся', () => {
  const input = new InputState();
  input.handleKey({ name: 'r', ctrl: false, shift: false }, 0);
  input.beginFrame(0);
  input.beginFrame(100);
  input.handleKey({ name: 'r', ctrl: false, shift: false }, 120);
  input.beginFrame(120);
  assert.ok(input.wasPressed('r'), 'повторный набор той же клавиши — это новое нажатие');
});
