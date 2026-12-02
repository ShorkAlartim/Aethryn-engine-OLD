/**
 * Сцена AETHRYN: сущности (entities) и их компоненты.
 *
 * Сущность — таблица с полями:
 *   id, name, x, y, z, vx, vy, vz, sprite, mesh, color,
 *   width, height, depth, rotation, scale, tags, alive
 */

export class Entity {
  constructor(options = {}) {
    this.id = options.id ?? 0;
    this.name = options.name ?? `entity_${this.id}`;
    this.x = options.x ?? 0;
    this.y = options.y ?? 0;
    this.z = options.z ?? 0;
    this.vx = options.vx ?? 0;
    this.vy = options.vy ?? 0;
    this.vz = options.vz ?? 0;
    this.sprite = options.sprite ?? null;
    this.mesh = options.mesh ?? null;
    this.color = options.color ?? null;
    this.width = options.width ?? 1;
    this.height = options.height ?? 1;
    this.depth = options.depth ?? 1;
    this.rotation = options.rotation ?? 0;
    this.scale = options.scale ?? 1;
    this.tags = options.tags ?? [];
    this.alive = true;
    this.components = options.components ?? {};
  }
}

export class Scene {
  constructor(name = 'main') {
    this.name = name;
    this.entities = new Map();
    this.nextId = 1;
  }

  create(options = {}) {
    const entity = new Entity({ ...options, id: this.nextId++ });
    this.entities.set(entity.id, entity);
    return entity;
  }

  destroy(entity) {
    if (!entity) return false;
    entity.alive = false;
    return this.entities.delete(entity.id);
  }

  get(id) {
    return this.entities.get(id) ?? null;
  }

  clear() {
    this.entities.clear();
  }

  list() {
    return [...this.entities.values()];
  }

  findByTag(tag) {
    return this.list().filter((entity) => entity.tags.includes(tag));
  }

  update(delta) {
    for (const entity of [...this.entities.values()]) {
      entity.x += entity.vx * delta;
      entity.y += entity.vy * delta;
      entity.z += entity.vz * delta;
    }
  }
}
