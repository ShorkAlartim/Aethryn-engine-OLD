import {
  vec3, vecAdd, vecSub, vecScale, vecNormalize, vecLength, vecCross,
  rotationX, rotationY, translationMatrix, multiplyMatrices, transformPoint, clamp,
} from './math.js';

/**
 * Символы «затенения» по глубине — используются, когда текстуры нет.
 */
const DEFAULT_SHADE = '#';

/**
 * Ряд плотности символов для сплошного 3D: от заметного к еле заметному.
 * Ближние поверхности рисуются плотным `█`, дальние — бледным `░`.
 */
export const DENSITY_RAMP = ['█', '▓', '▒', '░'];

/** Расстояние (в мировых единицах), на котором символ становится самым бледным. */
const DEFAULT_DENSITY_RANGE = 40;

/**
 * Доля дистанции, начиная с которой текстура заменяется плотностным
 * символом: чем дальше стена, тем меньше в ней деталей.
 */
const DEFAULT_DENSITY_FADE = 0.5;

/**
 * Глубина для элементов интерфейса: они рисуются поверх всего.
 */
export const OVERLAY_DEPTH = -Infinity;

/**
 * Рендерер AETHRYN: 2D (ASCII-спрайты) и 3D (каркасное проектирование)
 * в сетку символов терминала.
 */

const DEPTH_SHADES = ' .:-=+*#%@';

export class Renderer {
  constructor(grid) {
    this.grid = grid;
    this.camera = {
      mode: '2d',
      x: 0,
      y: 0,
      zoom: 1,
      // 3D-параметры
      px: 0,
      py: 0,
      pz: -8,
      yaw: 0,
      pitch: 0,
      fov: 70,
      near: 0.1,
      far: 100,
    };
  }

  begin() {
    this.grid.clear();
  }

  setCamera(camera) {
    this.camera = { ...this.camera, ...camera };
  }

  // --- 2D -------------------------------------------------------------------

  worldToScreen(x, y) {
    const zoom = this.camera.zoom || 1;
    return {
      x: (x - this.camera.x) * zoom + this.grid.width / 2,
      y: (y - this.camera.y) * zoom + this.grid.height / 2,
    };
  }

  drawSprite(sprite, x, y, options = {}) {
    if (!sprite) return;
    const zoom = options.zoom ?? this.camera.zoom ?? 1;
    const origin = this.worldToScreen(x, y);
    this.drawSpriteAt(sprite, origin.x, origin.y, {
      zoom,
      scale: options.scale ?? 1,
      color: options.color ?? null,
      depth: options.depth ?? Infinity,
      offsetX: options.offsetX ?? 0,
      offsetY: options.offsetY ?? 0,
    });
  }

  /**
   * Спрайт в экранных координатах (не зависит от камеры).
   * Точка (x, y) — центр спрайта.
   */
  drawScreenSprite(sprite, x, y, options = {}) {
    if (!sprite) return;
    this.drawSpriteAt(sprite, Number(x), Number(y), {
      zoom: options.zoom ?? 1,
      scale: options.scale ?? 1,
      color: options.color ?? null,
      depth: options.depth ?? Infinity,
      offsetX: options.offsetX ?? 0,
      offsetY: options.offsetY ?? 0,
    });
  }

