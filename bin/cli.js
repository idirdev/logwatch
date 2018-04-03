#!/usr/bin/env node
'use strict';

/**
 * @file cli.js
 * @description CLI for logwatch — tail and filter log files in real time.
 * @author idirdev
 */

const path = require('path');
const { createWatcher } = require('../src/index.js');

const args = process.argv.slice(2);

function printHelp() {
  console.log([
    'Usage:',
    '  logwatch <file> [options]',
    '',
    'Options:',
    '  --level   <level>    Minimum log level (trace|debug|info|warn|error|fatal)',
    '  --grep    <pattern>  Show only lines matching pattern',
    '  --exclude <pattern>  Hide lines matching pattern',
    '  --from-start         Read from beginning of file (default: tail)',
    '  --json               Output entries as JSON',
    '  --stats              Print stats on exit',
    '  --help               Show this help',
  ].join('\n'));
}

function parseArgs(argv) {
  const opts = { json: false, stats: false, tail: true };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') { opts.json = true; continue; }
    if (a === '--stats') { opts.stats = true; continue; }
    if (a === '--from-start') { opts.tail = false; continue; }
    if (a === '--help') { opts.help = true; continue; }
    if ((a === '--level' || a === '--grep' || a === '--exclude') && argv[i + 1]) {
      opts[a.slice(2)] = argv[++i];
      continue;
    }
    positional.push(a);
  }
  opts.positional = positional;
  return opts;
}

function main() {
  const opts = parseArgs(args);
  if (opts.help || opts.positional.length === 0) return printHelp();

  const filePath = path.resolve(opts.positional[0]);
  const filter = {};
  if (opts.level) filter.level = opts.level;
  if (opts.grep) filter.grep = opts.grep;
  if (opts.exclude) filter.exclude = opts.exclude;

  const watcher = createWatcher(filePath, { filter, tail: opts.tail });

  watcher.on('entry', (entry) => {
    if (opts.json) {
      console.log(JSON.stringify(entry));
    } else {
      const ts = entry.timestamp ? '[' + entry.timestamp + '] ' : '';
      console.log(ts + entry.level.toUpperCase().padEnd(5) + ' ' + entry.message);
    }
  });

  watcher.on('error', (err) => console.error('Error:', err.message));

  try {
    watcher.start();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  console.error('Watching ' + filePath + '  (Ctrl+C to stop)');

  process.on('SIGINT', () => {
    watcher.stop();
    if (opts.stats) {
      const s = watcher.getStats();
      console.error('\nStats: ' + s.lines + ' lines | ' + s.matched + ' matched | ' + s.skipped + ' skipped');
    }
    process.exit(0);
  });
}

main();
