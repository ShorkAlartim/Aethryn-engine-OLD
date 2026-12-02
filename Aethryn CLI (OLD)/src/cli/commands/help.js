import { printHelp } from '../index.js';

/**
 * `aethryn help` — справка.
 */

export async function run({ args }) {
  printHelp(args[0]);
}
