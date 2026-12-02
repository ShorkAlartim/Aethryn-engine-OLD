import fs from 'node:fs';
import path from 'node:path';
import { LuaTable, isTable, rawGet, rawSet, rawLength, typeName } from '../lang/values.js';
import { parseSprite, parseHexColor } from './sprite.js';
import { vec3, vecCross, vecLength, vecNormalize, vecDistance, vecLerp, clamp } from './math.js';

/**
 * API движка AETHRYN для скриптов.
 * Всё доступное скрипту находится в глобальной таблице `aeth`.
 *
 * Внимание: все встроенные функции — генераторы (как в интерпретаторе),
 * поэтому передача callback'ов выполняется через `yield* interpreter.callValue`.
 */

function table(entries = {}) {
  const result = new LuaTable();
  for (const [key, value] of Object.entries(entries)) rawSet(result, key, value);
  return result;
}

function get(source, key, fallback = null) {
  if (!isTable(source)) return fallback;
  const value = rawGet(source, key);
  return value === null ? fallback : value;
}

function getNumber(source, key, fallback = 0) {
  const value = get(source, key, null);
  if (value === null) return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function getString(source, key, fallback = '') {
  const value = get(source, key, null);
  return value === null ? fallback : String(value);
}

/**
 * Значение глубины. В отличие от `getNumber` допускает ±Infinity
 * (например, `depth = -math.huge` — «поверх всего»).
 */
function getDepth(source, key, fallback = Infinity) {
  const value = get(source, key, null);
  if (value === null) return fallback;
  const number = Number(value);
  return Number.isNaN(number) ? fallback : number;
}

function getArray(source, key) {
  const value = get(source, key, null);
  if (Array.isArray(value)) return value;
  if (isTable(value)) {
    const result = [];
    const length = rawGet(value, 'n');
    const count = typeof length === 'number' ? length : value.array.length;
    for (let i = 1; i <= count; i++) result.push(rawGet(value, i));
    return result;
  }
  return [];
}

/** Таблица с «живыми» полями через метаметод __index. */
function liveTable(resolver) {
  const result = new LuaTable();
  result.metatable = table({
    __index: function* index(self, key) {
      const value = resolver(String(key));
      return [value === undefined ? null : value];
    },
  });
  return result;
}

export function createEngineApi(engine) {
  const aeth = new LuaTable();

  // --- версии и служебное ---------------------------------------------------

  rawSet(aeth, 'version', engine.version);
  rawSet(aeth, 'name', 'AETHRYN');

  rawSet(aeth, 'log', table({
    info: function* info(...args) { engine.log('info', args.join(' ')); return []; },
    warn: function* warn(...args) { engine.log('warn', args.join(' ')); return []; },
    error: function* error(...args) { engine.log('error', args.join(' ')); return []; },
    debug: function* debug(...args) { engine.log('debug', args.join(' ')); return []; },
  }));

  rawSet(aeth, 'system', table({
    quit: function* quit() { engine.stop(); return []; },
    exit: function* exit() { engine.stop(); return []; },
  }));

  // --- время ----------------------------------------------------------------

  rawSet(aeth, 'time', liveTable((key) => {
    switch (key) {
      case 'delta': return engine.delta;
      case 'elapsed': return engine.elapsed;
      case 'frame': return engine.frame;
      case 'fps': return engine.fps;
      default: return null;
    }
  }));

  // --- окно -----------------------------------------------------------------

  rawSet(aeth, 'window', liveTable((key) => {
    switch (key) {
      case 'width': return engine.width;
      case 'height': return engine.height;
      case 'title': return engine.title;
      default: return null;
    }
  }));

  rawSet(aeth, 'window_set_title', function* setTitle(value) {
    engine.title = String(value);
    return [];
  });

  // --- ввод -----------------------------------------------------------------

  rawSet(aeth, 'input', table({
    down: function* down(action) { return [engine.input.isDown(String(action))]; },
    pressed: function* pressed(action) { return [engine.input.wasPressed(String(action))]; },
    released: function* released(action) { return [engine.input.wasReleased(String(action))]; },
    axis: function* axis(name) { return [engine.input.axis(String(name))]; },
  }));

  // --- звук -----------------------------------------------------------------

  rawSet(aeth, 'audio', table({
    tone: function* tone(frequency = 440, duration = 120) {
      return [engine.audio.tone(Number(frequency), Number(duration))];
    },
    beep: function* beep(times = 1) { return [engine.audio.beep(Number(times))]; },
    melody: function* melody(notes = null) { return [engine.audio.melody(getArray(notes))]; },
    play: function* play(name) { return [engine.audio.play(engine.resolveAsset(String(name)))]; },
  }));

  // --- таймеры --------------------------------------------------------------

  rawSet(aeth, 'timer', table({
    after: function* after(delay, callback) { return [engine.timer.after(Number(delay), callback)]; },
    every: function* every(delay, callback) { return [engine.timer.every(Number(delay), callback)]; },
    cancel: function* cancel(id) { return [engine.timer.cancel(Number(id))]; },
    clear: function* clear() { engine.timer.clear(); return []; },
  }));

  // --- сцена и сущности -----------------------------------------------------

  rawSet(aeth, 'scene', table({
    create: function* create(name = 'scene') { return [engine.createScene(String(name))]; },
    entities: function* entities() {
      const result = new LuaTable();
      engine.scene.list().forEach((entity, index) => { result.array[index] = entity; });
      return [result];
    },
    clear: function* clear() { engine.scene.clear(); return []; },
    destroy: function* destroy(entity) { return [engine.scene.destroy(entity)]; },
  }));

  rawSet(aeth, 'scene_current', liveTable(() => engine.scene.name));

  rawSet(aeth, 'entity', table({
    create: function* create(options = null) {
      const entity = engine.scene.create({
        name: getString(options, 'name', 'entity'),
        x: getNumber(options, 'x', 0),
        y: getNumber(options, 'y', 0),
        z: getNumber(options, 'z', 0),
        vx: getNumber(options, 'vx', 0),
        vy: getNumber(options, 'vy', 0),
        vz: getNumber(options, 'vz', 0),
        sprite: spriteFromLua(get(options, 'sprite', null)),
        mesh: meshFromLua(get(options, 'mesh', null)),
        color: colorFromLua(get(options, 'color', null)),
        width: getNumber(options, 'width', 1),
        height: getNumber(options, 'height', 1),
        depth: getNumber(options, 'depth', 1),
        rotation: getNumber(options, 'rotation', 0),
        scale: getNumber(options, 'scale', 1),
        tags: getArray(options, 'tags'),
        components: get(options, 'components', null),
      });
      return [entity];
    },
    destroy: function* destroy(entity) { return [engine.scene.destroy(entity)]; },
    get: function* get(id) { return [engine.scene.get(Number(id))]; },
    count: function* count() { return [engine.scene.entities.size]; },
    set_position: function* setPosition(entity, x, y = null, z = null) {
      if (!entity) return [false];
      entity.x = Number(x);
      if (y !== null) entity.y = Number(y);
      if (z !== null) entity.z = Number(z);
      return [true];
    },
    get_position: function* getPosition(entity) {
      if (!entity) return [null];
      return [makeVec3(entity.x, entity.y, entity.z)];
    },
    set_velocity: function* setVelocity(entity, vx, vy = 0, vz = 0) {
      if (!entity) return [false];
      entity.vx = Number(vx);
      entity.vy = Number(vy);
      entity.vz = Number(vz);
      return [true];
    },
  }));

  // --- спрайты --------------------------------------------------------------

  rawSet(aeth, 'sprite', table({
    load: function* load(filePath) { return [spriteToLua(engine.loadSprite(String(filePath)))]; },
    create: function* create(options = null) {
      const rows = getArray(options, 'rows').map((row) => String(row));
      const palette = get(options, 'palette', null);
      const sprite = parseSprite(rows.join('\n'), { name: getString(options, 'name', 'sprite') });
      if (isTable(palette)) {
        // палитра может задаваться и по именованным, и по строковым ключам
        const keys = [...palette.array];
        for (const key of palette.hash.keys()) keys.push(key);
        for (const key of keys) {
          const color = parseHexColor(rawGet(palette, key));
          const symbol = String(key).charAt(0);
          for (const row of sprite.rows) {
            for (const cell of row) {
              if (!cell.transparent && cell.ch === symbol) cell.color = color;
            }
          }
        }
      }
      return [spriteToLua(sprite)];
    },
    from_text: function* fromText(text) { return [spriteToLua(parseSprite(String(text ?? '')))]; },
  }));

  // --- меши (3D) ------------------------------------------------------------

  rawSet(aeth, 'mesh', table({
    create: function* create(options = null) {
      const vertices = getArray(options, 'vertices').map((vertex) => ({
        x: getNumber(vertex, 'x', 0),
        y: getNumber(vertex, 'y', 0),
        z: getNumber(vertex, 'z', 0),
      }));
      const edges = getArray(options, 'edges').map((edge) => {
        if (Array.isArray(edge)) return [Number(edge[0]), Number(edge[1])];
        return [Number(get(edge, 'a', 0)), Number(get(edge, 'b', 0))];
      });
      const faces = getArray(options, 'faces').map((face) => ({
        indices: getArray(face, 'indices').map(Number),
        color: colorFromLua(get(face, 'color', null)),
      }));
      return [meshToLua({ vertices, edges, faces })];
    },
    cube: function* cube(size = 1) { return [meshToLua(cubeMesh(Number(size)))]; },
  }));

  // --- камера ---------------------------------------------------------------

  rawSet(aeth, 'camera', table({
    create: function* create(options = null) {
      return [makeCamera({
        mode: getString(options, 'mode', '2d'),
        x: getNumber(options, 'x', 0),
        y: getNumber(options, 'y', 0),
        zoom: getNumber(options, 'zoom', 1),
        px: getNumber(options, 'px', 0),
        py: getNumber(options, 'py', 0),
        pz: getNumber(options, 'pz', -8),
        yaw: getNumber(options, 'yaw', 0),
        pitch: getNumber(options, 'pitch', 0),
        fov: getNumber(options, 'fov', 70),
      })];
    },
    set: function* set(camera) { engine.setCamera(camera); return [true]; },
    get: function* get() { return [engine.cameraState()]; },
    position: function* position(x, y, z) {
      const camera = engine.camera;
      camera.px = Number(x);
      camera.py = Number(y);
      camera.pz = Number(z);
      return [true];
    },
    rotate: function* rotate(yaw, pitch = null) {
      const camera = engine.camera;
      camera.yaw = Number(yaw);
      if (pitch !== null) camera.pitch = Number(pitch);
      return [true];
    },
    turn: function* turn(deltaYaw, deltaPitch = 0) {
      const camera = engine.camera;
      camera.yaw += Number(deltaYaw);
      camera.pitch = Math.max(-1.45, Math.min(1.45, camera.pitch + Number(deltaPitch)));
      return [true];
    },
    follow: function* follow(entity, distance = 8) {
      if (!entity) return [false];
      const camera = engine.camera;
      camera.px = entity.x;
      camera.py = entity.y;
      camera.pz = entity.z - Number(distance);
      return [true];
    },
  }));

  // --- рисование ------------------------------------------------------------

  rawSet(aeth, 'draw', table({
    sprite: function* sprite(spriteValue, x, y, options = null) {
      engine.renderer.drawSprite(spriteFromLua(spriteValue), Number(x), Number(y), {
        scale: getNumber(options, 'scale', 1),
        zoom: getNumber(options, 'zoom', 0) || undefined,
        color: colorFromLua(get(options, 'color', null)),
        offsetX: getNumber(options, 'offset_x', 0),
        offsetY: getNumber(options, 'offset_y', 0),
        depth: getDepth(options, 'depth', Infinity),
      });
      return [];
    },
    screen_sprite: function* screenSprite(spriteValue, x, y, options = null) {
      // спрайт в экранных координатах — удобно для HUD (оружие, иконки)
      engine.renderer.drawScreenSprite(spriteFromLua(spriteValue), Number(x), Number(y), {
        scale: getNumber(options, 'scale', 1),
        zoom: getNumber(options, 'zoom', 1),
        color: colorFromLua(get(options, 'color', null)),
        offsetX: getNumber(options, 'offset_x', 0),
        offsetY: getNumber(options, 'offset_y', 0),
        depth: getDepth(options, 'depth', Infinity),
      });
      return [];
    },
    rect: function* rect(x, y, width, height, color = null, ch = '█') {
      engine.renderer.drawRect(Number(x), Number(y), Number(width), Number(height), colorFromLua(color), String(ch));
      return [];
    },
    line: function* line(x1, y1, x2, y2, color = null, ch = '─') {
      engine.renderer.drawLine(Number(x1), Number(y1), Number(x2), Number(y2), colorFromLua(color), String(ch));
      return [];
    },
    line3d: function* line3d(x1, y1, z1, x2, y2, z2, color = null, ch = null) {
      engine.renderer.drawLine3d(
        Number(x1), Number(y1), Number(z1),
        Number(x2), Number(y2), Number(z2),
        colorFromLua(color), ch === null ? null : String(ch),
      );
      return [];
    },
    wall3d: function* wall3d(x1, z1, x2, z2, options = null) {
      engine.renderer.drawWall3d(Number(x1), Number(z1), Number(x2), Number(z2), wallOptions(options));
      return [];
    },
    walls3d: function* walls3d(faces, options = null) {
      // пакетная отрисовка стен: один вызов вместо сотен вызовов wall3d.
      // Список можно собрать один раз и переиспользовать каждый кадр.
      const list = asArray(faces);
      const defaults = wallOptions(options);
      for (const face of list) {
        const faceOptions = wallOptions(face, defaults);
        engine.renderer.drawWall3d(
          getNumber(face, 'x1', 0), getNumber(face, 'z1', 0),
          getNumber(face, 'x2', 0), getNumber(face, 'z2', 0),
          faceOptions,
        );
      }
      return [];
    },
    floor3d: function* floor3d(level, options = null) {
      engine.renderer.drawPlane3d(Number(level), planeOptions(options));
      return [];
    },
    ceiling3d: function* ceiling3d(level, options = null) {
      engine.renderer.drawPlane3d(Number(level), planeOptions(options));
      return [];
    },
    billboard3d: function* billboard3d(spriteValue, x, y, z, options = null) {
      engine.renderer.drawBillboard3d(
        spriteFromLua(spriteValue), Number(x), Number(y), Number(z),
        {
          height: getNumber(options, 'height', 2),
          color: colorFromLua(get(options, 'color', null)),
          brightness: getNumber(options, 'brightness', 1),
        },
      );
      return [];
    },
    point: function* point(x, y, ch = '•', color = null) {
      engine.renderer.drawPoint(Number(x), Number(y), String(ch), colorFromLua(color));
      return [];
    },
    text: function* text(x, y, value, color = null) {
      engine.renderer.drawText(Number(x), Number(y), String(value), colorFromLua(color));
      return [];
    },
    screen_text: function* screenText(x, y, value, color = null) {
      engine.renderer.drawScreenText(Number(x), Number(y), String(value), colorFromLua(color));
      return [];
    },
    mesh: function* mesh(meshValue, options = null) {
      engine.renderer.drawMesh(meshFromLua(meshValue), {
        x: getNumber(options, 'x', 0),
        y: getNumber(options, 'y', 0),
        z: getNumber(options, 'z', 0),
        rotation: getNumber(options, 'rotation', 0),
        scale: getNumber(options, 'scale', 1),
        color: colorFromLua(get(options, 'color', null)),
      });
      return [];
    },
    clear: function* clear(color = null) {
      const parsed = colorFromLua(color);
      if (parsed) engine.grid.rect(0, 0, engine.grid.width, engine.grid.height, ' ', parsed);
      return [];
    },
  }));

  // --- физика ---------------------------------------------------------------

  rawSet(aeth, 'physics', table({
    overlap: function* overlap(a, b) { return [boxesOverlap(a, b)]; },
    circle_overlap: function* circleOverlap(a, b) { return [circlesOverlap(a, b)]; },
    point_in_box: function* pointInBox(x, y, entity) {
      if (!entity) return [false];
      const ex = Number(field(entity, 'x', 0));
      const ey = Number(field(entity, 'y', 0));
      const ew = Number(field(entity, 'width', 1));
      const eh = Number(field(entity, 'height', 1));
      return [Number(x) >= ex && Number(x) <= ex + ew && Number(y) >= ey && Number(y) <= ey + eh];
    },
    raycast2d: function* raycast(x1, y1, x2, y2) { return [engine.raycast2d(Number(x1), Number(y1), Number(x2), Number(y2))]; },
    raycast3d: function* raycast3d(x1, y1, z1, x2, y2, z2) {
      const hit = engine.raycast3d(
        Number(x1), Number(y1), Number(z1),
        Number(x2), Number(y2), Number(z2),
      );
      if (!hit) return [null];
      const result = new LuaTable();
      rawSet(result, 'entity', hit.entity);
      rawSet(result, 'distance', hit.distance);
      rawSet(result, 'x', hit.x);
      rawSet(result, 'y', hit.y);
      rawSet(result, 'z', hit.z);
      return [result];
    },
    resolve: function* resolve(a, b) {
      if (!a || !b || !boxesOverlap(a, b)) return [false];
      const ax = Number(field(a, 'x', 0));
      const ay = Number(field(a, 'y', 0));
      const aw = Number(field(a, 'width', 1));
      const ah = Number(field(a, 'height', 1));
      const bx = Number(field(b, 'x', 0));
      const by = Number(field(b, 'y', 0));
      const bw = Number(field(b, 'width', 1));
      const bh = Number(field(b, 'height', 1));
      const overlapX = Math.min(ax + aw, bx + bw) - Math.max(ax, bx);
      const overlapY = Math.min(ay + ah, by + bh) - Math.max(ay, by);
      if (overlapX < overlapY) {
        setField(a, 'x', ax + overlapX * (ax < bx ? -1 : 1));
        setField(a, 'vx', 0);
      } else {
        setField(a, 'y', ay + overlapY * (ay < by ? -1 : 1));
        setField(a, 'vy', 0);
      }
      return [true];
    },
  }));

  // --- векторы --------------------------------------------------------------

  rawSet(aeth, 'vec2', function* vec2(x = 0, y = 0) { return [makeVec2(Number(x), Number(y))]; });
  rawSet(aeth, 'vec3', function* vec3Factory(x = 0, y = 0, z = 0) { return [makeVec3(Number(x), Number(y), Number(z))]; });
  rawSet(aeth, 'vec', rawGet(aeth, 'vec3'));

  // --- цвет -----------------------------------------------------------------

  rawSet(aeth, 'color', table({
    rgb: function* rgb(r = 255, g = 255, b = 255) { return [colorToLua([Number(r), Number(g), Number(b)])]; },
    hex: function* hex(value) { return [colorToLua(parseHexColor(value))]; },
    named: function* named(name) { return [colorToLua(parseHexColor(String(name)))]; },
  }));

  // --- файлы ----------------------------------------------------------------

  rawSet(aeth, 'files', table({
    read: function* read(filePath) {
      try {
        return [fs.readFileSync(engine.resolvePath(String(filePath)), 'utf8')];
      } catch {
        return [null];
      }
    },
    write: function* write(filePath, content) {
      try {
        const target = engine.resolvePath(String(filePath));
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, String(content ?? ''), 'utf8');
        return [true];
      } catch {
        return [false];
      }
    },
    exists: function* exists(filePath) { return [fs.existsSync(engine.resolvePath(String(filePath)))]; },
    list: function* list(directory = '.') {
      const result = new LuaTable();
      try {
        const entries = fs.readdirSync(engine.resolvePath(String(directory)));
        entries.forEach((entry, index) => { result.array[index] = entry; });
      } catch {
        // пустой список
      }
      return [result];
    },
  }));

  // --- случайные числа -----------------------------------------------------

  let randomState = mulberry32(Date.now() >>> 0);
  rawSet(aeth, 'random', table({
    range: function* range(min = 0, max = 1) { return [Number(min) + randomState() * (Number(max) - Number(min))]; },
    int: function* int(min = 1, max = 6) {
      return [Math.floor(Number(min) + randomState() * (Number(max) - Number(min) + 1))];
    },
    pick: function* pick(items = null) {
      const list = getArray(items, null);
      if (!list.length) return [null];
      return [list[Math.floor(randomState() * list.length)]];
    },
    seed: function* seed(value) { randomState = mulberry32(Number(value) >>> 0); return []; },
  }));

  // --- JSON и сохранения ----------------------------------------------------

  rawSet(aeth, 'json', table({
    encode: function* encode(value) { return [JSON.stringify(toJsonValue(value))]; },
    decode: function* decode(text) {
      try {
        return [fromJsonValue(JSON.parse(String(text)))];
      } catch {
        return [null];
      }
    },
  }));

  rawSet(aeth, 'save', table({
    write: function* write(name, value) {
      try {
        const target = engine.resolvePath(path.join('saves', `${name}.json`));
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, JSON.stringify(toJsonValue(value), null, 2), 'utf8');
        return [true];
      } catch {
        return [false];
      }
    },
    read: function* read(name) {
      try {
        const target = engine.resolvePath(path.join('saves', `${name}.json`));
        return [fromJsonValue(JSON.parse(fs.readFileSync(target, 'utf8')))];
      } catch {
        return [null];
      }
    },
  }));

  // --- события --------------------------------------------------------------

  const listeners = new Map();
  rawSet(aeth, 'events', table({
    on: function* on(name, callback) {
      const key = String(name);
      if (!listeners.has(key)) listeners.set(key, []);
      listeners.get(key).push(callback);
      return [true];
    },
    off: function* off(name, callback) {
      const key = String(name);
      const list = listeners.get(key) ?? [];
      const index = list.indexOf(callback);
      if (index !== -1) list.splice(index, 1);
      return [true];
    },
    emit: function* emit(name, ...args) {
      const key = String(name);
      const list = listeners.get(key) ?? [];
      for (const callback of [...list]) {
        yield* engine.interpreter.callValue(callback, args);
      }
      return [list.length];
    },
  }));

  return aeth;
}

