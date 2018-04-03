'use strict';

/**
 * @file logwatch.test.js
 * @description Tests for logwatch: LogParser, Filter, Watcher.
 * @author idirdev
 */

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { LogParser, Filter, Watcher, createWatcher, parseLogLine, matchesFilter, LEVELS } = require('../src/index.js');

// ---------------------------------------------------------------------------
// LogParser
// ---------------------------------------------------------------------------

describe('LogParser', () => {
  const parser = new LogParser();

  it('parses a JSON log line with level and message', () => {
    const entry = parser.parseLogLine(JSON.stringify({ level: 'error', message: 'Something failed' }));
    assert.equal(entry.level, 'error');
    assert.equal(entry.message, 'Something failed');
    assert.equal(entry.source, 'json');
  });

  it('parses a JSON log line with msg shorthand', () => {
    const entry = parser.parseLogLine(JSON.stringify({ level: 'warn', msg: 'watch out' }));
    assert.equal(entry.level, 'warn');
    assert.equal(entry.message, 'watch out');
  });

  it('normalises JSON log severity aliases (warning -> warn)', () => {
    const entry = parser.parseLogLine(JSON.stringify({ severity: 'warning', message: 'low disk' }));
    assert.equal(entry.level, 'warn');
  });

  it('parses a bracketed timestamp + LEVEL line', () => {
    const entry = parser.parseLogLine('[2024-01-15T08:30:00Z] ERROR Database connection lost');
    assert.equal(entry.level, 'error');
    assert.equal(entry.message, 'Database connection lost');
    assert.equal(entry.source, 'bracketed');
    assert.equal(entry.timestamp, '2024-01-15T08:30:00Z');
  });

  it('parses a Common Log Format line as info', () => {
    const entry = parser.parseLogLine('127.0.0.1 - frank [10/Oct/2000:13:55:36 -0700] "GET /index.html HTTP/1.1" 200 1234');
    assert.equal(entry.source, 'clf');
    assert.equal(entry.level, 'info');
  });

  it('parses a Common Log Format 500 line as error', () => {
    const entry = parser.parseLogLine('127.0.0.1 - - [10/Oct/2000:13:55:36 -0700] "POST /api HTTP/1.1" 500 0');
    assert.equal(entry.level, 'error');
  });

  it('falls back to plain text and detects level keyword', () => {
    const entry = parser.parseLogLine('WARN: disk space running low');
    assert.equal(entry.source, 'plain');
    assert.equal(entry.level, 'warn');
    assert.equal(entry.message, 'WARN: disk space running low');
  });

  it('handles empty string gracefully', () => {
    const entry = parser.parseLogLine('');
    assert.equal(entry.message, '');
    assert.equal(entry.level, 'info');
  });

  it('top-level parseLogLine() works like parser instance', () => {
    const entry = parseLogLine(JSON.stringify({ level: 'debug', message: 'trace call' }));
    assert.equal(entry.level, 'debug');
  });
});

// ---------------------------------------------------------------------------
// Filter
// ---------------------------------------------------------------------------

describe('Filter', () => {
  it('passes all entries when no criteria set', () => {
    const f = new Filter();
    assert.equal(f.matches({ level: 'info', message: 'hello' }), true);
  });

  it('filters by minimum level (warn blocks info and debug)', () => {
    const f = new Filter({ level: 'warn' });
    assert.equal(f.matches({ level: 'debug', message: '' }), false);
    assert.equal(f.matches({ level: 'info', message: '' }), false);
    assert.equal(f.matches({ level: 'warn', message: '' }), true);
    assert.equal(f.matches({ level: 'error', message: '' }), true);
  });

  it('filters by grep pattern (string)', () => {
    const f = new Filter({ grep: 'timeout' });
    assert.equal(f.matches({ level: 'error', message: 'connection timeout exceeded' }), true);
    assert.equal(f.matches({ level: 'error', message: 'disk full' }), false);
  });

  it('filters by grep pattern (RegExp)', () => {
    const f = new Filter({ grep: /^ERROR/i });
    assert.equal(f.matches({ level: 'error', message: 'ERROR: bad request' }), true);
    assert.equal(f.matches({ level: 'error', message: 'something ERROR in the middle' }), false);
  });

  it('excludes lines matching exclude pattern', () => {
    const f = new Filter({ exclude: 'healthcheck' });
    assert.equal(f.matches({ level: 'info', message: 'GET /healthcheck 200' }), false);
    assert.equal(f.matches({ level: 'info', message: 'GET /api/users 200' }), true);
  });

  it('combines level + grep + exclude', () => {
    const f = new Filter({ level: 'warn', grep: 'disk', exclude: 'snapshot' });
    assert.equal(f.matches({ level: 'warn', message: 'disk almost full' }), true);
    assert.equal(f.matches({ level: 'info', message: 'disk almost full' }), false);
    assert.equal(f.matches({ level: 'warn', message: 'disk snapshot created' }), false);
  });

  it('top-level matchesFilter() works', () => {
    assert.equal(matchesFilter({ level: 'error', message: 'boom' }, { level: 'warn' }), true);
    assert.equal(matchesFilter({ level: 'debug', message: 'trace' }, { level: 'warn' }), false);
  });
});

