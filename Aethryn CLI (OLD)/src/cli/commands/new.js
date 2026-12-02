import fs from 'node:fs';
import path from 'node:path';
import { success, info, paint } from '../utils.js';

/**
 * `aethryn new` — создаёт файлы по шаблону.
 */

const TEMPLATES = {
  script: {
    extension: '.aeth',
    content: `-- %NAME%: описание скрипта.
-- Доступен API движка: aeth.log, aeth.time, aeth.input и другие.

function init()
  aeth.log.info("%NAME% запущен")
end

function update(dt)
  -- Здесь логика игры
end

function draw()
  -- Здесь дополнительная отрисовка
end
`,
  },
  module: {
    extension: '.aeth',
    content: `-- %NAME%: игровой модуль.
local %PASCAL% = {}
%PASCAL%.__index = %PASCAL%

function %PASCAL%.new()
  return setmetatable({ value = 0 }, %PASCAL%)
end

function %PASCAL%:update(dt)
  self.value = self.value + dt
end

return %PASCAL%
`,
  },
  scene: {
    extension: '.aeth',
    content: `-- %NAME%: сцена уровня.
local scene = {}

function scene.build()
  local player = aeth.entity.create{
    name = "player",
    x = 0,
    y = 0,
    sprite = aeth.sprite.load("sprites/hero.spr"),
    width = 1,
    height = 1,
  }
  return { player = player }
end

function scene.update(dt)
  -- логика уровня
end

return scene
`,
  },
  sprite: {
    extension: '.spr',
    content: `# %NAME%: ASCII-спрайт.
color X = #ffffff

.XX.
XXXX
.XX.
`,
  },
  test: {
    extension: '.aeth',
    content: `-- %NAME%: тест.
-- Тесты лежат в каталоге test/ и запускаются командой `+"`aethryn test`"+`.
local assert = assert

assert(1 + 1 == 2, "математика сломалась")
assert("abc":upper() == "ABC", "строки сломались")

print("тест %NAME%: OK")
`,
  },
};

function pascalCase(name) {
  return name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('');
}

export async function run({ args, flags, cwd }) {
  const type = args[0] ?? 'script';
  const name = args[1];

  if (!name) {
    process.stderr.write(`${paint('red', '✖')} укажите имя: aethryn new ${type} <имя>\n`);
    process.exitCode = 1;
    return;
  }

  const template = TEMPLATES[type];
  if (!template) {
    process.stderr.write(`${paint('red', '✖')} неизвестный шаблон «${type}»\n`);
    process.stderr.write(`${paint('gray', `Доступные: ${Object.keys(TEMPLATES).join(', ')}`)}\n`);
    process.exitCode = 1;
    return;
  }

  const directory = flags.dir
    ? path.resolve(cwd, String(flags.dir))
    : (type === 'test' ? path.resolve(cwd, 'test') : path.resolve(cwd, 'src'));
  fs.mkdirSync(directory, { recursive: true });

  const fileName = name.endsWith(template.extension) ? name : `${name}${template.extension}`;
  const target = path.join(directory, fileName);
  if (fs.existsSync(target)) {
    process.stderr.write(`${paint('red', '✖')} файл «${fileName}» уже существует\n`);
    process.exitCode = 1;
    return;
  }

  const content = template.content
    .replaceAll('%NAME%', path.basename(fileName, template.extension))
    .replaceAll('%PASCAL%', pascalCase(path.basename(fileName, template.extension)));

  fs.writeFileSync(target, content, 'utf8');
  success(`создан ${paint('cyan', path.relative(cwd, target))}`);
  info(`Открыть в студии: ${paint('cyan', 'aethryn studio')}`);
}