// --- вспомогательные функции преобразования ----------------------------------

function colorFromLua(value) {
  if (!value) return null;
  if (Array.isArray(value)) return value;
  if (isTable(value)) {
    return [
      getNumber(value, 'r', 255),
      getNumber(value, 'g', 255),
      getNumber(value, 'b', 255),
    ];
  }
  return parseHexColor(String(value));
}

function colorToLua(color) {
  return table({ r: color[0], g: color[1], b: color[2] });
}

function spriteToLua(sprite) {
  const result = new LuaTable();
  rawSet(result, '__sprite', sprite);
  rawSet(result, 'name', sprite.name);
  rawSet(result, 'width', sprite.width);
  rawSet(result, 'height', sprite.height);
  const rows = new LuaTable();
  sprite.rows.forEach((row, index) => {
    const rowTable = new LuaTable();
    row.forEach((cell, columnIndex) => {
      const cellTable = new LuaTable();
      rawSet(cellTable, 'ch', cell.ch);
      rawSet(cellTable, 'color', cell.color ? colorToLua(cell.color) : null);
      rawSet(cellTable, 'transparent', cell.transparent);
      rowTable.array[columnIndex] = cellTable;
    });
    rows.array[index] = rowTable;
  });
  rawSet(result, 'rows', rows);
  return result;
}