  /** Отрисовка спрайта с центром в заданной точке. */
  drawSpriteAt(sprite, centerX, centerY, options = {}) {
    const zoom = options.zoom ?? 1;
    const scale = options.scale ?? 1;
    const tint = options.color ?? null;
    const depth = options.depth ?? Infinity;
    const offsetX = options.offsetX ?? 0;
    const offsetY = options.offsetY ?? 0;
    const startX = centerX - (sprite.width * zoom * scale) / 2 + offsetX;
    const startY = centerY - (sprite.height * zoom * scale) / 2 + offsetY;

    for (let row = 0; row < sprite.height; row++) {
      for (let column = 0; column < sprite.width; column++) {
        const cell = sprite.rows[row][column];
        if (!cell || cell.transparent) continue;
        const color = tint ?? cell.color ?? null;
        if (zoom >= 1) {
          const spanX = Math.round(zoom * scale);
          const spanY = Math.round(zoom * scale);
          for (let dy = 0; dy < spanY; dy++) {
            for (let dx = 0; dx < spanX; dx++) {
              this.grid.set(
                Math.floor(startX + column * spanX + dx),
                Math.floor(startY + row * spanY + dy),
                cell.ch,
                color,
                depth,
              );
            }
          }
        } else {
          const step = 1 / zoom;
          const cellX = Math.floor(startX + column * step);
          const cellY = Math.floor(startY + row * step);
          this.grid.set(cellX, cellY, cell.ch, color, depth);
        }
      }
    }
  }

  drawRect(x, y, width, height, color = null, ch = '█') {
    const start = this.worldToScreen(x, y);
    const end = this.worldToScreen(x + width, y + height);
    const left = Math.round(Math.min(start.x, end.x));
    const right = Math.round(Math.max(start.x, end.x));
    const top = Math.round(Math.min(start.y, end.y));
    const bottom = Math.round(Math.max(start.y, end.y));
    for (let py = top; py < bottom; py++) {
      for (let px = left; px < right; px++) {
        this.grid.set(px, py, ch, color);
      }
    }
  }

  drawPoint(x, y, ch = '•', color = null) {
    const point = this.worldToScreen(x, y);
    this.grid.set(Math.floor(point.x), Math.floor(point.y), ch, color);
  }

  drawLine(x1, y1, x2, y2, color = null, ch = '─') {
    const start = this.worldToScreen(x1, y1);
    const end = this.worldToScreen(x2, y2);
    this.drawScreenLine(start.x, start.y, end.x, end.y, color, ch);
  }

  /** Линия в 3D-пространстве: обе точки проецируются камерой. */
  drawLine3d(x1, y1, z1, x2, y2, z2, color = null, ch = null) {
    const a = this.project(vec3(x1, y1, z1));
    const b = this.project(vec3(x2, y2, z2));
    if (!a || !b) return;
    const depth = (a.depth + b.depth) / 2;
    const shade = ch ?? depthShade(depth, this.camera.near, this.camera.far);
    this.drawScreenLine(a.x, a.y, b.x, b.y, color, shade, depth);
  }

  /**
   * Текст в мировых координатах. Метки всегда поверх сцены
   * (глубина -Infinity), поэтому их видно и в 3D.
   */
  drawText(x, y, value, color = null) {
    const point = this.worldToScreen(x, y);
    this.grid.text(Math.floor(point.x), Math.floor(point.y), value, color, OVERLAY_DEPTH);
  }

  /** Текст в экранных координатах (HUD) — всегда поверх сцены. */
  drawScreenText(x, y, value, color = null) {
    this.grid.text(Math.floor(x), Math.floor(y), value, color, OVERLAY_DEPTH);
  }

  drawScreenLine(x1, y1, x2, y2, color = null, ch = '─', depth = Infinity) {
    x1 = Math.round(x1);
    y1 = Math.round(y1);
    x2 = Math.round(x2);
    y2 = Math.round(y2);
    const dx = Math.abs(x2 - x1);
    const dy = -Math.abs(y2 - y1);
    const sx = x1 < x2 ? 1 : -1;
    const sy = y1 < y2 ? 1 : -1;
    let error = dx + dy;

    while (true) {
      this.grid.set(x1, y1, ch, color, depth);
      if (x1 === x2 && y1 === y2) break;
      const doubleError = 2 * error;
      if (doubleError >= dy) {
        error += dy;
        x1 += sx;
      }
      if (doubleError <= dx) {
        error += dx;
        y1 += sy;
      }
    }
  }

  // --- 3D -------------------------------------------------------------------

