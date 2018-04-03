'use strict';

/**
 * @module logwatch
 * @description Real-time log file watcher with filtering and pattern matching.
 *              Tails new lines appended to a file and emits parsed log entries.
 * @author idirdev
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { EventEmitter } = require('events');

// ---------------------------------------------------------------------------
// Log level constants
// ---------------------------------------------------------------------------

const LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'];
const LEVEL_ALIASES = { warning: 'warn', err: 'error', crit: 'fatal', critical: 'fatal' };

// ---------------------------------------------------------------------------
// LogParser
// ---------------------------------------------------------------------------

/**
 * Parses raw log lines into structured log entries.
 * Supports JSON logs, syslog format, Common Log Format, and plain text.
 */
class LogParser {
  /**
   * Parses a raw log line into a structured entry.
   * @param {string} line - Raw log line from file.
   * @returns {{ timestamp: string|null, level: string, message: string, source: string, raw: string }}
   * @example
   * const parser = new LogParser();
   * const entry = parser.parseLogLine('[2024-01-01T00:00:00Z] ERROR Something broke');
   * // => { timestamp: '2024-01-01T00:00:00Z', level: 'error', message: 'Something broke', ... }
   */
  parseLogLine(line) {
    if (!line || !line.trim()) {
      return { timestamp: null, level: 'info', message: '', source: 'plain', raw: line };
    }

    // 1. Try JSON
    const json = this._tryJSON(line);
    if (json) return json;

    // 2. Try syslog: "Jan 01 12:00:00 hostname process[pid]: message"
    const syslog = this._trySyslog(line);
    if (syslog) return syslog;

    // 3. Try Common Log Format: '127.0.0.1 - - [01/Jan/2024:00:00:00 +0000] "GET / HTTP/1.1" 200 1234'
    const clf = this._tryCLF(line);
    if (clf) return clf;

    // 4. Try bracketed timestamp + level: "[2024-01-01T00:00:00Z] ERROR message"
    const bracketed = this._tryBracketed(line);
    if (bracketed) return bracketed;

    // 5. Plain text — still try to detect a level keyword
    const level = this._detectLevel(line);
    return { timestamp: null, level, message: line.trim(), source: 'plain', raw: line };
  }

  /** @private */
  _tryJSON(line) {
    try {
      const obj = JSON.parse(line);
      if (typeof obj !== 'object' || obj === null) return null;
      const message = obj.message || obj.msg || obj.text || JSON.stringify(obj);
      const rawLevel = String(obj.level || obj.severity || obj.lvl || 'info').toLowerCase();
      const level = LEVEL_ALIASES[rawLevel] || (LEVELS.includes(rawLevel) ? rawLevel : 'info');
      const timestamp = obj.time || obj.timestamp || obj['@timestamp'] || null;
      return { timestamp: timestamp ? String(timestamp) : null, level, message: String(message), source: 'json', raw: line };
    } catch {
      return null;
    }
  }

  /** @private */
  _trySyslog(line) {
    // "Jan  1 12:00:00 host proc: msg" or "2024-01-01T00:00:00Z host proc: msg"
    const re = /^([A-Z][a-z]{2}\s+\d{1,2}\s+[\d:]+|\d{4}-\d{2}-\d{2}T[\d:.Z+-]+)\s+(\S+)\s+(\S+):\s*(.+)$/;
    const m = line.match(re);
    if (!m) return null;
    const level = this._detectLevel(m[4]);
    return { timestamp: m[1], level, message: m[4].trim(), source: 'syslog', raw: line };
  }

  /** @private */
  _tryCLF(line) {
    // 127.0.0.1 - frank [10/Oct/2000:13:55:36 -0700] "GET /apache_pb.gif HTTP/1.0" 200 2326
    const re = /^(\S+)\s+\S+\s+\S+\s+\[([^\]]+)\]\s+"(\S+\s+\S+\s+\S+)"\s+(\d{3})\s+/;
    const m = line.match(re);
    if (!m) return null;
    const code = parseInt(m[4], 10);
    const level = code >= 500 ? 'error' : code >= 400 ? 'warn' : 'info';
    return { timestamp: m[2], level, message: m[3] + ' ' + m[4], source: 'clf', raw: line };
  }

  /** @private */
  _tryBracketed(line) {
    // [timestamp] LEVEL message  or  timestamp LEVEL message
    const re = /^\[?([\d\-T:.Z+]+)\]?\s+([A-Z]+)\s+(.+)$/;
    const m = line.match(re);
    if (!m) return null;
    const rawLevel = m[2].toLowerCase();
    const level = LEVEL_ALIASES[rawLevel] || (LEVELS.includes(rawLevel) ? rawLevel : null);
    if (!level) return null;
    return { timestamp: m[1], level, message: m[3].trim(), source: 'bracketed', raw: line };
  }

  /** @private */
  _detectLevel(text) {
    const lower = text.toLowerCase();
    for (const lvl of ['fatal', 'error', 'warn', 'warning', 'info', 'debug', 'trace']) {
      if (lower.includes(lvl)) return LEVEL_ALIASES[lvl] || lvl;
    }
    return 'info';
  }
}

// ---------------------------------------------------------------------------
// Filter
// ---------------------------------------------------------------------------

/**
 * Matches parsed log entries against level, grep, and exclude criteria.
 */
class Filter {
  /**
   * @param {object} [opts={}] - Filter options.
   * @param {string|null} [opts.level=null] - Minimum log level to pass (e.g. 'warn').
   * @param {string|RegExp|null} [opts.grep=null] - Pattern that must match the message.
   * @param {string|RegExp|null} [opts.exclude=null] - Pattern that must NOT match the message.
   */
  constructor(opts = {}) {
    this.levelIndex = opts.level ? LEVELS.indexOf(opts.level.toLowerCase()) : -1;
    this.grep = opts.grep ? (opts.grep instanceof RegExp ? opts.grep : new RegExp(opts.grep, 'i')) : null;
    this.exclude = opts.exclude ? (opts.exclude instanceof RegExp ? opts.exclude : new RegExp(opts.exclude, 'i')) : null;
  }