function spriteFromLua(value) {
  if (!value) return null;
  if (isTable(value)) return rawGet(value, '__sprite');
  return value;
}

/** Список значений: массив JS или таблица Aethryn Script. */
function asArray(value) {
  if (Array.isArray(value)) return value;
  if (isTable(value)) {
    const result = [];
    const length = rawLength(value);
    for (let i = 1; i <= length; i++) result.push(rawGet(value, i));
    return result;
  }
  return [];
}

/**
 * Опции стены для `aeth.draw.wall3d` / `aeth.draw.walls3d`.
 * Если заданы `defaults`, недостающие поля берутся из них.
 */
/** Соответствие имён опций Lua (snake_case) и внутренних (camelCase). */
const OPTION_KEYS = {
  texture_scale: 'textureScale',
  density_range: 'densityRange',
  density_fade: 'densityFade',
  density_chars: 'densityChars',
};

function wallOptions(options, defaults = null) {
  const pick = (key, fallback) => {
    const value = get(options, key, null);
    if (value !== null) return value;
    if (defaults) {
      // defaults — обычный JS-объект (уже разобранные опции)
      const inherited = typeof defaults === 'object' && !(defaults instanceof Map)
        ? (defaults[OPTION_KEYS[key] ?? key] ?? null)
        : get(defaults, key, null);
      if (inherited !== null && inherited !== undefined) return inherited;
    }
    return fallback;
  };
  const textureValue = get(options, 'texture', null);
  return {
    floor: Number(pick('floor', 0)),
    ceiling: Number(pick('ceiling', 3)),
    color: colorFromLua(pick('color', null)),
    texture: textureValue !== null ? textureFromLua(textureValue) : (defaults ? defaults.texture : null),
    textureScale: Number(pick('texture_scale', 1)),
    brightness: Number(pick('brightness', 1)),
    density: pick('density', true) !== false,
    densityRange: Number(pick('density_range', 40)),
    densityFade: Number(pick('density_fade', 0.5)),
    densityChars: charList(pick('density_chars', null)),
    ch: (() => {
      const value = pick('ch', null);
      return value === null ? null : String(value);
    })(),
  };
}

