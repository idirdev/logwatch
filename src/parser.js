'use strict';

/**
 * LogParser - Parses log lines into structured objects.
 * Supports: plain text, JSON, Apache Combined, Nginx, syslog-style, and generic timestamped.
 */
class LogParser {
  constructor(options = {}) {
    this.format = options.format || 'auto';
    this.forceJson = options.json || false;
  }

  /**
   * Parse a raw log line into a structured object.
   * @param {string} raw - The raw log line
   * @returns {{ raw: string, timestamp: string|null, level: string|null, message: string, source: string|null, meta: object }}
   */
  parse(raw) {
    if (typeof raw !== 'string') {
      raw = String(raw);
    }

    const result = {
      raw,
      timestamp: null,
      level: null,
      message: raw,
      source: null,
      meta: {},
    };

    if (!raw || raw.trim().length === 0) {
      return result;
    }

    // Force JSON parsing
    if (this.forceJson || this.format === 'json') {
      return this._parseJson(raw, result);
    }

    if (this.format === 'apache') {
      return this._parseApache(raw, result);
    }

    if (this.format === 'nginx') {
      return this._parseNginx(raw, result);
    }

    if (this.format === 'plain') {
      return this._parsePlain(raw, result);
    }

    // Auto-detect
    const trimmed = raw.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      const parsed = this._parseJson(raw, result);
      if (parsed.timestamp || parsed.level) return parsed;
    }

    // Try Apache Combined Log Format
    if (/^\d+\.\d+\.\d+\.\d+\s/.test(trimmed) || /^[\w.:]+\s+-\s+-\s+\[/.test(trimmed)) {
      const parsed = this._parseApache(raw, { ...result });
      if (parsed.meta.status) return parsed;
    }

    // Generic timestamped log
    return this._parsePlain(raw, result);
  }

  /**
   * Parse a JSON log line.
   */
  _parseJson(raw, result) {
    try {
      const obj = JSON.parse(raw.trim());

      result.timestamp = obj.timestamp || obj.time || obj.ts || obj['@timestamp'] || obj.date || null;
      result.level = this._normalizeLevel(obj.level || obj.severity || obj.loglevel || obj.lvl || null);
      result.message = obj.message || obj.msg || obj.text || obj.log || raw;
      result.source = obj.source || obj.logger || obj.module || obj.service || null;

      // Copy remaining fields into meta
      const knownKeys = new Set([
        'timestamp', 'time', 'ts', '@timestamp', 'date',
        'level', 'severity', 'loglevel', 'lvl',
        'message', 'msg', 'text', 'log',
        'source', 'logger', 'module', 'service',
      ]);
      for (const [key, value] of Object.entries(obj)) {
        if (!knownKeys.has(key)) {
          result.meta[key] = value;
        }
      }
    } catch {
      // Not valid JSON, return as-is
    }
    return result;
  }

  /**
   * Parse Apache Combined Log Format.
   * Format: IP - - [timestamp] "METHOD /path HTTP/x.x" status size "referer" "user-agent"
   */
  _parseApache(raw, result) {
    const regex = /^(\S+)\s+(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+"([^"]*?)"\s+(\d{3})\s+(\S+)(?:\s+"([^"]*?)"\s+"([^"]*?)")?/;
    const match = raw.match(regex);

