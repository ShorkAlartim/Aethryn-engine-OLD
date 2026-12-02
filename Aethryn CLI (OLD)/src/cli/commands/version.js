import process from 'node:process';
import { paint } from '../utils.js';

/**
 * `aethryn version` — версия движка.
 */

export async function run({ version }) {
  process.stdout.write(`AETHRYN ${version}\n`);
  process.stdout.write(`${paint('gray', 'Язык: Aethryn Script (синтаксис Lua) · Node.js ' + process.versions.node)}\n`);
}