/** Список символов из Lua-таблицы (массива) или JS-массива. */
function charList(value) {
  if (Array.isArray(value)) return value.map((ch) => String(ch));
  if (!isTable(value)) return [];
  const length = rawGet(value, 'n');
  const count = typeof length === 'number' ? length : value.array.length;
  const result = [];
  for (let i = 1; i <= count; i++) result.push(String(rawGet(value, i)));
  return result;
}

/**
 * Текстура для 3D-граней: спрайт (из `aeth.sprite.create`), строка с ASCII-артом
 * или таблица `{ rows = {...} }`.
 */
function textureFromLua(value) {
  if (!value) return null;
  if (isTable(value)) {
    const sprite = rawGet(value, '__sprite');
    if (sprite) return sprite;
    const rows = getArray(value, 'rows').map((row) => String(row));
    if (rows.length) return parseSprite(rows.join('\n'));
    return null;
  }
  if (typeof value === 'string') return parseSprite(value);
  return null;
}

/** Опции плоскости (пол/потолок) для `aeth.draw.floor3d` / `ceiling3d`. */
function planeOptions(options) {
  const limit = get(options, 'limit', null);
  let bounds = null;
  if (isTable(limit)) {
    bounds = {
      minX: getNumber(limit, 'min_x', -Infinity),
      maxX: getNumber(limit, 'max_x', Infinity),
      minZ: getNumber(limit, 'min_z', -Infinity),
      maxZ: getNumber(limit, 'max_z', Infinity),
    };
  }
  const fill = get(options, 'ch', null);
  return {
    texture: textureFromLua(get(options, 'texture', null)),
    tile: getNumber(options, 'tile', 2),
    color: colorFromLua(get(options, 'color', null)),
    color2: colorFromLua(get(options, 'color2', null)),
    checker: Boolean(get(options, 'checker', false)),
    ch: fill === null ? ' ' : String(fill),
    brightness: getNumber(options, 'brightness', 1),
    density: get(options, 'density', true) !== false,
    densityRange: getNumber(options, 'density_range', 40),
    densityFade: getNumber(options, 'density_fade', 0.5),
    densityChars: charList(get(options, 'density_chars', null)),
    limit: bounds,
  };
}

