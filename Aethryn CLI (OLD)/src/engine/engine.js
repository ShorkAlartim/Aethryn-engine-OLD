import fs from 'node:fs';
import path from 'node:path';
import { createRuntime } from '../lang/runtime.js';
import { rawGet, rawSet, LuaTable, isTable } from '../lang/values.js';
import { LuaError } from '../lang/interpreter.js';
import { AethrynSyntaxError } from '../lang/diagnostics.js';
import { CellGrid } from './grid.js';
import { TerminalBackend } from './terminal.js';
import { InputState } from './input.js';
import { TimerManager } from './timer.js';
import { AudioManager } from './audio.js';
import { Scene } from './scene.js';
import { Renderer } from './renderer.js';
import { createEngineApi } from './api.js';
import { loadSpriteFile } from './sprite.js';

/**
 * Движок AETHRYN: цикл игры, сцена, рендеринг, ввод, звук, таймеры.
 */

export const AETHRYN_VERSION = '0.1.0';

export class Engine {
  constructor(options = {}) {
    this.version = AETHRYN_VERSION;
    this.projectRoot = options.projectRoot ?? process.cwd();
    this.title = options.title ?? 'AETHRYN';
    this.headless = options.headless ?? false;
    this.manageBackend = options.manageBackend ?? true;
    this.showHud = options.showHud ?? true;
    this.escapeToQuit = options.escapeToQuit ?? true;
    this.fixedStep = options.fixedStep ?? 1 / 60;
    this.maxFrameTime = options.maxFrameTime ?? 0.25;
    /**
     * Ограничение количества кадров в headless-режиме.
     * `null` — без ограничения, `0` — без шагов симуляции (только один кадр).
     */
    this.maxHeadlessFrames = options.maxHeadlessFrames
      ?? (options.headless ? (options.headlessFrames ?? 120) : null);

    this.backend = options.backend ?? new TerminalBackend({
      onResize: (size) => this.resize(size.width, size.height),
    });
    this.grid = new CellGrid(80, 24);
    this.renderer = new Renderer(this.grid);
    this.input = new InputState();
    this.timer = new TimerManager();
    this.audio = new AudioManager({ log: (level, message) => this.log(level, message) });
    this.scene = new Scene('main');
    this.scenes = new Map([['main', this.scene]]);

    this.logs = [];
    this.delta = 0;
    this.elapsed = 0;
    this.frame = 0;
    this.fps = 0;
    this.running = false;
    this.accumulator = 0;
    this.runtime = null;
    this.interpreter = null;
    this.hooks = { init: null, update: null, draw: null };
    this._fpsSamples = [];
  }

  // --- служебное -------------------------------------------------------------

  /** Текущая камера рендерера (2D/3D-параметры). */
  get camera() {
    return this.renderer.camera;
  }

  log(level, message) {
    const entry = { level, message: String(message), time: Date.now() };
    this.logs.push(entry);
    if (this.logs.length > 200) this.logs.shift();
    if (this.headless) {
      const prefix = level === 'error' ? '✖' : level === 'warn' ? '⚠' : '•';
      process.stdout.write(`${prefix} ${message}\n`);
    }
    return entry;
  }

  resolvePath(filePath) {
    if (path.isAbsolute(filePath)) return filePath;
    return path.resolve(this.projectRoot, filePath);
  }

