# AETHRYN

**AETHRYN** — игровой движок, написанный с нуля: свой язык программирования **Aethryn Script**
(синтаксис как в Lua), 2D- и 3D-рендеринг прямо в терминале, CLI и терминальная студия (TUI).

```
┌──────────────────────────────────────────────┐
│  AETHRYN 0.1.0 — игровой движок с нуля      │
│  · свой язык (Lua-подобный синтаксис)       │
│  · 2D и 3D в терминале                      │
│  · ASCII-спрайты и палитры                  │
│  · CLI + терминальная студия                │
└──────────────────────────────────────────────┘
```

---

## Возможности

| Область | Что умеет уже сейчас |
|---|---|
| **Язык** | Lua-совместимый синтаксис: функции, замыкания, методы, varargs, несколько возвратов, таблицы, метатаблицы, корутины, `goto`/метки, шаблоны Lua (`string.find/match/gmatch/gsub`) |
| **2D** | ASCII-спрайты с палитрами, камера с зумом, прямоугольники, линии, текст, HUD |
| **3D** | Перспективная камера; два режима: каркас (меши, шейды глубины) и **сплошной** (стены с текстурами, пол/потолок, биллборды, z-буфер) |
| **Физика** | AABB и круги, `raycast2d`, `raycast3d`, разрешение пересечений |
| **Ввод** | Клавиатура с учётом повторов: несколько клавиш одновременно, «оси» движения, мгновенное нажатие, Shift |
| **Звук** | Тон/сигнал терминала, мелодии, воспроизведение файлов через системный плеер |
| **Проект** | Манифест, модули через `require`, ASCII-ассеты, тесты, сборка в `dist/` |
| **Инструменты** | CLI из 14 команд, REPL, терминальная студия с редактором и запуском игры |

Подробный список и планы — в [docs/10-вопросы-и-планы.md](docs/10-вопросы-и-планы.md).

---

## Установка

Требуется **Node.js 20 или новее** (проверено на Node.js 26). Других зависимостей нет.

```bash
git clone <репозиторий> aethryn
cd aethryn
npm link            # появится команда `aethryn`
# или без установки:
node bin/aethryn.js --help
```

### Если `npm link` ругается на `EACCES`

Значит, глобальный префикс npm указывает в системный каталог (`/usr/lib/node_modules`)
и нужен `root`. Поставьте npm в пользовательский каталог — `sudo` не понадобится:

```bash
npm config set prefix "$HOME/.local"
mkdir -p "$HOME/.local/bin"
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc   # для zsh — ~/.zshrc
source ~/.bashrc
npm link
```

Подробно — в [docs/01-быстрый-старт.md](docs/01-быстрый-старт.md).

Проверка окружения:

```bash
aethryn doctor
```

---

## Быстрый старт

```bash
aethryn init my-game      # создать проект
cd my-game
aethryn run               # запустить игру
```

Структура созданного проекта:

```
my-game/
├── project.aeth          # манифест: имя, точка входа, размер окна
├── src/
│   ├── main.aeth         # init() / update(dt) / draw()
│   └── game/player.aeth  # игровой модуль (require("game.player"))
├── assets/sprites/       # ASCII-спрайты .spr
└── README.md
```

---

## Пример игры (Aethryn Script)

```lua
-- src/main.aeth
local Player = require("game.player")

local player
local enemies = {}
local score = 0

function init()
  local hero = aeth.sprite.load("sprites/hero.spr")
  player = Player.new(hero)

  for i = 1, 3 do
    table.insert(enemies, aeth.entity.create{
      name = "enemy",
      x = -20 + i * 14,
      y = (i % 2 == 0) and 4 or -4,
      sprite = aeth.sprite.load("sprites/enemy.spr"),
      width = 1,
      height = 1,
      tags = { "enemy" },
    })
  end

  aeth.camera.set(aeth.camera.create{ mode = "2d", x = 0, y = 0, zoom = 1 })
  aeth.log.info("Игра запущена")
end

function update(dt)
  player:update(dt)

  for _, enemy in ipairs(enemies) do
    enemy.x = enemy.x + enemy.vx * dt
    if aeth.physics.overlap(player.entity, enemy) then
      score = score + 1
      enemy.x = 40
      aeth.audio.tone(660, 80)
    end
  end
end

function draw()
  aeth.draw.text(player.entity.x, player.entity.y + 3, "Очки: " .. score, "#ffd166")
  aeth.draw.screen_text(2, 1, "A/D — движение, Esc — выход", "#8899aa")
end
```

Тот же код на «чистом Lua» переносится почти без изменений — язык создан с совместимостью.

---

## Команды CLI