function meshToLua(mesh) {
  const result = new LuaTable();
  rawSet(result, '__mesh', mesh);
  rawSet(result, 'vertex_count', mesh.vertices.length);
  rawSet(result, 'edge_count', mesh.edges.length);
  rawSet(result, 'face_count', mesh.faces.length);
  return result;
}

function meshFromLua(value) {
  if (!value) return null;
  if (isTable(value)) return rawGet(value, '__mesh');
  return value;
}

export function cubeMesh(size = 1) {
  const s = size / 2;
  const vertices = [
    { x: -s, y: -s, z: -s },
    { x: s, y: -s, z: -s },
    { x: s, y: s, z: -s },
    { x: -s, y: s, z: -s },
    { x: -s, y: -s, z: s },
    { x: s, y: -s, z: s },
    { x: s, y: s, z: s },
    { x: -s, y: s, z: s },
  ];
  const edges = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const faces = [
    { indices: [0, 1, 2, 3], color: [90, 110, 160] },
    { indices: [4, 5, 6, 7], color: [160, 120, 90] },
    { indices: [0, 1, 5, 4], color: [120, 160, 110] },
    { indices: [3, 2, 6, 7], color: [160, 110, 130] },
    { indices: [1, 2, 6, 5], color: [130, 130, 170] },
    { indices: [0, 3, 7, 4], color: [140, 140, 140] },
  ];
  return { vertices, edges, faces };
}

