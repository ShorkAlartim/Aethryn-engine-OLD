# API движка AETHRYN

Всё, что доступно скрипту, лежит в глобальной таблице **`aeth`**.
Проверить полный состав: `aethryn stdlib aeth`.

---

## `aeth.log` — журнал

```lua
aeth.log.info("Игра началась")
aeth.log.warn("Мало здоровья")
aeth.log.error("Не удалось загрузить уровень")
aeth.log.debug({ hp = 10 })
```

Сообщения видны в HUD (последняя строка) и в журнале студии.

---

## `aeth.time` — время и кадры

| Поле | Тип | Описание |
|---|---|---|
| `aeth.time.delta` | number | длительность последнего шага в секундах (1/60) |
| `aeth.time.elapsed` | number | время с запуска игры, секунды |
| `aeth.time.frame` | number | номер текущего кадра |
| `aeth.time.fps` | number | кадров в секунду |

---

## `aeth.window` — окно

| Поле | Описание |
|---|---|
| `aeth.window.width` | ширина в символах |
| `aeth.window.height` | высота в символах |
| `aeth.window.title` | заголовок игры |

Смена заголовка: `aeth.window_set_title("Новое имя")`.

---

## `aeth.input` — ввод

| Вызов | Описание |
|---|---|
| `aeth.input.down(action)` | клавиша удерживается |
| `aeth.input.pressed(action)` | клавиша нажата в этом кадре |
| `aeth.input.released(action)` | клавиша отпущена |
| `aeth.input.axis(name)` | `-1..1` по оси `horizontal` / `vertical` |

Поддерживаемые действия и их клавиши:

| Действие | Клавиши |
|---|---|
| `left` | ←, A |
| `right` | →, D |
| `up` | ↑, W |
| `down` | ↓, S |
| `jump` | пробел, ↑, W |
| `fire` | пробел, Enter |
| `turn_left` | ← |
| `turn_right` | → |
| `look_up` | ↑ |
| `look_down` | ↓ |
| `strafe_left` | A |
| `strafe_right` | D |
| `forward` | W |
| `backward` | S |
| `space`, `enter`, `escape`, `shift` | соответствующие клавиши |
| `1`…`9`, `0`, `a`…`z`, `f1`…`f12` | напрямую |
| `pageup`, `pagedown`, `home`, `end`, `delete`, `tab` | служебные |

### Как это работает

Терминал в raw-режиме не сообщает об отпускании клавиш — он присылает только
повторы нажатой клавиши. Движок восстанавливает удержание по этому потоку:

* первый авто-повтор приходит через ~500 мс (задержка терминала), дальше —
  часто (15–60 мс);
* клавиша считается отпущенной, если повторов нет дольше трёх интервалов;
* каждая клавиша отслеживается **независимо**, поэтому можно держать
  несколько клавиш сразу (вперёд + в сторону + поворот);
* авто-повтор **не** считается новым нажатием: `pressed` срабатывает один раз.

Параметры терминала движок узнаёт по ходу игры и подстраивается сам.

Shift определяется по модификатору в событии символа (`shift = true`),
поэтому `aeth.input.down("shift")` работает.

### Мышь

Мыши в движке нет: терминал не умеет надёжно сообщать о её движении,
а играть удобнее с клавиатуры.

---

## `aeth.audio` — звук

| Вызов | Описание |
|---|---|
| `aeth.audio.tone(frequency, duration_ms)` | сигнал терминала с «частотой» |
| `aeth.audio.beep(times)` | короткий сигнал (BEL) |
| `aeth.audio.melody(notes)` | список `{ frequency = 440, duration = 120 }` |
| `aeth.audio.play(file)` | воспроизведение файла из `assets/sounds/` |

```lua
aeth.audio.tone(660, 120)
aeth.audio.play("sounds/jump.wav")
```

---

## `aeth.timer` — таймеры

| Вызов | Описание |
|---|---|
| `aeth.timer.after(sec, fn)` | вызов через `sec` секунд, возвращает id |
| `aeth.timer.every(sec, fn)` | повторяющийся вызов |
| `aeth.timer.cancel(id)` | отменить |
| `aeth.timer.clear()` | отменить все |

```lua
local id = aeth.timer.after(2, function() aeth.log.info("Через 2 секунды") end)
aeth.timer.cancel(id)
```

