#!/usr/bin/env node
import process from 'node:process';
import { main } from '../src/cli/index.js';

main(process.argv.slice(2)).catch((error) => {
  process.stderr.write(`\n✖ AETHRYN: ${error?.message ?? error}\n`);
  if (process.env.AETHRYN_DEBUG) process.stderr.write(`${error?.stack ?? ''}\n`);
  process.exit(1);
});