  /** Поиск ресурса: assets/, затем корень проекта. */
  resolveAsset(filePath) {
    if (path.isAbsolute(filePath)) return filePath;
    const candidates = [
      path.resolve(this.projectRoot, 'assets', filePath),
      path.resolve(this.projectRoot, filePath),
      path.resolve(this.projectRoot, 'src', filePath),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) return candidate;
    }
    return candidates[0];
  }

  loadSprite(filePath) {
    const target = this.resolveAsset(filePath);
    if (!fs.existsSync(target)) {
      throw new LuaError(`спрайт не найден: ${filePath}`);
    }
    return loadSpriteFile(target, { name: path.basename(target) });
  }

  createScene(name) {
    const scene = new Scene(name);
    this.scenes.set(name, scene);
    this.scene = scene;
    return scene;
  }

  setCamera(camera) {
    if (!camera) return false;
    const read = (key, fallback) => {
      const value = isTable(camera) ? rawGet(camera, key) : camera[key];
      return value === null || value === undefined ? fallback : Number(value);
    };
    this.renderer.setCamera({
      mode: isTable(camera) ? (rawGet(camera, 'mode') ?? '2d') : '2d',
      x: read('x', 0),
      y: read('y', 0),
      zoom: read('zoom', 1),
      px: read('px', 0),
      py: read('py', 0),
      pz: read('pz', -8),
      yaw: read('yaw', 0),
      pitch: read('pitch', 0),
      fov: read('fov', 70),
    });
    return true;
  }

  cameraState() {
    const camera = this.renderer.camera;
    const result = new LuaTable();
    rawSet(result, 'mode', camera.mode);
    rawSet(result, 'x', camera.x);
    rawSet(result, 'y', camera.y);
    rawSet(result, 'zoom', camera.zoom);
    rawSet(result, 'px', camera.px);
    rawSet(result, 'py', camera.py);
    rawSet(result, 'pz', camera.pz);
    rawSet(result, 'yaw', camera.yaw);
    rawSet(result, 'pitch', camera.pitch);
    rawSet(result, 'fov', camera.fov);
    return result;
  }

  raycast2d(x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lengthSquared = dx * dx + dy * dy;
    for (const entity of this.scene.list()) {
      if (!entity.width || !entity.height) continue;
      let tMin = 0;
      let tMax = 1;
      let hit = true;
      for (const [origin, direction, low, high] of [
        [x1, dx, entity.x, entity.x + entity.width],
        [y1, dy, entity.y, entity.y + entity.height],
      ]) {
        if (Math.abs(direction) < 1e-9) {
          if (origin < low || origin > high) {
            hit = false;
            break;
          }
          continue;
        }
        let t1 = (low - origin) / direction;
        let t2 = (high - origin) / direction;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) {
          hit = false;
          break;
        }
      }
      if (hit && lengthSquared >= 0) return entity;
    }
    return null;
  }

  /**
   * Рейкаст в 3D: первая сущность на луче (по AABB сущности).
   * @returns {{entity: object, distance: number, x: number, y: number, z: number}|null}
   */
  raycast3d(x1, y1, z1, x2, y2, z2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dz = z2 - z1;
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (length < 1e-9) return null;
    const nx = dx / length;
    const ny = dy / length;
    const nz = dz / length;
    const origin = [x1, y1, z1];
    const direction = [nx, ny, nz];
    let best = null;

    for (const entity of this.scene.list()) {
      if (!entity.width || !entity.height || !entity.depth) continue;
      const low = [entity.x, entity.y, entity.z];
      const high = [entity.x + entity.width, entity.y + entity.height, entity.z + entity.depth];
      let tMin = 0;
      let tMax = length;
      let hit = true;
      for (let axis = 0; axis < 3; axis++) {
        const d = direction[axis];
        if (Math.abs(d) < 1e-9) {
          if (origin[axis] < low[axis] || origin[axis] > high[axis]) {
            hit = false;
            break;
          }
          continue;
        }
        let t1 = (low[axis] - origin[axis]) / d;
        let t2 = (high[axis] - origin[axis]) / d;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) {
          hit = false;
          break;
        }
      }
      if (!hit) continue;
      const distance = tMin;
      if (!best || distance < best.distance) {
        best = {
          entity,
          distance,
          x: x1 + nx * distance,
          y: y1 + ny * distance,
          z: z1 + nz * distance,
        };
      }
    }
    return best;
  }

  resize(width, height) {
    this.grid.resize(width, Math.max(3, height));
    this.width = this.grid.width;
    this.height = this.grid.height;
  }

  // --- запуск ----------------------------------------------------------------

  /**
   * Запускает игру.
   * @param {string} entryPath путь к файлу скрипта
   */
  async start(entryPath) {
    const source = fs.readFileSync(entryPath, 'utf8');
    this.runtime = createRuntime({
      projectRoot: this.projectRoot,
      output: (text) => this.log('info', text),
    });
    this.interpreter = this.runtime.interpreter;

    const api = createEngineApi(this);
    rawSet(this.interpreter.globals, 'aeth', api);
    this.runtime.modules.aeth = api;

    let chunk;
    try {
      chunk = this.interpreter.load(source, entryPath);
    } catch (error) {
      if (error instanceof AethrynSyntaxError) {
        throw new Error(`синтаксическая ошибка:\n${error.format()}`);
      }
      throw error;
    }

    await this.interpreter.runChunk(chunk, []);

    const globals = this.interpreter.globals;
    this.hooks = {
      init: rawGet(globals, 'init'),
      update: rawGet(globals, 'update'),
      draw: rawGet(globals, 'draw'),
    };

    const size = this.backend.getSize();
    this.resize(size.width, size.height);

    if (!this.headless && this.manageBackend) {
      this.backend.start();
      this.backend.setKeyHandler(this.input.handleKey);
    }

    if (this.hooks.init) {
      await this.interpreter.call(this.hooks.init, []);
    }

    // Если в скрипте нет игрового цикла — считаем его обычным скриптом:
    // выполняем один кадр и завершаем работу.
    if (!this.hooks.update && !this.hooks.draw) {
      await this.render();
      if (!this.headless && this.manageBackend) this.backend.stop();
      return;
    }

    await this.loop();
  }

  stop() {
    this.running = false;
  }

  async loop() {
    this.running = true;
    let last = performance.now();
    let frames = 0;

    while (this.running) {
      if (this.maxHeadlessFrames !== null && frames >= this.maxHeadlessFrames) {
        this.log('info', `headless: выполнено кадров — ${frames}`);
        this.running = false;
        break;
      }
      frames++;
      const now = performance.now();
      let frameTime = (now - last) / 1000;
      last = now;
      if (frameTime > this.maxFrameTime) frameTime = this.maxFrameTime;

      this._fpsSamples.push(frameTime);
      if (this._fpsSamples.length > 30) this._fpsSamples.shift();
      const average = this._fpsSamples.reduce((sum, value) => sum + value, 0) / this._fpsSamples.length;
      this.fps = average > 0 ? Math.round(1 / average) : 0;

      this.input.beginFrame(Date.now());

      if (this.escapeToQuit && this.input.wasPressed('escape')) {
        this.log('info', 'выход по Escape');
        this.running = false;
        break;
      }
      if (this.input.wasPressed('ctrl+c')) {
        this.running = false;
        break;
      }

      this.accumulator += this.headless ? this.fixedStep : frameTime;
      let steps = 0;
      while (this.accumulator >= this.fixedStep && steps < 5) {
        this.accumulator -= this.fixedStep;
        steps++;
        this.delta = this.fixedStep;
        this.elapsed += this.fixedStep;
        this.frame++;

        const due = this.timer.update(this.fixedStep);
        for (const callback of due) {
          await this.interpreter.call(callback, []);
        }

        if (this.hooks.update) {
          await this.interpreter.call(this.hooks.update, [this.fixedStep]);
        }
        this.scene.update(this.fixedStep);
      }

      await this.render();

      // В headless-режиме не ждём: прогоняем кадры максимально быстро.
      if (!this.headless) await sleep(1000 / 60);
    }

    if (!this.headless && this.manageBackend) {
      this.backend.stop();
    }
  }

  async render() {
    this.renderer.begin();

    for (const entity of this.scene.list()) {
      if (entity.sprite) {
        this.renderer.drawSprite(entity.sprite, entity.x, entity.y, {
          scale: entity.scale,
          color: entity.color,
        });
      } else if (entity.mesh) {
        this.renderer.drawMesh(entity.mesh, {
          x: entity.x,
          y: entity.y,
          z: entity.z,
          rotation: entity.rotation,
          scale: entity.scale,
          color: entity.color,
        });
      }
    }

    if (this.hooks.draw) {
      await this.interpreter.call(this.hooks.draw, []);
    }

    if (this.showHud) this.drawHud();

    if (!this.headless) {
      this.backend.render(this.grid);
    }
  }

  drawHud() {
    const y = this.grid.height - 1;
    const width = this.grid.width;
    const fps = String(this.fps).padStart(3, ' ');
    const entities = String(this.scene.entities.size).padStart(3, ' ');
    const left = `${this.title}  ${fps} fps  сущностей: ${entities}`;
    this.grid.text(0, y, left.slice(0, width), [150, 150, 170]);

    const lastLog = this.logs[this.logs.length - 1];
    if (lastLog) {
      const color = lastLog.level === 'error' ? [255, 120, 120]
        : lastLog.level === 'warn' ? [255, 210, 100] : [180, 180, 200];
      const message = lastLog.message.slice(0, Math.max(0, width - 24));
      this.grid.text(width - message.length - 2, y, message, color);
    }
  }
}

export function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