---

## `aeth.scene` и `aeth.entity`

### Сцена

```lua
local scene = aeth.scene.create("level2")   -- новая активная сцена
aeth.scene.entities()                        -- массив сущностей
aeth.scene.clear()                           -- удалить все сущности
aeth.scene.destroy(entity)
aeth.scene_current                           -- имя активной сцены
```

### Сущности

```lua
local entity = aeth.entity.create{
  name = "player",
  x = 0, y = 0, z = 0,
  vx = 0, vy = 0, vz = 0,
  width = 1, height = 1, depth = 1,
  sprite = heroSprite,       -- или mesh = cubeMesh
  color = "#5fff87",
  rotation = 0,
  scale = 1,
  tags = { "player" },
  components = { hp = 100, kind = "imp" },
}
```

Поля сущности доступны как обычные свойства: `entity.x`, `entity.vy`, `entity.alive`.
Каждый кадр движок прибавляет `vx * dt` к `x` (и аналогично по Y/Z).

Поле `components` — произвольная таблица с «начинкой» сущности: игровой код
хранит там HP, тип врага и состояние. Обратиться к ней можно и из JS
(`entity.components.hp`), и из Aethryn Script (`entity.components.hp`).

| Вызов | Описание |
|---|---|
| `aeth.entity.create(options)` | создать сущность |
| `aeth.entity.destroy(entity)` | удалить |
| `aeth.entity.get(id)` | найти по id |
| `aeth.entity.count()` | количество сущностей |
| `aeth.entity.set_position(entity, x [, y [, z]])` | переместить |
| `aeth.entity.get_position(entity)` | вернуть `vec3` |
| `aeth.entity.set_velocity(entity, vx [, vy [, vz]])` | задать скорость |

---

## `aeth.sprite` — ASCII-спрайты

```lua
local sprite = aeth.sprite.load("sprites/hero.spr")   -- из assets/
local custom = aeth.sprite.create{
  rows = { "..#..", ".###.", "#####" },
  palette = { ["#"] = "#ff3366" },
}
local fromText = aeth.sprite.from_text([[
.XX.
X..X
.XX.
]])
```

Поля спрайта: `width`, `height`, `rows` (массив строк, в каждой клетке `ch`, `color`, `transparent`).

---

## `aeth.mesh` — 3D-меши

```lua
local cube = aeth.mesh.cube(2)

local custom = aeth.mesh.create{
  vertices = {
    { x = -1, y = -1, z = -1 },
    { x =  1, y = -1, z = -1 },
    { x =  1, y =  1, z = -1 },
  },
  edges = { { 1, 2 }, { 2, 3 }, { 3, 1 } },
  faces = {
    { indices = { 1, 2, 3 }, color = "#ff8800" },
  },
}
```

---

## `aeth.camera` — камера

```lua
local camera2d = aeth.camera.create{ mode = "2d", x = 0, y = 0, zoom = 1 }
local camera3d = aeth.camera.create{
  mode = "3d", px = 0, py = 0, pz = -8, yaw = 0, pitch = 0, fov = 70,
}

aeth.camera.set(camera2d)
aeth.camera.get()                 -- текущие параметры
aeth.camera.position(0, 0, -10)   -- позиция 3D-камеры
aeth.camera.rotate(yaw, pitch)    -- поворот 3D-камеры (абсолютные углы)
aeth.camera.turn(dyaw, dpitch)    -- поворот относительно текущего
aeth.camera.follow(entity, 8)     -- камера следует за сущностью
```

2D-камера: `x`, `y` — центр мира в клетках, `zoom` — увеличение (1 = один мир = одна клетка).

В 3D-режиме камера смотрит по направлению `(-sin(yaw), 0, cos(yaw))`:
при `yaw = 0` — вдоль +Z, увеличение `yaw` поворачивает влево.

---

## `aeth.draw` — рисование

Все 2D-координаты — **мировые** (преобразуются камерой). Для интерфейса используйте
`screen_text` и `screen_sprite` (координаты экрана).

