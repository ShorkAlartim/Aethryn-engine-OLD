import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Engine } from '../src/engine/engine.js';

/** Бэкенд-заглушка: ничего не рисует, размер фиксированный. */
class NullBackend {
  constructor() {
    this.size = { width: 80, height: 24 };
  }
  getSize() { return this.size; }
  start() {}
  stop() {}
  setKeyHandler() {}
  render() {}
}

function makeProject(source) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aethryn-engine-'));
  fs.mkdirSync(path.join(directory, 'src'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'project.aeth'), 'name = "test"\nentry = "src/main.aeth"\n');
  fs.writeFileSync(path.join(directory, 'src', 'main.aeth'), source);
  return directory;
}

test('движок: игра с update/draw выполняется в headless-режиме', async () => {
  const directory = makeProject(`
    local ticks = 0
    function init() aeth.log.info("старт") end
    function update(dt) ticks = ticks + 1 end
    function draw() aeth.draw.text(0, 0, "кадр") end
  `);
  const engine = new Engine({ projectRoot: directory, headless: true, backend: new NullBackend() });
  await engine.start(path.join(directory, 'src', 'main.aeth'));
  assert.equal(engine.frame, 120);
  assert.equal(engine.running, false);
  assert.ok(engine.logs.some((entry) => entry.message === 'старт'));
  fs.rmSync(directory, { recursive: true, force: true });
});

test('движок: число кадров в headless-режиме ограничивается', async () => {
  const directory = makeProject(`
    function update(dt) end
    function draw() end
  `);
  const engine = new Engine({
    projectRoot: directory,
    headless: true,
    backend: new NullBackend(),
    maxHeadlessFrames: 7,
  });
  await engine.start(path.join(directory, 'src', 'main.aeth'));
  assert.equal(engine.frame, 7);
  fs.rmSync(directory, { recursive: true, force: true });
});

test('движок: скрипт без update/draw выполняется один раз', async () => {
  const directory = makeProject('aeth.log.info("одноразовый")');
  const engine = new Engine({ projectRoot: directory, headless: true, backend: new NullBackend() });
  await engine.start(path.join(directory, 'src', 'main.aeth'));
  assert.equal(engine.frame, 0);
  assert.ok(engine.logs.some((entry) => entry.message === 'одноразовый'));
  fs.rmSync(directory, { recursive: true, force: true });
});

test('движок: ошибка скрипта прерывает запуск', async () => {
  const directory = makeProject('error("сломалось")');
  const engine = new Engine({ projectRoot: directory, headless: true, backend: new NullBackend() });
  await assert.rejects(() => engine.start(path.join(directory, 'src', 'main.aeth')));
  fs.rmSync(directory, { recursive: true, force: true });
});

test('движок: API aeth доступен скрипту', async () => {
  const directory = makeProject(`
    function init()
      local entity = aeth.entity.create{ name = "box", x = 1, y = 2, width = 1, height = 1 }
      aeth.log.info("сущностей: " .. aeth.entity.count())
      aeth.scene.destroy(entity)
    end
  `);
  const engine = new Engine({ projectRoot: directory, headless: true, backend: new NullBackend() });
  await engine.start(path.join(directory, 'src', 'main.aeth'));
  assert.ok(engine.logs.some((entry) => entry.message === 'сущностей: 1'));
  assert.equal(engine.scene.entities.size, 0);
  fs.rmSync(directory, { recursive: true, force: true });
});