  project(point) {
    const camera = this.camera;
    const translated = vecSub(point, vec3(camera.px, camera.py, camera.pz));
    const rotatedY = transformPoint(rotationY(camera.yaw), translated);
    const rotatedX = transformPoint(rotationX(camera.pitch), rotatedY);

    const scale = (this.grid.height / 2) / Math.tan((camera.fov * Math.PI) / 360);
    if (rotatedX.z <= camera.near) return null;
    return {
      x: this.grid.width / 2 + (rotatedX.x * scale) / rotatedX.z,
      y: this.grid.height / 2 - (rotatedX.y * scale) / rotatedX.z,
      depth: rotatedX.z,
    };
  }

  // --- сплошной 3D (z-буфер) ------------------------------------------------

  /**
   * Базис камеры: поворот и масштаб проекции.
   * Кешируется на кадр — пересчитывается при изменении положения/углов.
   */
  cameraBasis() {
    const camera = this.camera;
    if (this._basis && this._basisKey === this._basisSignature()) return this._basis;
    const cy = Math.cos(camera.yaw);
    const sy = Math.sin(camera.yaw);
    const cp = Math.cos(camera.pitch);
    const sp = Math.sin(camera.pitch);
    this._basis = {
      cy,
      sy,
      cp,
      sp,
      scale: (this.grid.height / 2) / Math.tan((camera.fov * Math.PI) / 360),
    };
    this._basisKey = this._basisSignature();
    return this._basis;
  }

  _basisSignature() {
    const camera = this.camera;
    return `${camera.yaw}|${camera.pitch}|${camera.fov}|${this.grid.height}`;
  }

  /** Точка в пространстве камеры (x — вправо, y — вверх, z — вперёд). */
  toCameraSpace(point) {
    const camera = this.camera;
    const tx = point.x - camera.px;
    const ty = point.y - camera.py;
    const tz = point.z - camera.pz;
    const cy = Math.cos(camera.yaw);
    const sy = Math.sin(camera.yaw);
    const yx = cy * tx + sy * tz;
    const yz = -sy * tx + cy * tz;
    const cp = Math.cos(camera.pitch);
    const sp = Math.sin(camera.pitch);
    return {
      x: yx,
      y: cp * ty - sp * yz,
      z: -sp * ty + cp * yz,
    };
  }

  /** Направление луча из камеры в мир по направлению камеры (dx, dy, dz). */
  rayDirection(camX, camY, camZ = 1) {
    const camera = this.camera;
    const cy = Math.cos(camera.yaw);
    const sy = Math.sin(camera.yaw);
    const cp = Math.cos(camera.pitch);
    const sp = Math.sin(camera.pitch);
    const v1y = cp * camY + sp * camZ;
    const v1z = sp * camY + cp * camZ;
    return {
      x: cy * camX - sy * v1z,
      y: v1y,
      z: sy * camX + cy * v1z,
    };
  }

  /** Освещение по расстоянию: 1.15 вблизи → 0.3 вдали. */
  distanceLight(depth) {
    const camera = this.camera;
    const t = clamp((depth - camera.near) / Math.max(0.0001, camera.far - camera.near), 0, 1);
    return 1.15 - t * 0.85;
  }

  /**
   * Символ поверхности по расстоянию: `█` вблизи → `░` вдали.
   *
   * Так далёкие участки читаются как «фон», а ближние — как solid-поверхность.
   * Ряд символов можно заменить: `density_chars = { "█", "▓", "░" }`.
   */
  densityChar(depth, options = {}) {
    const custom = options.densityChars;
    const ramp = custom && custom.length > 0 ? custom : DENSITY_RAMP;
    const range = Math.max(0.0001, options.densityRange ?? DEFAULT_DENSITY_RANGE);
    const t = clamp(depth / range, 0, 1);
    const index = Math.min(ramp.length - 1, Math.floor(t * ramp.length));
    return ramp[index];
  }

