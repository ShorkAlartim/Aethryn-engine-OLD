# Язык Aethryn Script

Aethryn Script — язык движка AETHRYN. Синтаксис совместим с Lua 5.4: код, написанный
на Lua, обычно запускается без изменений. Ниже — полный справочник поддерживаемого
подмножества.

---

## 1. Типы данных

| Тип | `type()` | Пример | Примечание |
|---|---|---|---|
| `nil` | `"nil"` | `nil` | означает «нет значения» |
| `boolean` | `"boolean"` | `true`, `false` | |
| `number` | `"number"` | `42`, `3.14`, `0xFF`, `1e-3` | целые и дробные |
| `string` | `"string"` | `"текст"`, `'текст'`, `[[текст]]` | неизменяемые |
| `table` | `"table"` | `{ 1, 2, name = "A" }` | массив + словарь |
| `function` | `"function"` | `function() end` | включая методы и C-подобные функции |
| `userdata` | `"userdata"` | сущности движка | объекты вроде `entity` |

Ложные значения: только `nil` и `false`. Всё остальное — истина.

```lua
if value then ... end          -- 0 и "" тоже истинны
if not value then ... end
```

---

## 2. Переменные

```lua
local x = 10          -- локальная
y = 10                -- глобальная (лучше избегать)
local a, b, c = 1, 2  -- b = 2, c = nil
local d, e = 1        -- e = nil
```

Область видимости — блок (`:local` действует до конца блока). Циклы создают
новую область на каждой итерации, поэтому замыкания в цикле не «схлопываются»:

```lua
local handlers = {}
for i = 1, 3 do
  handlers[i] = function() return i end
end
-- handlers[1]() == 1, handlers[2]() == 2, handlers[3]() == 3
```

Присваивание:

```lua
x = 1
x, y = y, x            -- обмен
t.field = 10           -- обращение к полю
t["field with space"] = 10
```

---

## 3. Таблицы

```lua
local t = { 10, 20, 30 }          -- массив
local u = { name = "A", age = 3 } -- словарь
local mixed = { 1, 2, x = "y" }

print(#t)            -- 3 (длина массива)
print(t[1])          -- 10 (индексы с 1)
t[4] = 40            -- добавить элемент
t.x = nil            -- удалить ключ
```

Итерация:

```lua
for index, value in ipairs(t) do ... end   -- только по массиву
for key, value in pairs(u) do ... end      -- по всем ключам
```

---

## 4. Функции

```lua
local function add(a, b)
  return a + b
end

function global_add(a, b)   -- глобальная функция
  return a + b
end

local anonymous = function(a) return a * 2 end
```

Несколько возвращаемых значений:

```lua
local function two() return 1, 2 end

local a, b = two()       -- a = 1, b = 2
local only = two()       -- only = 1
print(two())             -- 1  2
```

Вызов с «сахаром»:

```lua
print "текст"            -- print("текст")
print { 1, 2 }           -- print({1, 2})
```

### Varargs (`...`)

```lua
local function sum(...)
  local total = 0
  for _, value in ipairs({ ... }) do total = total + value end
  return total
end

print(sum(1, 2, 3))   -- 6
```

### Методы и `self`

```lua
local Account = {}
Account.__index = Account

function Account.new(balance)
  return setmetatable({ balance = balance }, Account)
end

function Account:deposit(amount)      -- ":" вместо "."
  self.balance = self.balance + amount -- self неявный первый аргумент
  return self.balance
end

local account = Account.new(100)
print(account:deposit(50))            -- 150
```

---

## 5. Метатаблицы (ООП)

```lua
local Vec = {}
Vec.__index = Vec

Vec.__tostring = function(v) return "Vec(" .. v.x .. "," .. v.y .. ")" end
Vec.__add      = function(a, b) return setmetatable({ x = a.x + b.x, y = a.y + b.y }, Vec) end
Vec.__eq       = function(a, b) return a.x == b.x and a.y == b.y end
Vec.__lt       = function(a, b) return a.x < b.x end
Vec.__le       = function(a, b) return a.x <= b.x end
Vec.__len      = function(v) return 2 end
Vec.__call     = function(self, x) return self.x * x end
```

| Метаметод | Срабатывает |
|---|---|
| `__index` | чтение отсутствующего поля (таблица или функция) |
| `__newindex` | запись в отсутствующее поле |
| `__tostring` | `tostring(obj)` |
| `__call` | вызов таблицы как функции |
| `__add`, `__sub`, `__mul`, `__div`, `__idiv`, `__mod`, `__pow`, `__concat` | арифметика и конкатенация |
| `__eq`, `__lt`, `__le` | сравнения |
| `__len` | оператор `#` |
| `__pairs` | пользовательская итерация `pairs` |
| `__metatable` | защита метатаблицы от `getmetatable` |

---

## 6. Управление потоком

```lua
if x > 10 then
  print("много")
elseif x > 5 then
  print("средне")
else
  print("мало")
end

while condition do ... end
repeat ... until condition
break
```

Циклы:

```lua
for i = 1, 10 do ... end          -- от 1 до 10
for i = 10, 1, -1 do ... end      -- с шагом
for i = 0, 1, 0.25 do ... end     -- дробный шаг
for key, value in pairs(t) do ... end
```

