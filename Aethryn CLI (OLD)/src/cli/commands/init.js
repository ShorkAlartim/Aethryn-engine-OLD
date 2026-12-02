import fs from 'node:fs';
import path from 'node:path';
import { success, info, paint, heading } from '../utils.js';

/**
 * `aethryn init` — создаёт новый проект.
 */

const MANIFEST = `-- Манифест проекта AETHRYN
-- Описание игры и параметры окна.
name = "%NAME%"
version = "0.1.0"
entry = "src/main.aeth"
title = "%TITLE%"
width = 120
height = 32
`;

const MAIN = `-- AETHRYN: точка входа в игру.
-- Здесь описываются функции, которые движок вызывает сам:
--   init()   — один раз при запуске
--   update(dt) — каждый игровой шаг (dt — секунды)
--   draw()   — каждый кадр (для дополнительной отрисовки)

local Player = require("game.player")

local player
local enemies = {}
local score = 0
local spawnTimer = 0

function init()
  local hero = aeth.sprite.load("sprites/hero.spr")
  player = Player.new(hero)

  for i = 1, 3 do
    local enemy = aeth.entity.create{
      name = "enemy",
      x = -20 + i * 14,
      y = (i % 2 == 0) and 4 or -4,
      sprite = aeth.sprite.load("sprites/enemy.spr"),
      width = 1,
      height = 1,
      tags = { "enemy" },
    }
    enemy.vx = -2
    table.insert(enemies, enemy)
  end

  aeth.camera.set(aeth.camera.create{ mode = "2d", x = 0, y = 0, zoom = 1 })
  aeth.log.info("Игра «%NAME%» запущена")
end

function update(dt)
  player:update(dt)

  for _, enemy in ipairs(enemies) do
    enemy.x = enemy.x + enemy.vx * dt
    if enemy.x < -40 then enemy.x = 40 end
    if enemy.x > 40 then enemy.x = -40 end
    if aeth.physics.overlap(player.entity, enemy) then
      score = score + 1
      enemy.x = 40
      aeth.audio.tone(660, 80)
    end
  end

  spawnTimer = spawnTimer + dt
  if spawnTimer > 2 then
    spawnTimer = 0
    aeth.log.info("Очков: " .. score)
  end
end

function draw()
  aeth.draw.text(player.entity.x, player.entity.y + 3, "Очки: " .. score, "#ffd166")
  aeth.draw.screen_text(2, 1, "Управление: A/D или ←/→ — движение, Esc — выход", "#8899aa")
end
`;

const PLAYER = `-- Игрок: маленький модуль со своим состоянием.
local Player = {}
Player.__index = Player

function Player.new(sprite)
  local entity = aeth.entity.create{
    name = "player",
    x = 0,
    y = 0,
    sprite = sprite,
    width = 1,
    height = 1,
    tags = { "player" },
  }
  return setmetatable({ entity = entity, speed = 14 }, Player)
end

function Player:update(dt)
  local axis = aeth.input.axis("horizontal")
  self.entity.x = self.entity.x + axis * self.speed * dt
  self.entity.x = math.max(-35, math.min(35, self.entity.x))
end

return Player
`;

const HERO_SPRITE = `# Спрайт героя (ASCII-арт).
# Символ '.' — прозрачный, остальные символы рисуются цветом.
color H = #ffd166
color E = #2b2d42

..H..
.HHH.
HEHEH
.HHH.
..H..
`;

const ENEMY_SPRITE = `# Спрайт врага.
color M = #ef476f
color E = #2b2d42

.MM.
MM.MM
.MM.
`;

const README = `# %TITLE%

Игра на движке **AETHRYN** (язык Aethryn Script, синтаксис как в Lua).

## Запуск

\`\`\`bash
aethryn run
\`\`\`

## Структура

- \`project.aeth\` — манифест проекта (имя, точка входа, размер окна).
- \`src/main.aeth\` — точка входа: функции \`init()\`, \`update(dt)\`, \`draw()\`.
- \`src/game/player.aeth\` — игровой модуль (подключается через \`require\`).
- \`assets/sprites/*.spr\` — ASCII-спрайты.

## Управление

- \`A\`/\`D\` или \`←\`/\`→\` — движение
- \`Esc\` — выход из игры
`;

const GITIGNORE = `dist/
saves/
node_modules/
*.log
`;

export async function run({ args, flags, cwd }) {
  const name = args[0] ?? path.basename(cwd);
  const title = flags.title ?? name;
  const template = flags.template ?? 'full';
  const target = path.resolve(cwd, name);

  if (fs.existsSync(target) && fs.readdirSync(target).length > 0) {
    process.stderr.write(`${paint('red', '✖')} каталог «${name}» уже существует и не пуст\n`);
    process.exitCode = 1;
    return;
  }

  const files = {
    'project.aeth': MANIFEST.replaceAll('%NAME%', name).replaceAll('%TITLE%', title),
    'src/main.aeth': MAIN.replaceAll('%NAME%', name),
    'assets/sprites/hero.spr': HERO_SPRITE,
    'README.md': README.replaceAll('%TITLE%', title),
    '.gitignore': GITIGNORE,
  };
  if (template !== 'minimal') {
    files['src/game/player.aeth'] = PLAYER;
    files['assets/sprites/enemy.spr'] = ENEMY_SPRITE;
  }

  heading(`Создаю проект «${name}»`);
  for (const [relative, content] of Object.entries(files)) {
    const full = path.join(target, relative);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
    info(`создан ${paint('cyan', relative)}`);
  }

  process.stdout.write('\n');
  success(`Проект готов: ${paint('bold', path.relative(cwd, target) || name)}`);
  info(`Запуск: ${paint('cyan', `cd ${name} && aethryn run`)}`);
}