// --- векторы ----------------------------------------------------------------

function makeVec2(x = 0, y = 0) {
  const result = new LuaTable();
  rawSet(result, 'x', x);
  rawSet(result, 'y', y);
  result.metatable = table({
    __index: table({
      add: function* add(...args) {
        const self = args[0];
        const other = args[1];
        return [makeVec2(rawGet(self, 'x') + rawGet(other, 'x', 0), rawGet(self, 'y') + rawGet(other, 'y', 0))];
      },
      sub: function* sub(...args) {
        const self = args[0];
        const other = args[1];
        return [makeVec2(rawGet(self, 'x') - rawGet(other, 'x', 0), rawGet(self, 'y') - rawGet(other, 'y', 0))];
      },
      mul: function* mul(...args) {
        const self = args[0];
        const factor = Number(args[1] ?? 1);
        return [makeVec2(rawGet(self, 'x') * factor, rawGet(self, 'y') * factor)];
      },
      length: function* length(...args) {
        const self = args[0];
        return [Math.hypot(rawGet(self, 'x'), rawGet(self, 'y'))];
      },
      dot: function* dot(...args) {
        const self = args[0];
        const other = args[1];
        return [rawGet(self, 'x') * rawGet(other, 'x', 0) + rawGet(self, 'y') * rawGet(other, 'y', 0)];
      },
    }),
    __tostring: function* tostring(self) {
      return [`vec2(${rawGet(self, 'x')}, ${rawGet(self, 'y')})`];
    },
  });
  return result;
}