    if (match) {
      result.timestamp = match[4];
      result.source = match[1];
      result.meta.user = match[3];
      result.meta.request = match[5];
      result.meta.status = parseInt(match[6], 10);
      result.meta.size = match[7] === '-' ? 0 : parseInt(match[7], 10);
      result.meta.referer = match[8] || null;
      result.meta.userAgent = match[9] || null;
      result.message = match[5];

      // Derive level from HTTP status
      const status = result.meta.status;
      if (status >= 500) result.level = 'ERROR';
      else if (status >= 400) result.level = 'WARN';
      else result.level = 'INFO';
    }
    return result;
  }

  /**
   * Parse Nginx log (same as Apache Combined by default).
   */
  _parseNginx(raw, result) {
    return this._parseApache(raw, result);
  }

  /**
   * Parse plain text log lines.
   * Handles common patterns like:
   *   2024-01-15T10:30:00Z [ERROR] Something happened
   *   2024-01-15 10:30:00 ERROR Something happened
   *   [2024-01-15 10:30:00] [error] Something happened
   *   Jan 15 10:30:00 hostname service[pid]: message
   */
  _parsePlain(raw, result) {
    // Pattern 1: ISO timestamp with bracketed level
    // 2024-01-15T10:30:00.000Z [ERROR] message
    let match = raw.match(/^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+\[(\w+)\]\s+(.*)$/);
    if (match) {
      result.timestamp = match[1];
      result.level = this._normalizeLevel(match[2]);
      result.message = match[3];
      return result;
    }

    // Pattern 2: ISO timestamp with bare level
    // 2024-01-15 10:30:00 ERROR message
    match = raw.match(/^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+(ERROR|WARN(?:ING)?|INFO|DEBUG|TRACE|FATAL|CRITICAL|NOTICE|VERBOSE|SILLY)\s+(.*)$/i);
    if (match) {
      result.timestamp = match[1];
      result.level = this._normalizeLevel(match[2]);
      result.message = match[3];
      return result;
    }

    // Pattern 3: Bracketed timestamp and level
    // [2024-01-15 10:30:00] [error] message
    match = raw.match(/^\[([^\]]+)\]\s+\[(\w+)\]\s+(.*)$/);
    if (match) {
      result.timestamp = match[1];
      result.level = this._normalizeLevel(match[2]);
      result.message = match[3];
      return result;
    }

    // Pattern 4: Syslog style
    // Jan 15 10:30:00 hostname service[pid]: message
    match = raw.match(/^([A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})\s+(\S+)\s+(\S+?)(?:\[\d+\])?:\s+(.*)$/);
    if (match) {
      result.timestamp = match[1];
      result.source = `${match[2]}/${match[3]}`;
      result.message = match[4];
      // Try to extract level from message
      const lvlMatch = result.message.match(/^(ERROR|WARN(?:ING)?|INFO|DEBUG|NOTICE|CRITICAL|FATAL)\b[:\s]*(.*)/i);
      if (lvlMatch) {
        result.level = this._normalizeLevel(lvlMatch[1]);
        result.message = lvlMatch[2] || result.message;
      }
      return result;
    }

    // Pattern 5: Level-first
    // ERROR: something happened
    // [ERROR] something happened
    match = raw.match(/^(?:\[)?(ERROR|WARN(?:ING)?|INFO|DEBUG|TRACE|FATAL|CRITICAL|NOTICE)(?:\])?\s*[:\-]\s*(.*)$/i);
    if (match) {
      result.level = this._normalizeLevel(match[1]);
      result.message = match[2];
      return result;
    }

    // Pattern 6: Try to extract just a level anywhere in the line
    match = raw.match(/\b(ERROR|WARN(?:ING)?|INFO|DEBUG|TRACE|FATAL|CRITICAL)\b/i);
    if (match) {
      result.level = this._normalizeLevel(match[1]);
    }

    return result;
  }

  /**
   * Normalize various level strings to standard: ERROR, WARN, INFO, DEBUG, TRACE
   */
  _normalizeLevel(level) {
    if (!level) return null;
    const upper = level.toUpperCase().trim();
    const map = {
      ERROR: 'ERROR',
      ERR: 'ERROR',
      FATAL: 'ERROR',
      CRITICAL: 'ERROR',
      CRIT: 'ERROR',
      EMERG: 'ERROR',
      ALERT: 'ERROR',
      PANIC: 'ERROR',
      WARNING: 'WARN',
      WARN: 'WARN',
      INFO: 'INFO',
      NOTICE: 'INFO',
      INFORMATION: 'INFO',
      DEBUG: 'DEBUG',
      DBG: 'DEBUG',
      VERBOSE: 'DEBUG',
      SILLY: 'DEBUG',
      TRACE: 'TRACE',
      TRC: 'TRACE',
    };
    return map[upper] || upper;
  }
}

module.exports = { LogParser };