  /**
   * Tests whether a parsed log entry passes all filter criteria.
   * @param {{ level: string, message: string }} entry - Parsed log entry.
   * @returns {boolean} True if the entry should be forwarded.
   * @example
   * const f = new Filter({ level: 'warn', grep: 'timeout' });
   * f.matches({ level: 'error', message: 'connection timeout' }); // true
   */
  matches(entry) {
    if (this.levelIndex >= 0) {
      const entryIndex = LEVELS.indexOf(entry.level);
      if (entryIndex < this.levelIndex) return false;
    }
    const text = entry.message;
    if (this.grep && !this.grep.test(text)) return false;
    if (this.exclude && this.exclude.test(text)) return false;
    return true;
  }
}

// ---------------------------------------------------------------------------
// Watcher
// ---------------------------------------------------------------------------

/**
 * Watches a log file for new lines and emits parsed, filtered entries.
 * Emits: 'line' (raw string), 'entry' (parsed object), 'error'.
 * @extends EventEmitter
 */
class Watcher extends EventEmitter {
  /**
   * @param {string} filePath - Absolute or relative path to the log file.
   * @param {object} [opts={}] - Options.
   * @param {object} [opts.filter={}] - Filter options forwarded to Filter constructor.
   * @param {boolean} [opts.tail=true] - If true, start from end of file; false reads from start.
   * @param {number} [opts.pollInterval=500] - Poll interval in ms when using watchFile.
   * @example
   * const watcher = new Watcher('/var/log/app.log', { filter: { level: 'error' } });
   * watcher.on('entry', e => console.log(e.level, e.message));
   * watcher.start();
   */
  constructor(filePath, opts = {}) {
    super();
    this.filePath = filePath;
    this.filter = new Filter(opts.filter || {});
    this.parser = new LogParser();
    this._tail = opts.tail !== false;
    this._pollInterval = opts.pollInterval || 500;
    this._position = 0;
    this._watcher = null;
    this._stats = { lines: 0, matched: 0, skipped: 0 };
  }

  /**
   * Starts watching the file. Initialises position to EOF if tail mode is on.
   * @returns {void}
   * @throws {Error} If the file does not exist.
   */
  start() {
    if (!fs.existsSync(this.filePath)) {
      throw new Error('File not found: ' + this.filePath);
    }
    if (this._tail) {
      this._position = fs.statSync(this.filePath).size;
    }
    this._watcher = fs.watchFile(
      this.filePath,
      { interval: this._pollInterval, persistent: false },
      (curr, prev) => {
        if (curr.size > prev.size) this._readNewLines();
        if (curr.size < prev.size) this._position = 0; // file rotated/truncated
      }
    );
  }

  /**
   * Stops the file watcher.
   * @returns {void}
   */
  stop() {
    if (this._watcher) {
      fs.unwatchFile(this.filePath);
      this._watcher = null;
    }
  }

  /**
   * Returns current watch statistics.
   * @returns {{ lines: number, matched: number, skipped: number }}
   */
  getStats() {
    return { ...this._stats };
  }

  /** @private */
  _readNewLines() {
    try {
      const stat = fs.statSync(this.filePath);
      if (this._position >= stat.size) return;
      const buf = Buffer.alloc(stat.size - this._position);
      const fd = fs.openSync(this.filePath, 'r');
      fs.readSync(fd, buf, 0, buf.length, this._position);
      fs.closeSync(fd);
      this._position = stat.size;
      const chunk = buf.toString('utf8');
      const lines = chunk.split('\n');
      for (const line of lines) {
        if (!line.trim()) continue;
        this._stats.lines++;
        this.emit('line', line);
        const entry = this.parser.parseLogLine(line);
        if (this.filter.matches(entry)) {
          this._stats.matched++;
          this.emit('entry', entry);
        } else {
          this._stats.skipped++;
        }
      }
    } catch (err) {
      this.emit('error', err);
    }
  }
}

// ---------------------------------------------------------------------------
// Module API
// ---------------------------------------------------------------------------

/**
 * Creates and returns a new Watcher instance.
 * @param {string} file - Path to the log file to watch.
 * @param {object} [opts={}] - Options forwarded to Watcher constructor.
 * @returns {Watcher}
 * @example
 * const w = createWatcher('/var/log/nginx/error.log', { filter: { level: 'error' } });
 * w.on('entry', e => console.log(e));
 * w.start();
 */
function createWatcher(file, opts = {}) {
  return new Watcher(file, opts);
}

/**
 * Parses a single raw log line into a structured entry.
 * @param {string} line - The raw log line.
 * @returns {{ timestamp: string|null, level: string, message: string, source: string, raw: string }}
 * @example
 * parseLogLine('{"level":"error","message":"oops"}');
 */
function parseLogLine(line) {
  return new LogParser().parseLogLine(line);
}

/**
 * Tests whether a parsed log entry matches a given filter configuration.
 * @param {{ level: string, message: string }} entry - Parsed log entry.
 * @param {object} filterOpts - Options forwarded to Filter constructor.
 * @returns {boolean}
 * @example
 * matchesFilter({ level: 'error', message: 'boom' }, { level: 'warn' }); // true
 */
function matchesFilter(entry, filterOpts) {
  return new Filter(filterOpts).matches(entry);
}

module.exports = { createWatcher, parseLogLine, matchesFilter, Watcher, LogParser, Filter, LEVELS };