| Вызов | Описание |
|---|---|
| `aeth.draw.sprite(sprite, x, y, options)` | нарисовать спрайт (центр в точке) |
| `aeth.draw.screen_sprite(sprite, x, y, options)` | спрайт в координатах экрана (HUD) |
| `aeth.draw.rect(x, y, w, h, color, ch)` | прямоугольник |
| `aeth.draw.line(x1, y1, x2, y2, color, ch)` | линия (2D) |
| `aeth.draw.line3d(x1, y1, z1, x2, y2, z2, color, ch)` | линия в 3D (проецируется камерой) |
| `aeth.draw.point(x, y, ch, color)` | точка |
| `aeth.draw.text(x, y, text, color)` | текст в мировых координатах |
| `aeth.draw.screen_text(x, y, text, color)` | текст в координатах экрана (HUD) |
| `aeth.draw.mesh(mesh, options)` | 3D-меш |
| `aeth.draw.clear(color)` | залить фон |

Опции спрайта: `scale`, `zoom`, `color`, `offset_x`, `offset_y`, `depth`.
Опции меша: `x`, `y`, `z`, `rotation`, `scale`, `color`.

Цвет: строка `#rrggbb`, имя (`"red"`), либо таблица `{ r = 255, g = 0, b = 0 }`.

### Сплошной 3D

Для «гулянок» в духе Doom есть отдельные вызовы — они заливают экран
сплошными поверхностями (стены, пол, потолок) и ставят глубину,
поэтому nearer-объекты перекрывают дальние.

| Вызов | Описание |
|---|---|
| `aeth.draw.wall3d(x1, z1, x2, z2, options)` | вертикальная стена между двумя точками |
| `aeth.draw.walls3d(list, options)` | пакетная отрисовка many стен одним вызовом |
| `aeth.draw.floor3d(level, options)` | горизонтальная плоскость (пол) |
| `aeth.draw.ceiling3d(level, options)` | горизонтальная плоскость (потолок) |
| `aeth.draw.billboard3d(sprite, x, y, z, options)` | спрайт, всегда обращённый к камере |

Опции стены:

| Поле | Смысл |
|---|---|
| `floor` | высота низа грани (по умолчанию 0) |
| `ceiling` | высота верха грани (по умолчанию 3) |
| `texture` | спрайт-текстура (символы + палитра) |
| `texture_scale` | мировых единиц на один повтор текстуры |
| `brightness` | множитель яркости |
| `color`, `ch` | заливка без текстуры |
| `density` | `false` — не менять символы по расстоянию |
| `density_range` | расстояние, на котором символ становится самым бледным (по умолчанию 40) |
| `density_fade` | с какой доли `density_range` текстура уступает место заливке (по умолчанию 0.5) |
| `density_chars` | свой ряд символов, например `{ "█", "▓", "░" }` |

**Плотность по расстоянию.** Символ поверхности зависит от глубины:
близко — плотный `█`, вдали — бледный `░`. Благодаря этому дальние стены
не спорят с близкими за внимание. Если у стены есть текстура, то вблизи
видны её детали, а вдали (после `density_range * density_fade`) текстура
уступает место ровной бледной заливке; цвет при этом остаётся прежним —
задайте `color`, чтобы задать оттенок материала.

Опции плоскости: `texture`, `tile` (мировых единиц на повтор), `color`,
`color2`, `checker`, `ch`, `brightness`, `limit`
(`{ min_x, max_x, min_z, max_z }` — границы плоскости).

Опции биллборда: `height` (высота в мировых единицах), `color`, `brightness`.

```lua
-- одна стена
aeth.draw.wall3d(0, 0, 8, 0, {
  floor = 0, ceiling = 3,
  texture = art.wall_stone, texture_scale = 2,
  color = "#4a4a5e",          -- оттенок для бледной заливки вдали
  density_range = 34, density_fade = 0.55,
})

-- много стен одним вызовом (быстрее в десятки раз)
local walls = {
  { x1 = 0,  z1 = 0,  x2 = 8,  z2 = 0,  texture = tex, texture_scale = 2 },
  { x1 = 8,  z1 = 0,  x2 = 8,  z2 = 8,  texture = tex, texture_scale = 2 },
}
aeth.draw.walls3d(walls, { floor = 0, ceiling = 3 })

-- пол и потолок
aeth.draw.floor3d(0, { texture = art.floor, tile = 2, limit = limits })
aeth.draw.ceiling3d(3, { texture = art.ceiling, tile = 2, limit = limits })
```