  /**
   * Доля дистанции, начиная с которой текстура уступает место плотностному
   * символу: вблизи видны детали, вдали — ровная бледная заливка.
   */
  densityFadeStart(options = {}) {
    const range = Math.max(0.0001, options.densityRange ?? DEFAULT_DENSITY_RANGE);
    const fade = options.densityFade ?? DEFAULT_DENSITY_FADE;
    return range * clamp(fade, 0, 1);
  }

  /**
   * Сплошная вертикальная стена между точками (x1,z1) и (x2,z2).
   * Рисуется по столбцам: для каждого столбца луч пересекает плоскость стены,
   * затем заполняется вертикальный отрезок от `floor` до `ceiling`.
   *
   * options:
   *   floor, ceiling   — высота пола и потолка (по умолчанию 0 и 3);
   *   color            — цвет грани;
   *   texture          — спрайт-текстура (символы + палитра);
   *   texture_scale    — мировых единиц на один повтор текстуры;
   *   brightness       — множитель яркости;
   *   ch               — символ, если текстуры нет.
   */
  drawWall3d(x1, z1, x2, z2, options = {}) {
    const floor = options.floor ?? 0;
    const ceiling = options.ceiling ?? 3;
    if (ceiling <= floor) return;

    const camera = this.camera;
    const dx = x2 - x1;
    const dz = z2 - z1;
    const lengthSquared = dx * dx + dz * dz;
    if (lengthSquared < 1e-9) return;
    const length = Math.sqrt(lengthSquared);
    // нормаль плоскости стены (в плоскости XZ)
    const nx = dz / length;
    const nz = -dx / length;

    const basis = this.cameraBasis();
    const texture = options.texture ?? null;
    const textureWidth = texture?.width ?? 0;
    const textureHeight = texture?.height ?? 0;
    const tileSize = options.textureScale ?? 1;
    const baseColor = options.color ?? null;
    const brightness = options.brightness ?? 1;
    const shadeChar = options.ch ?? null;
    const width = this.grid.width;
    const height = this.grid.height;
    const { cy, sy, cp, sp, scale } = basis;

    // границы стены по экрану: не тратим время на заведомо невидимые столбцы
    const startX = this.wallScreenRange(x1, z1, x2, z2, floor, ceiling);
    if (!startX) return;

    for (let sx = startX.from; sx <= startX.to; sx++) {
      // горизонтальный луч через центр столбца (как в классическом Doom)
      const camX = (sx + 0.5 - width / 2) / scale;
      const rx = cy * camX - sy * cp;
      const rz = sy * camX + cy * cp;
      const denominator = rx * nx + rz * nz;
      if (Math.abs(denominator) < 1e-9) continue;

      const t = ((x1 - camera.px) * nx + (z1 - camera.pz) * nz) / denominator;
      if (t <= camera.near || t > camera.far) continue;

      const hitX = camera.px + t * rx;
      const hitZ = camera.pz + t * rz;
      const along = ((hitX - x1) * dx + (hitZ - z1) * dz) / lengthSquared;
      if (along < -0.002 || along > 1.002) continue;

      // точка попадания в пространстве камеры (без аллокаций)
      const tx = hitX - camera.px;
      const tz = hitZ - camera.pz;
      const yx = cy * tx + sy * tz;
      const yz = -sy * tx + cy * tz;

      const dyFloor = floor - camera.py;
      const camZFloor = -sp * dyFloor + cp * yz;
      const camYFloor = cp * dyFloor - sp * yz;
      const dyCeil = ceiling - camera.py;
      const camZCeil = -sp * dyCeil + cp * yz;
      const camYCeil = cp * dyCeil - sp * yz;
      if (camZFloor <= camera.near || camZCeil <= camera.near) continue;

      const yBottom = height / 2 - (camYFloor * scale) / camZFloor;
      const yTop = height / 2 - (camYCeil * scale) / camZCeil;
      const yStart = Math.max(0, Math.floor(Math.min(yTop, yBottom)));
      const yEnd = Math.min(height - 1, Math.ceil(Math.max(yTop, yBottom)));
      if (yEnd < yStart) continue;

      const depth = t;
      const light = brightness * this.distanceLight(depth);
      const u = (along * length / tileSize) * textureWidth;
      const vSpan = yBottom - yTop;
      // вблизи — детальная текстура, вдали — ровная бледная заливка
      const faded = texture && depth > this.densityFadeStart(options);
      const density = options.density === false ? null : this.densityChar(depth, options);

      for (let sy2 = yStart; sy2 <= yEnd; sy2++) {
        let ch = shadeChar;
        let color = baseColor;
        if (texture && !faded) {
          const tx2 = ((Math.floor(u) % textureWidth) + textureWidth) % textureWidth;
          const v = vSpan !== 0 ? ((yBottom - sy2) / vSpan) * textureHeight : 0;
          const ty2 = Math.min(textureHeight - 1, Math.max(0, Math.floor(v)));
          const cell = texture.rows[ty2]?.[tx2];
          if (!cell || cell.transparent) continue;
          ch = cell.ch;
          color = cell.color ?? baseColor;
        } else if (!ch && !texture) {
          ch = depthShade(depth, camera.near, camera.far);
        }
        // плотный символ по расстоянию заменяет текстуру, но сохраняет её цвет
        if (density && (faded || !texture)) ch = density;
        this.grid.set(sx, sy2, ch, shadeColor(color, light), depth);
      }
    }
  }