function makeVec3(x = 0, y = 0, z = 0) {
  const result = new LuaTable();
  rawSet(result, 'x', x);
  rawSet(result, 'y', y);
  rawSet(result, 'z', z);
  result.metatable = table({
    __index: table({
      add: function* add(...args) {
        const self = args[0];
        const other = args[1];
        return [makeVec3(rawGet(self, 'x') + rawGet(other, 'x', 0), rawGet(self, 'y') + rawGet(other, 'y', 0), rawGet(self, 'z') + rawGet(other, 'z', 0))];
      },
      sub: function* sub(...args) {
        const self = args[0];
        const other = args[1];
        return [makeVec3(rawGet(self, 'x') - rawGet(other, 'x', 0), rawGet(self, 'y') - rawGet(other, 'y', 0), rawGet(self, 'z') - rawGet(other, 'z', 0))];
      },
      mul: function* mul(...args) {
        const self = args[0];
        const factor = Number(args[1] ?? 1);
        return [makeVec3(rawGet(self, 'x') * factor, rawGet(self, 'y') * factor, rawGet(self, 'z') * factor)];
      },
      div: function* div(...args) {
        const self = args[0];
        const divisor = Number(args[1] ?? 1) || 1;
        return [makeVec3(rawGet(self, 'x') / divisor, rawGet(self, 'y') / divisor, rawGet(self, 'z') / divisor)];
      },
      dot: function* dot(...args) {
        const self = args[0];
        const other = args[1];
        return [rawGet(self, 'x') * rawGet(other, 'x', 0)
          + rawGet(self, 'y') * rawGet(other, 'y', 0)
          + rawGet(self, 'z') * rawGet(other, 'z', 0)];
      },
      cross: function* cross(...args) {
        const self = args[0];
        const other = args[1];
        const result = vecCross(
          vec3(rawGet(self, 'x'), rawGet(self, 'y'), rawGet(self, 'z')),
          vec3(rawGet(other, 'x', 0), rawGet(other, 'y', 0), rawGet(other, 'z', 0)),
        );
        return [makeVec3(result.x, result.y, result.z)];
      },
      length: function* length(...args) {
        const self = args[0];
        return [vecLength(vec3(rawGet(self, 'x'), rawGet(self, 'y'), rawGet(self, 'z')))];
      },
      normalize: function* normalize(...args) {
        const self = args[0];
        const result = vecNormalize(vec3(rawGet(self, 'x'), rawGet(self, 'y'), rawGet(self, 'z')));
        return [makeVec3(result.x, result.y, result.z)];
      },
      distance: function* distance(...args) {
        const self = args[0];
        const other = args[1];
        return [vecDistance(
          vec3(rawGet(self, 'x'), rawGet(self, 'y'), rawGet(self, 'z')),
          vec3(rawGet(other, 'x', 0), rawGet(other, 'y', 0), rawGet(other, 'z', 0)),
        )];
      },
      lerp: function* lerp(...args) {
        const self = args[0];
        const other = args[1];
        const t = Number(args[2] ?? 0);
        const result = vecLerp(
          vec3(rawGet(self, 'x'), rawGet(self, 'y'), rawGet(self, 'z')),
          vec3(rawGet(other, 'x', 0), rawGet(other, 'y', 0), rawGet(other, 'z', 0)),
          t,
        );
        return [makeVec3(result.x, result.y, result.z)];
      },
    }),
    __tostring: function* tostring(self) {
      return [`vec3(${rawGet(self, 'x')}, ${rawGet(self, 'y')}, ${rawGet(self, 'z')})`];
    },
  });
  return result;
}

