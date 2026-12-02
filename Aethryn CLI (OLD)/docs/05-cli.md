# CLI AETHRYN

```
aethryn <команда> [опции]
```

Полный список: `aethryn help`. Ниже — подробности.

---

## `aethryn init [имя]`

Создаёт новый проект.

```bash
aethryn init my-game
aethryn init my-game --title "Моя игра"
aethryn init my-game --template minimal   # без модулей и врагов
```

| Опция | Описание |
|---|---|
| `--title "..."` | заголовок игры в манифесте |
| `--template minimal` | только `project.aeth` и `src/main.aeth` |

Результат:

```
my-game/
├── project.aeth
├── src/main.aeth
├── src/game/player.aeth
├── assets/sprites/hero.spr
├── assets/sprites/enemy.spr
├── README.md
└── .gitignore
```

---

## `aethryn new <тип> <имя>`

Создаёт файл по шаблону в каталоге `src/` (для `test` — в `test/`).

| Тип | Расширение | Куда |
|---|---|---|
| `script` | `.aeth` | `src/` |
| `module` | `.aeth` | `src/` |
| `scene` | `.aeth` | `src/` |
| `sprite` | `.spr` | `src/` |
| `test` | `.aeth` | `test/` |

```bash
aethryn new module boss
aethryn new sprite alien --dir assets/sprites
aethryn new test damage
```

Опция `--dir путь` переопределяет каталог.

---

## `aethryn run [файл|каталог]`

Запускает скрипт или игру.

```bash
aethryn run                       # проект из текущего каталога
aethryn run src/main.aeth         # конкретный файл
aethryn run examples/pong         # каталог проекта
aethryn run --headless            # без графики
aethryn run --headless --frames 60   # 60 кадров и выход
aethryn run --width 100 --height 30
aethryn run --no-hud              # без нижней строки состояния
aethryn run --title "Мой запуск"  # переопределить заголовок
```

| Опция | Описание |
|---|---|
| `--headless` | не включать терминальный режим (для CI, отладки, тестов) |
| `--frames N` | сколько кадров отрисовать в headless-режиме (по умолчанию 120) |
| `--width N`, `--height N` | размер окна в символах |
| `--no-hud` | не рисовать строку состояния |
| `--title "..."` | заголовок окна |
| `--project путь` | корень проекта |

Если в скрипте нет `update`/`draw`, он выполняется один раз и завершается —
удобно для проверки логики.

В headless-режиме движок прогоняет кадры максимально быстро (без ожидания
60 Гц), считая ровно один шаг симуляции на кадр, — поэтому результат
воспроизводим. Это удобно для CI: `aethryn run --headless --frames 300`
проверит, что игра не падает.

---

## `aethryn play`

Синоним `run` для запуска игры проекта.

---

## `aethryn check [файлы...]`

Проверяет синтаксис всех скриптов (`src/`, `test/`, `examples/`) или указанных файлов.

```bash
aethryn check
aethryn check src/game/player.aeth
aethryn check src              # целый каталог
```

Выводит для каждого файла `✔` или `✖` с указанием строки и колонки; в конце —
сводка (`ошибок нет` / `ошибок: 2`). Код возврата `1`, если есть ошибки.

---

## `aethryn repl`

Интерактивный интерпретатор Aethryn Script.

```
aethryn> local x = 10
aethryn> x * 2
20
aethryn> function greet(name) return "Привет, " .. name end
aethryn> greet("AETHRYN")
Привет, AETHRYN
aethryn> .globals
aethryn> .exit
```

- многострочные блоки (`function`, `if`, `for`) вводятся до закрытия;
- вычисляется значение последнего выражения (`2 + 2` напечатает `4`);
- `local`-переменные сохраняются между строками;
- `.help` — список команд REPL;
- `.globals` — список глобальных переменных;
- `.exit` — выход.

---

## `aethryn build`

Собирает проект в `dist/`: копирует `src/`, `assets/`, манифест и создаёт `run.sh`.

```bash
aethryn build
aethryn build --out release
```

---

## `aethryn test`

Запускает файлы из `test/` (или `tests/`). Каждый файл — отдельный тест;
`assert` срабатывает как провал. Код возврата `1`, если есть провалы.

---

## `aethryn studio`

Открывает терминальную студию (TUI). Требует интерактивный терминал.

```bash
aethryn studio
aethryn studio --project ~/games/my-game
```

См. [06-студия-tui.md](06-студия-tui.md).

---

## `aethryn doctor`

Проверяет окружение: версия Node.js, поддержка TTY/TrueColor, размер терминала,
наличие аудиоплеера, наличие документации и примеров.

---

## `aethryn docs [тема]`

Показывает документацию прямо в терминале.

```bash
aethryn docs                 # список тем
aethryn docs язык           # справочник языка
aethryn docs api             # API движка
aethryn docs шпаргалка       # всё самое важное на одной странице
```

Темы: `быстрый старт`, `структура проекта`, `язык`, `api`, `cli`, `студия`,
`рендеринг`, `физика`, `примеры`, `вопросы`, `разработка`, `lua`, `шпаргалка`.

---

## `aethryn stdlib [модуль]`

Справочник стандартной библиотеки.

```bash
aethryn stdlib          # список модулей
aethryn stdlib string   # функции модуля string
```

---

## `aethryn version` / `aethryn help`

Версия и справка. Также работают глобальные флаги `--version` и `--help`.

---

## Коды возврата

| Код | Значение |
|---|---|
| `0` | успех |
| `1` | ошибка (синтаксис, провал тестов, неизвестная команда) |

---

## Переменные окружения

| Переменная | Описание |
|---|---|
| `AETHRYN_DEBUG=1` | печатать стек вызовов при ошибках |