| Команда | Назначение |
|---|---|
| `aethryn init [имя]` | создать новый проект |
| `aethryn new <тип> <имя>` | создать файл по шаблону (`script`, `module`, `scene`, `sprite`, `test`) |
| `aethryn run [файл]` | запустить скрипт или игру проекта |
| `aethryn play` | запустить игру проекта |
| `aethryn check [файлы]` | проверить синтаксис скриптов |
| `aethryn repl` | интерактивный интерпретатор |
| `aethryn build` | собрать проект в `dist/` |
| `aethryn test` | запустить тесты из `test/` |
| `aethryn studio` | открыть терминальную студию |
| `aethryn doctor` | диагностика окружения |
| `aethryn docs [тема]` | документация на русском |
| `aethryn stdlib [модуль]` | справочник стандартной библиотеки |
| `aethryn version` | версия движка |
| `aethryn help [команда]` | справка |

Полезные опции: `--headless` (без графики), `--frames N` (сколько кадров в headless-режиме),
`--width N --height N`, `--no-hud`, `--project путь`.

---

## Документация

| Документ | О чём |
|---|---|
| [STATUS.md](STATUS.md) | **текущее состояние: что готово, а что нет** |
| [01. Быстрый старт](docs/01-быстрый-старт.md) | установка, первый проект, запуск, типичные ошибки |
| [02. Структура проекта](docs/02-структура-проекта.md) | манифест, модули, ассеты, соглашения |
| [03. Язык Aethryn Script](docs/03-язык-aethryn-script.md) | полный справочник языка |
| [04. API движка](docs/04-api-движка.md) | все вызовы `aeth.*` |
| [05. CLI](docs/05-cli.md) | команды и опции |
| [06. Студия TUI](docs/06-студия-tui.md) | редактор, запуск, горячие клавиши |
| [07. Рендеринг](docs/07-рендеринг.md) | 2D и 3D, ASCII-спрайты, камеры |
| [08. Физика](docs/08-физика.md) | столкновения, лучи, игровой цикл |
| [09. Примеры](docs/09-примеры.md) | разбор примеров из `examples/` |
| [10. Вопросы и планы](docs/10-вопросы-и-планы.md) | **что можно делать и что будет поддерживаться** |
| [11. Разработка движка](docs/11-разработка-движка.md) | архитектура, расширение, тесты |
| [12. Совместимость с Lua](docs/12-совместимость-с-lua.md) | таблица соответствия Lua 5.4 |
| [Шпаргалка](docs/шпаргалка.md) | всё самое важное на одной странице |

---

## Примеры игр

В каталоге `examples/` лежат готовые проекты:

```bash
aethryn run examples/pong          # аркада
aethryn run examples/platformer    # платформер с гравитацией
aethryn run examples/roguelike     # процедурный рогалик
aethryn run examples/3d-wireframe  # 3D-каркас
aethryn run examples/doom-like     # 3D-гулянка в духе Doom
```

### «Гулянка» — `examples/doom-like`

3D-шутер, целиком в терминале: коридоры, двери с ключами, монстры, оружие,
аптечки, миникарта.

```bash
aethryn run examples/doom-like
```

**Управление:** `W`/`S` — вперёд/назад, `A`/`D` — в сторону, `←`/`→` или `Q`/`E` —
обзор, `↑`/`↓` — наклон взгляда, `пробел` — огонь, `1`/`2` — пистолет/дробовик,
`R` — перезарядка, `Shift` — бег, `Esc` — выход. Клавиши можно жать одновременно.

**Цель:** найти три ключа (синий, красный, жёлтый), открыть три двери,
уничтожить всех монстров и дойти до выхода.

Игра использует сплошной 3D-рендер движка (`wall3d`/`walls3d`, `floor3d`,
`ceiling3d`, `billboard3d`), z-буфер и рейкаст выстрела (`raycast3d`).
Разбор — в [docs/09-примеры.md](docs/09-примеры.md).

---

## Архитектура

```
bin/aethryn.js          точка входа CLI
src/index.js            публичный экспорт пакета (можно использовать как библиотеку)
src/lang/               Aethryn Script: лексер, парсер, интерпретатор, stdlib, шаблоны Lua
src/engine/             ядро: цикл, сцена, рендер (2D/3D), ввод, звук, таймеры, API
src/cli/                команды CLI и терминальная студия (TUI)
tests/                  тесты (node --test)
docs/                   документация на русском языке
examples/               примеры игр
```

Подробности — в [docs/11-разработка-движка.md](docs/11-разработка-движка.md).

### Использование как библиотека

```js
import { Engine, createRuntime } from 'aethryn';

const engine = new Engine({ projectRoot: './my-game', headless: true });
await engine.start('src/main.aeth');
```

---

## Тесты

```bash
npm test                # node --test tests/  →  110 тестов
```

Тесты покрывают лексер, парсер, интерпретатор, стандартную библиотеку, движок
(включая 3D-рендер, z-буфер, рейкаст и ввод с несколькими клавишами), CLI, REPL
и **все пять примеров** — поведение игр проверяется автоматически.

---

## Лицензия

MIT.