  /**
   * Диапазон столбцов экрана, который может занимать стена.
   * Возвращает null, если стена целиком за камерой.
   *
   * Важно: отрезок может проходить рядом с камерой (например, длинная
   * боковая стена коридора). Поэтому концы отрезка сначала переводятся
   * в пространство камеры, часть за ближней плоскостью отсекается,
   * и только потом считается экранный диапазон.
   *
   * При наклоне камеры (pitch) верх и низ стены проецируются в разные
   * столбцы, поэтому диапазон считается для обеих высот.
   */
  wallScreenRange(x1, z1, x2, z2, floor = 0, ceiling = 3) {
    const camera = this.camera;
    const width = this.grid.width;
    const { cy, sy, cp, sp, scale } = this.cameraBasis();
    const near = camera.near;

    // точка в пространстве камеры (x — вправо, y — вверх, z — вперёд)
    const toCamera = (x, y, z) => {
      const tx = x - camera.px;
      const ty = y - camera.py;
      const tz = z - camera.pz;
      const yx = cy * tx + sy * tz;
      const yz = -sy * tx + cy * tz;
      return { x: yx, z: -sp * ty + cp * yz };
    };

    const screenX = (point) => width / 2 + (point.x * scale) / point.z;

    let from = width;
    let to = -1;
    for (const y of [floor, ceiling]) {
      let a = toCamera(x1, y, z1);
      let b = toCamera(x2, y, z2);
      if (a.z <= near && b.z <= near) continue;

      // отсекаем часть отрезка за ближней плоскостью
      if (a.z <= near) {
        const t = (near - a.z) / (b.z - a.z);
        a = { x: a.x + (b.x - a.x) * t, z: near };
      } else if (b.z <= near) {
        const t = (near - b.z) / (a.z - b.z);
        b = { x: b.x + (a.x - b.x) * t, z: near };
      }

      const first = screenX(a);
      const second = screenX(b);
      from = Math.min(from, Math.floor(Math.min(first, second)) - 1);
      to = Math.max(to, Math.ceil(Math.max(first, second)) + 1);
    }

    if (to < from) return null;
    return {
      from: Math.max(0, from),
      to: Math.min(width - 1, to),
    };
  }