`goto` и метки:

```lua
for i = 1, 10 do
  if i == 3 then goto continue end
  print(i)
  ::continue::
end
```

---

## 7. Ошибки

```lua
error("что-то пошло не так")            -- строка
error({ code = 42 })                    -- любое значение

local ok, err = pcall(function() error("бум") end)
if not ok then print("перехвачено: " .. err) end

local ok, err = xpcall(function() error("бум") end,
                       function(message) return "обработано: " .. message end)
```

`assert(value, message)` — выбрасывает ошибку, если значение ложно.
`error` внутри `pcall` не «съедает» стек вызовов — значение ошибки возвращается вторым значением.

---

## 8. Корутины

```lua
local co = coroutine.create(function(value)
  local result = coroutine.yield(value * 2)   -- «отдаёт» значение и ждёт
  return result + 1
end)

print(coroutine.resume(co, 5))   -- true  10
print(coroutine.resume(co, 7))   -- true  8
print(coroutine.status(co))       -- dead
```

- `coroutine.resume(co, ...)` — запустить/продолжить, возвращает `true, ...` или `false, ошибка`;
- `coroutine.yield(...)` — приостановить корутину и передать значения;
- `coroutine.wrap(fn)` — функция-обёртка: ошибки пробрасываются как исключения;
- `coroutine.status(co)` — `suspended` / `running` / `dead`;
- `coroutine.running()` — текущая корутина (или `nil`).

Корутины удобны для ИИ, конечных автоматов и пошаговой анимации.

---

## 9. Стандартная библиотека

### Базовые функции

| Функция | Описание |
|---|---|
| `print(...)` | вывод в журнал движка (в игре — в HUD/лог) |
| `type(v)` | тип значения |
| `tostring(v)` | строковое представление (учитывает `__tostring`) |
| `tonumber(v [, base])` | строка → число |
| `pairs(t)` | итерация по всем ключам |
| `ipairs(t)` | итерация по массиву |
| `next(t [, key])` | низкоуровневая итерация |
| `select("#", ...)` / `select(n, ...)` | количество аргументов / выборка |
| `error(v)` | выбросить ошибку |
| `pcall(f, ...)` | вызов с защитой |
| `xpcall(f, handler)` | вызов с защитой и обработчиком |
| `assert(v, msg)` | проверка условия |
| `rawequal(a, b)`, `rawget(t, k)`, `rawset(t, k, v)`, `rawlen(t)` | операции без метаметодов |
| `setmetatable(t, mt)`, `getmetatable(t)` | метатаблицы |
| `require(name)` | подключение модуля |
| `unpack(t)` | распаковка массива (alias `table.unpack`) |

### `string`

`len`, `sub`, `upper`, `lower`, `rep`, `reverse`, `byte`, `char`, `format`,
`find`, `match`, `gmatch`, `gsub`, а также `split`, `trim`, `startswith`, `endswith`.

Шаблоны — как в Lua:

```lua
string.find("AETHRYN 2026", "%d+")        -- 9  12
string.match("hello world", "(%w+)%s+(%w+)") -- "hello" "world"
string.gsub("one two", "%a+", function(w) return w:upper() end) -- "ONE TWO"  2
for word in string.gmatch("a,b,c", "[^,]+") do print(word) end
```

Классы шаблонов: `%a %c %d %g %l %p %s %u %w %x %z`, наборы `[abc]`, `[^abc]`,
квантификаторы `* + - ?`, якоря `^ $`, захваты `()`, позиционные `()`, балансировка `%bxy`.

`string.format` поддерживает `%d %i %u %o %x %X %e %E %f %g %G %q %c %s %%`
с флагами, шириной и точностью.

### `table`

`insert(t, [pos], value)`, `remove(t, [pos])`, `concat(t, [sep], [i], [j])`,
`sort(t, [comparator])`, `unpack(t, [i], [j])`, `pack(...)`, `count(t)`.

Компаратор сортировки может возвращать `true`/`false` или число.

### `math`

`floor`, `ceil`, `abs`, `max`, `min`, `sqrt`, `sin`, `cos`, `tan`, `asin`, `acos`,
`atan`, `atan2`, `exp`, `log`, `pow`, `fmod`, `random`, `randomseed`, `pi`, `huge`.

### `os`, `io`, `coroutine`

`os.time`, `os.clock`, `os.date`, `os.getenv`, `os.exit`;
`io.write`; корутины — см. раздел 8.

---

## 10. Отличия от Lua

1. `print` пишет в журнал движка, а не напрямую в stdout (в игре это HUD).
2. Числа — JS `number` (double); целочисленность не отслеживается отдельно.
3. `os.exit` не убивает процесс мгновенно — он завершает текущий скрипт.
4. Нет `io.read`, `dofile`, `loadfile`, `load`, `package`, `setfenv`, `getfenv`.
5. Глобальные переменные — обычные поля глобальной таблицы; `_G` доступен.
6. Поддерживается `goto`/метки, `//`, битовые `& | ~ << >>`, `0x`-литералы.

Полная таблица — в [12-совместимость-с-lua.md](12-совместимость-с-lua.md).
