/**
 * Математика AETHRYN: векторы, матрицы и вспомогательные функции.
 * Все углы — в радианах, если не указано иное.
 */

export function vec3(x = 0, y = 0, z = 0) {
  return { x, y, z };
}

export function vecAdd(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function vecSub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function vecScale(a, s) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function vecDot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function vecCross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function vecLength(a) {
  return Math.sqrt(vecDot(a, a));
}

export function vecNormalize(a) {
  const length = vecLength(a);
  if (length === 0) return vec3(0, 0, 0);
  return vecScale(a, 1 / length);
}

export function vecDistance(a, b) {
  return vecLength(vecSub(a, b));
}

export function vecLerp(a, b, t) {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

/** Матрица 4x4 в колоночном виде (column-major), как в WebGL. */
export function identityMatrix() {
  return [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ];
}

export function multiplyMatrices(a, b) {
  const result = new Array(16).fill(0);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += a[k * 4 + row] * b[column * 4 + k];
      }
      result[column * 4 + row] = sum;
    }
  }
  return result;
}

export function translationMatrix(x, y, z) {
  const matrix = identityMatrix();
  matrix[12] = x;
  matrix[13] = y;
  matrix[14] = z;
  return matrix;
}

export function scalingMatrix(x, y = x, z = x) {
  const matrix = identityMatrix();
  matrix[0] = x;
  matrix[5] = y;
  matrix[10] = z;
  return matrix;
}

export function rotationY(angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const matrix = identityMatrix();
  matrix[0] = c;
  matrix[2] = -s;
  matrix[8] = s;
  matrix[10] = c;
  return matrix;
}

export function rotationX(angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const matrix = identityMatrix();
  matrix[5] = c;
  matrix[6] = s;
  matrix[9] = -s;
  matrix[10] = c;
  return matrix;
}

export function transformPoint(matrix, point) {
  const x = matrix[0] * point.x + matrix[4] * point.y + matrix[8] * point.z + matrix[12];
  const y = matrix[1] * point.x + matrix[5] * point.y + matrix[9] * point.z + matrix[13];
  const z = matrix[2] * point.x + matrix[6] * point.y + matrix[10] * point.z + matrix[14];
  const w = matrix[3] * point.x + matrix[7] * point.y + matrix[11] * point.z + matrix[15];
  if (w !== 0 && w !== 1) return { x: x / w, y: y / w, z: z / w };
  return { x, y, z };
}

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function approach(current, target, delta) {
  if (current < target) return Math.min(current + delta, target);
  if (current > target) return Math.max(current - delta, target);
  return target;
}

export function degToRad(degrees) {
  return (degrees * Math.PI) / 180;
}

export function radToDeg(radians) {
  return (radians * 180) / Math.PI;
}

/** Угол между двумя векторами. */
export function angleBetween(a, b) {
  const denominator = vecLength(a) * vecLength(b);
  if (denominator === 0) return 0;
  return Math.acos(clamp(vecDot(a, b) / denominator, -1, 1));
}