  /**
   * Горизонтальная плоскость (пол или потолок) на высоте `level`.
   * Рисуется попиксельно: каждый экранный пиксель — пересечение луча с плоскостью.
   *
   * options:
   *   texture   — спрайт-текстура пола/потолка;
   *   tile      — мировых единиц на один повтор текстуры;
   *   color     — основной цвет;
   *   color2    — второй цвет (шахматный узор);
   *   checker   — включить шахматный узор;
   *   ch        — символ заливки;
   *   limit     — { min_x, max_x, min_z, max_z } — границы плоскости;
   *   brightness — множитель яркости.
   */
  drawPlane3d(level, options = {}) {
    const camera = this.camera;
    const basis = this.cameraBasis();
    const width = this.grid.width;
    const height = this.grid.height;
    const texture = options.texture ?? null;
    const tileSize = options.tile ?? 2;
    const baseColor = options.color ?? null;
    const altColor = options.color2 ?? null;
    const fillChar = options.ch ?? ' ';
    const brightness = options.brightness ?? 1;
    const limit = options.limit ?? null;
    const checker = options.checker ?? false;

    for (let sy = 0; sy < height; sy++) {
      const camY = (height / 2 - sy - 0.5) / basis.scale;
      for (let sx = 0; sx < width; sx++) {
        const camX = (sx + 0.5 - width / 2) / basis.scale;
        const direction = this.rayDirection(camX, camY);
        if (Math.abs(direction.y) < 1e-6) continue;
        const t = (level - camera.py) / direction.y;
        if (t <= camera.near || t > camera.far) continue;

        const hitX = camera.px + t * direction.x;
        const hitZ = camera.pz + t * direction.z;
        if (limit) {
          if (hitX < limit.minX || hitX > limit.maxX) continue;
          if (hitZ < limit.minZ || hitZ > limit.maxZ) continue;
        }

        let ch = fillChar;
        let color = baseColor;
        if (texture) {
          const u = (hitX / tileSize) * texture.width;
          const v = (hitZ / tileSize) * texture.height;
          const tx = ((Math.floor(u) % texture.width) + texture.width) % texture.width;
          const ty = ((Math.floor(v) % texture.height) + texture.height) % texture.height;
          const cell = texture.rows[ty]?.[tx];
          if (!cell || cell.transparent) continue;
          ch = cell.ch;
          color = cell.color ?? baseColor;
        } else if (checker && altColor) {
          const cellU = Math.floor(hitX / tileSize);
          const cellV = Math.floor(hitZ / tileSize);
          color = ((cellU + cellV) % 2 === 0) ? baseColor : altColor;
        }

        this.grid.set(sx, sy, ch, shadeColor(color, brightness * this.distanceLight(t)), t);
      }
    }
  }

  /**
   * Биллборд — спрайт, всегда обращённый к камере (как монстры в Doom).
   * Точка (x, y, z) — основание спрайта (ноги), спрайт растёт вверх.
   */
  drawBillboard3d(sprite, x, y, z, options = {}) {
    if (!sprite || !sprite.rows?.length) return;
    const camera = this.camera;
    const basis = this.cameraBasis();
    const width = this.grid.width;
    const height = this.grid.height;
    const worldHeight = options.height ?? 2;
    const worldWidth = worldHeight * (sprite.width / sprite.height);
    const cam = this.toCameraSpace(vec3(x, y, z));
    if (cam.z <= camera.near || cam.z > camera.far) return;

    const depth = cam.z;
    const pixelHeight = (worldHeight * basis.scale) / cam.z;
    const pixelWidth = (worldWidth * basis.scale) / cam.z;
    if (pixelWidth < 0.4 || pixelHeight < 0.4) return;

    const centerX = width / 2 + (cam.x * basis.scale) / cam.z;
    const baseY = height / 2 - (cam.y * basis.scale) / cam.z;
    const light = this.distanceLight(depth) * (options.brightness ?? 1);
    const columnWidth = pixelWidth / sprite.width;
    const rowHeight = pixelHeight / sprite.height;

    for (let row = 0; row < sprite.height; row++) {
      for (let column = 0; column < sprite.width; column++) {
        const cell = sprite.rows[row][column];
        if (!cell || cell.transparent) continue;
        const x0 = centerX - pixelWidth / 2 + column * columnWidth;
        const y0 = baseY - pixelHeight + row * rowHeight;
        const px0 = Math.floor(x0);
        const px1 = Math.ceil(x0 + columnWidth) - 1;
        const py0 = Math.floor(y0);
        const py1 = Math.ceil(y0 + rowHeight) - 1;
        const color = shadeColor(cell.color ?? options.color ?? null, light);
        for (let py = py0; py <= py1; py++) {
          for (let px = px0; px <= px1; px++) {
            this.grid.set(px, py, cell.ch, color, depth);
          }
        }
      }
    }
  }