// ---------------------------------------------------------------------------
// Watcher (with temp file)
// ---------------------------------------------------------------------------

describe('Watcher', () => {
  let tmpFile;

  before(() => {
    tmpFile = path.join(os.tmpdir(), 'logwatch-test-' + Date.now() + '.log');
    fs.writeFileSync(tmpFile, '');
  });

  after(() => {
    try { fs.unlinkSync(tmpFile); } catch {}
  });

  it('throws when file does not exist', () => {
    const w = new Watcher('/nonexistent/path/file.log');
    assert.throws(() => w.start(), /not found/i);
  });

  it('emits entry events for new lines appended to file', () => new Promise((resolve, reject) => {
    const w = createWatcher(tmpFile, { tail: false, pollInterval: 100 });
    const received = [];
    w.on('entry', (e) => {
      received.push(e);
      if (received.length >= 2) {
        w.stop();
        try {
          assert.equal(received[0].level, 'error');
          assert.equal(received[1].level, 'warn');
          resolve();
        } catch (err) {
          reject(err);
        }
      }
    });
    w.start();
    setTimeout(() => {
      fs.appendFileSync(tmpFile, JSON.stringify({ level: 'error', message: 'crash' }) + '\n');
      fs.appendFileSync(tmpFile, JSON.stringify({ level: 'warn', message: 'retry' }) + '\n');
    }, 50);
  }));

  it('filters entries by level', () => new Promise((resolve, reject) => {
    const w2File = path.join(os.tmpdir(), 'logwatch-filter-' + Date.now() + '.log');
    fs.writeFileSync(w2File, '');
    const w = createWatcher(w2File, { tail: false, pollInterval: 100, filter: { level: 'error' } });
    const received = [];
    w.on('entry', (e) => received.push(e));
    w.start();
    setTimeout(() => {
      fs.appendFileSync(w2File, JSON.stringify({ level: 'info', message: 'noise' }) + '\n');
      fs.appendFileSync(w2File, JSON.stringify({ level: 'error', message: 'critical' }) + '\n');
    }, 50);
    setTimeout(() => {
      w.stop();
      try {
        assert.equal(received.length, 1);
        assert.equal(received[0].level, 'error');
        try { fs.unlinkSync(w2File); } catch {}
        resolve();
      } catch (err) {
        try { fs.unlinkSync(w2File); } catch {}
        reject(err);
      }
    }, 400);
  }));

  it('getStats returns correct counts', () => new Promise((resolve, reject) => {
    const w3File = path.join(os.tmpdir(), 'logwatch-stats-' + Date.now() + '.log');
    fs.writeFileSync(w3File, '');
    const w = createWatcher(w3File, { tail: false, pollInterval: 100, filter: { level: 'warn' } });
    w.start();
    setTimeout(() => {
      fs.appendFileSync(w3File, JSON.stringify({ level: 'info', message: 'a' }) + '\n');
      fs.appendFileSync(w3File, JSON.stringify({ level: 'error', message: 'b' }) + '\n');
    }, 50);
    setTimeout(() => {
      w.stop();
      try {
        const s = w.getStats();
        assert.equal(s.lines, 2);
        assert.equal(s.matched, 1);
        assert.equal(s.skipped, 1);
        try { fs.unlinkSync(w3File); } catch {}
        resolve();
      } catch (err) {
        try { fs.unlinkSync(w3File); } catch {}
        reject(err);
      }
    }, 400);
  }));
});
