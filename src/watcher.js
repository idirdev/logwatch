'use strict';

const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const readline = require('readline');

/**
 * LogWatcher - Watches a file for new content (tail -f style).
 * Emits 'line' for each new line, 'error' on failures, 'truncated' on file truncation.
 */
class LogWatcher extends EventEmitter {
  constructor(filePath, options = {}) {
    super();
    this.filePath = path.resolve(filePath);
    this.follow = options.follow !== undefined ? options.follow : false;
    this.tailLines = options.tailLines !== undefined ? options.tailLines : 10;
    this._watcher = null;
    this._offset = 0;
    this._readyResolve = null;
    this._readyPromise = new Promise((resolve) => {
      this._readyResolve = resolve;
    });
    this._stopped = false;
    this._debounceTimer = null;
  }

  /**
   * Returns a promise that resolves when the initial tail read is complete.
   */
  waitReady() {
    return this._readyPromise;
  }

  /**
   * Start watching the file.
   * First emits the last N lines, then watches for appended content.
   */
  async start() {
    try {
      await this._tailInitial();
      this._readyResolve();

      if (this.follow && !this._stopped) {
        this._startWatching();
      }
    } catch (err) {
      this.emit('error', err);
      this._readyResolve();
    }
  }

  /**
   * Read the last N lines of the file and emit them.
   */
  async _tailInitial() {
    const stat = fs.statSync(this.filePath);
    if (stat.size === 0) {
      this._offset = 0;
      return;
    }

    // Read entire file and take last N lines
    const lines = [];
    const stream = fs.createReadStream(this.filePath, { encoding: 'utf8' });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

    return new Promise((resolve, reject) => {
      rl.on('line', (line) => {
        lines.push(line);
        if (lines.length > this.tailLines) {
          lines.shift();
        }
      });
      rl.on('close', () => {
        for (const line of lines) {
          this.emit('line', line);
        }
        // Set offset to end of file for follow mode
        try {
          this._offset = fs.statSync(this.filePath).size;
        } catch (e) {
          this._offset = 0;
        }
        resolve();
      });
      rl.on('error', reject);
    });
  }

  /**
   * Start fs.watch on the file and read new content on changes.
   */
  _startWatching() {
    try {
      this._watcher = fs.watch(this.filePath, (eventType) => {
        if (this._stopped) return;
        // Debounce rapid changes
        if (this._debounceTimer) clearTimeout(this._debounceTimer);
        this._debounceTimer = setTimeout(() => this._readNewContent(), 50);
      });

      this._watcher.on('error', (err) => {
        this.emit('error', err);
      });
    } catch (err) {
      this.emit('error', err);
    }
  }

  /**
   * Read any new content appended since last offset.
   */
  _readNewContent() {
    if (this._stopped) return;

    let stat;
    try {
      stat = fs.statSync(this.filePath);
    } catch (err) {
      this.emit('error', err);
      return;
    }

    // File was truncated (e.g., log rotation)
    if (stat.size < this._offset) {
      this.emit('truncated');
      this._offset = 0;
    }

    if (stat.size === this._offset) return;

    const stream = fs.createReadStream(this.filePath, {
      encoding: 'utf8',
      start: this._offset,
      end: stat.size,
    });

    let buffer = '';
    stream.on('data', (chunk) => {
      buffer += chunk;
    });
    stream.on('end', () => {
      this._offset = stat.size;
      const lines = buffer.split(/\r?\n/);
      // Last element may be empty (trailing newline) or partial
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.length > 0 || (i < lines.length - 1)) {
          if (line.length > 0) {
            this.emit('line', line);
          }
        }
      }
    });
    stream.on('error', (err) => {
      this.emit('error', err);
    });
  }

  /**
   * Stop watching the file.
   */
  stop() {
    this._stopped = true;
    if (this._debounceTimer) {
      clearTimeout(this._debounceTimer);
    }
    if (this._watcher) {
      this._watcher.close();
      this._watcher = null;
    }
  }
}

module.exports = { LogWatcher };