  /** Каркасное отображение меша. */
  drawMesh(mesh, options = {}) {
    if (!mesh || !mesh.vertices?.length) return;
    const offset = vec3(options.x ?? 0, options.y ?? 0, options.z ?? 0);
    const rotation = options.rotation ?? 0;
    const scale = options.scale ?? 1;

    const vertices = mesh.vertices.map((vertex) => {
      let point = vecScale(vec3(vertex.x, vertex.y, vertex.z), scale);
      if (rotation) {
        point = transformPoint(rotationY(rotation), point);
      }
      return vecAdd(point, offset);
    });

    const projected = vertices.map((vertex) => this.project(vertex));
    const color = options.color ?? null;

    for (const edge of mesh.edges ?? []) {
      const [from, to] = edge;
      const a = projected[from];
      const b = projected[to];
      if (!a || !b) continue;
      const depth = (a.depth + b.depth) / 2;
      const shade = depthShade(depth, this.camera.near, this.camera.far);
      this.drawScreenLine(a.x, a.y, b.x, b.y, color, shade, depth);
    }

    for (const face of mesh.faces ?? []) {
      const faceColor = face.color ?? color;
      const points = face.indices.map((index) => projected[index]).filter(Boolean);
      if (points.length < 3) continue;
      const centroid = points.reduce((acc, point) => ({ x: acc.x + point.x / points.length, y: acc.y + point.y / points.length }), { x: 0, y: 0 });
      const normal = faceNormal(vertices, face.indices);
      const light = Math.max(0.15, Math.abs(normal.z));
      const shade = ' .:-=+*#%@'[Math.min(8, Math.floor(light * 9))];
      for (let i = 0; i < points.length; i++) {
        const current = points[i];
        const next = points[(i + 1) % points.length];
        this.drawScreenLine(current.x, current.y, next.x, next.y, faceColor, shade, current.depth);
      }
      void centroid;
    }
  }
}

function faceNormal(vertices, indices) {
  if (indices.length < 3) return vec3(0, 0, 1);
  const a = vertices[indices[0]];
  const b = vertices[indices[1]];
  const c = vertices[indices[2]];
  return vecNormalize(vecCross(vecSub(b, a), vecSub(c, a)));
}

function depthShade(depth, near, far) {
  const t = clamp((depth - near) / Math.max(0.0001, far - near), 0, 1);
  const index = Math.min(DEPTH_SHADES.length - 1, Math.max(0, Math.round((1 - t) * (DEPTH_SHADES.length - 1))));
  return DEPTH_SHADES[index];
}

/** Умножает цвет на коэффициент освещения (дистанция + направленный свет). */
export function shadeColor(color, factor = 1) {
  if (!color || factor >= 0.995) return color;
  const k = clamp(factor, 0, 1.5);
  return [
    Math.max(0, Math.min(255, Math.round(color[0] * k))),
    Math.max(0, Math.min(255, Math.round(color[1] * k))),
    Math.max(0, Math.min(255, Math.round(color[2] * k))),
  ];
}

export { DEPTH_SHADES };
