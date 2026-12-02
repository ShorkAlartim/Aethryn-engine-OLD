/**
 * Диагностика AETHRYN: ошибки синтаксиса и времени выполнения.
 */

export class AethrynSyntaxError extends Error {
  constructor(message, line = 1, col = 1, chunkName = '<chunk>') {
    super(message);
    this.name = 'AethrynSyntaxError';
    this.line = line;
    this.col = col;
    this.chunkName = chunkName;
  }

  format() {
    return `${this.chunkName}:${this.line}:${this.col}: ${this.message}`;
  }
}

export class AethrynRuntimeError extends Error {
  constructor(value, traceback = []) {
    const text = typeof value === 'string' ? value : describeErrorValue(value);
    super(text);
    this.name = 'AethrynRuntimeError';
    this.value = value;
    this.traceback = traceback;
  }

  format() {
    const head = typeof this.value === 'string' ? this.value : describeErrorValue(this.value);
    if (!this.traceback.length) return head;
    return [head, ...this.traceback].join('\n');
  }
}

export function describeErrorValue(value) {
  if (value === null || value === undefined) return 'nil';
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  if (typeof value === 'function') return 'function';
  if (typeof value === 'object') return 'table';
  return String(value);
}

/**
 * Форматирует список диагностик в читаемый вид.
 * @param {Array<{severity:string,message:string,line?:number,col?:number,chunkName?:string}>} diagnostics
 */
export function formatDiagnostics(diagnostics) {
  return diagnostics
    .map((d) => {
      const where = d.chunkName
        ? `${d.chunkName}${d.line ? `:${d.line}${d.col ? `:${d.col}` : ''}` : ''}: `
        : '';
      const severity = d.severity === 'error' ? 'ошибка' : d.severity === 'warning' ? 'предупреждение' : 'заметка';
      return `${where}${severity}: ${d.message}`;
    })
    .join('\n');
}
