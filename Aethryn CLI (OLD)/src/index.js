/**
 * AETHRYN — публичный API пакета.
 *
 * Позволяет использовать движок как библиотеку:
 *
 * ```js
 * import { Engine, createRuntime } from 'aethryn';
 *
 * const engine = new Engine({ projectRoot: './my-game', headless: true });
 * await engine.start('src/main.aeth');
 * ```
 *
 * @module aethryn
 */

// --- Язык ------------------------------------------------------------------

export { createRuntime, SCRIPT_EXTENSIONS } from './lang/runtime.js';
export { tokenize } from './lang/lexer.js';
export { parse } from './lang/parser.js';
export { Interpreter, LuaError, LuaFunction } from './lang/interpreter.js';
export { createStandardLibrary } from './lang/stdlib.js';
export {
  LuaTable,
  isTable,
  rawGet,
  rawSet,
  rawLength,
  typeName,
} from './lang/values.js';
export {
  AethrynSyntaxError,
  AethrynRuntimeError,
  formatDiagnostics,
  describeErrorValue,
} from './lang/diagnostics.js';
export {
  patternFind,
  patternMatch,
  patternGmatch,
  patternGsub,
} from './lang/pattern.js';

// --- Движок ----------------------------------------------------------------

export { Engine, AETHRYN_VERSION, sleep } from './engine/engine.js';
export { createEngineApi } from './engine/api.js';
export { Scene, Entity } from './engine/scene.js';
export { Renderer, DEPTH_SHADES } from './engine/renderer.js';
export { CellGrid } from './engine/grid.js';
export { TerminalBackend, KEY_NAMES } from './engine/terminal.js';
export { InputState } from './engine/input.js';
export { TimerManager } from './engine/timer.js';
export { AudioManager } from './engine/audio.js';
export {
  parseSprite,
  parseHexColor,
  loadSpriteFile,
} from './engine/sprite.js';
export {
  vec3,
  vecAdd,
  vecSub,
  vecScale,
  vecDot,
  vecCross,
  vecLength,
  vecNormalize,
  vecDistance,
  vecLerp,
  identityMatrix,
  multiplyMatrices,
  translationMatrix,
  scalingMatrix,
  rotationY,
  rotationX,
  transformPoint,
  clamp,
  lerp,
  approach,
  degToRad,
  radToDeg,
  angleBetween,
} from './engine/math.js';