// --- камера -----------------------------------------------------------------

function makeCamera(options) {
  const result = new LuaTable();
  rawSet(result, 'mode', options.mode);
  rawSet(result, 'x', options.x);
  rawSet(result, 'y', options.y);
  rawSet(result, 'zoom', options.zoom);
  rawSet(result, 'px', options.px);
  rawSet(result, 'py', options.py);
  rawSet(result, 'pz', options.pz);
  rawSet(result, 'yaw', options.yaw);
  rawSet(result, 'pitch', options.pitch);
  rawSet(result, 'fov', options.fov);
  return result;
}

// --- физика -----------------------------------------------------------------

/**
 * Чтение поля объекта для физики.
 * Поддерживаются и «host-объекты» движка (сущности), и обычные таблицы
 * Aethryn Script ({ x = 0, y = 0, width = 1, height = 1 }).
 */
function field(object, name, fallback = 0) {
  if (!object) return fallback;
  if (isTable(object)) {
    const value = rawGet(object, name);
    return value === null ? fallback : value;
  }
  if (typeof object === 'object') {
    const value = object[name];
    return value === undefined || value === null ? fallback : value;
  }
  return fallback;
}

function boxesOverlap(a, b) {
  if (!a || !b) return false;
  const ax = Number(field(a, 'x', 0));
  const ay = Number(field(a, 'y', 0));
  const aw = Number(field(a, 'width', 1));
  const ah = Number(field(a, 'height', 1));
  const bx = Number(field(b, 'x', 0));
  const by = Number(field(b, 'y', 0));
  const bw = Number(field(b, 'width', 1));
  const bh = Number(field(b, 'height', 1));
  if (aw <= 0 || ah <= 0 || bw <= 0 || bh <= 0) return false;
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function circlesOverlap(a, b) {
  if (!a || !b) return false;
  const radiusA = Number(field(a, 'width', 1)) / 2;
  const radiusB = Number(field(b, 'width', 1)) / 2;
  const dx = (Number(field(a, 'x', 0)) + radiusA) - (Number(field(b, 'x', 0)) + radiusB);
  const dy = (Number(field(a, 'y', 0)) + radiusA) - (Number(field(b, 'y', 0)) + radiusB);
  return Math.hypot(dx, dy) < radiusA + radiusB;
}

/** Запись поля объекта (сущность или таблица). */
function setField(object, name, value) {
  if (!object) return;
  if (isTable(object)) {
    rawSet(object, name, value);
    return;
  }
  if (typeof object === 'object') object[name] = value;
}

// --- JSON -------------------------------------------------------------------

function toJsonValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(toJsonValue);
  if (isTable(value)) {
    const array = value.array;
    if (array.length && array.every((item) => item !== null && item !== undefined)) {
      return array.map(toJsonValue);
    }
    const result = {};
    for (const [key, item] of value.hash) {
      result[String(key)] = toJsonValue(item);
    }
    return result;
  }
  return String(value);
}

function fromJsonValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') return value;
  if (Array.isArray(value)) {
    const result = new LuaTable();
    value.forEach((item, index) => { result.array[index] = fromJsonValue(item); });
    return result;
  }
  const result = new LuaTable();
  for (const [key, item] of Object.entries(value)) {
    rawSet(result, key, fromJsonValue(item));
  }
  return result;
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export {
  table as luaTable,
  get as luaGet,
  getNumber as luaGetNumber,
  getString as luaGetString,
  getArray as luaGetArray,
  makeVec3,
  clamp,
  typeName,
};