**Глубина.** Каждая нарисованная клетка хранит глубину; из более далёкого
объекта поверх nearer-объекта не рисуется. Интерфейс (HUD) рисуется
с `depth = -math.huge` — то есть всегда поверх сцены:

```lua
aeth.draw.screen_text(2, 1, "HP 100", "#5fff87")
aeth.draw.screen_sprite(art.pistol, 13, 26, { depth = -math.huge })
```

**Производительность.** Списки стен стоит собирать один раз (например, при
старте уровня) и переиспользовать каждый кадр: `walls3d` тогда стоит
один вызов вместо сотен. Подробности — в [рендеринге](07-рендеринг.md).

---

## `aeth.physics` — столкновения

| Вызов | Описание |
|---|---|
| `aeth.physics.overlap(a, b)` | пересечение прямоугольников (AABB) |
| `aeth.physics.circle_overlap(a, b)` | пересечение кругов (по `width`/`height` как диаметр) |
| `aeth.physics.point_in_box(x, y, entity)` | точка внутри прямоугольника |
| `aeth.physics.raycast2d(x1, y1, x2, y2)` | первая сущность на луче или `nil` |
| `aeth.physics.raycast3d(x1, y1, z1, x2, y2, z2)` | первая сущность на 3D-луче |
| `aeth.physics.resolve(a, b)` | раздвинуть `a` и `b`, если они пересеклись |

`raycast3d` возвращает таблицу `{ entity, distance, x, y, z }` или `nil`.
Удобно для «выстрелов» в шутерах: луч из камеры проверяет, во что попал игрок.

```lua
local hit = aeth.physics.raycast3d(s.x, s.eye, s.z, ex, s.eye, ez)
if hit then
  print("попадание на расстоянии", hit.distance)
end
```

Все вызовы работают и с **сущностями движка**, и с **обычными таблицами** —
можно проверять столкновения с «невидимыми» прямоугольниками:

```lua
local wall = { x = 10, y = 0, width = 4, height = 2 }

if aeth.physics.overlap(player, wall) then
  aeth.physics.resolve(player, wall)
end
```

`resolve` раздвигает объект `a` по оси наименьшего перекрытия и обнуляет
соответствующую скорость (`vx`/`vy`, если поле есть).

---

## Векторы `aeth.vec2` / `aeth.vec3`

```lua
local v = aeth.vec3(1, 2, 3)
v.x, v.y, v.z

local sum = v:add(aeth.vec3(1, 1, 1))
local d   = v:distance(other)
local n   = v:normalize()
local dot = v:dot(other)
local cr  = v:cross(other)
```

Методы `vec3`: `add`, `sub`, `mul`, `div`, `dot`, `cross`, `length`, `normalize`, `distance`, `lerp`.
Методы `vec2`: `add`, `sub`, `mul`, `length`, `dot`.

---

## `aeth.color`

```lua
local c1 = aeth.color.hex("#ff8800")
local c2 = aeth.color.rgb(255, 136, 0)
local c3 = aeth.color.named("orange")
```

---

## `aeth.files` — файлы

```lua
aeth.files.read("notes.txt")      -- строка или nil
aeth.files.write("notes.txt", "привет")
aeth.files.exists("notes.txt")    -- true/false
aeth.files.list("assets/sprites") -- массив имён
```

Пути разрешаются относительно корня проекта.

---

## `aeth.random` — случайные числа

```lua
aeth.random.range(0, 10)   -- число с плавающей точкой
aeth.random.int(1, 6)       -- целое [1..6]
aeth.random.pick({ "a", "b" })
aeth.random.seed(42)        -- воспроизводимый результат
```

---

## `aeth.json` и `aeth.save`

```lua
local text = aeth.json.encode({ hp = 10, tags = { "a", "b" } })
local data = aeth.json.decode(text)

aeth.save.write("progress", { score = 100 })
local progress = aeth.save.read("progress")
```

Сохранения лежат в `saves/*.json`.

---

## `aeth.events` — события

```lua
aeth.events.on("levelup", function(points) print("+ " .. points) end)
aeth.events.emit("levelup", 50)
aeth.events.off("levelup", callback)
```

---

## `aeth.system`

```lua
aeth.system.quit()   -- завершить игру
```
