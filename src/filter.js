'use strict';

/**
 * LogFilter - Filters parsed log entries by grep, regex, level, and time range.
 */
class LogFilter {
  constructor(options = {}) {
    this.grep = options.grep || null;
    this.regex = options.regex ? new RegExp(options.regex, 'i') : null;
    this.levels = options.levels || null; // Array of uppercase level strings
    this.from = options.from ? this._parseTime(options.from) : null;
    this.to = options.to ? this._parseTime(options.to) : null;
  }

  /**
   * Test whether a parsed log entry matches all active filters.
   * @param {{ raw: string, timestamp: string|null, level: string|null, message: string }} entry
   * @returns {boolean}
   */
  match(entry) {
    // Level filter
    if (this.levels && this.levels.length > 0) {
      if (!entry.level || !this.levels.includes(entry.level)) {
        return false;
      }
    }

    // Grep (substring) filter
    if (this.grep) {
      const haystack = entry.raw.toLowerCase();
      if (!haystack.includes(this.grep.toLowerCase())) {
        return false;
      }
    }

    // Regex filter
    if (this.regex) {
      if (!this.regex.test(entry.raw)) {
        return false;
      }
    }

    // Time range filter
    if ((this.from || this.to) && entry.timestamp) {
      const ts = this._parseTime(entry.timestamp);
      if (ts) {
        if (this.from && ts < this.from) return false;
        if (this.to && ts > this.to) return false;
      }
    }

    return true;
  }

  /**
   * Check if any content filter is active (grep or regex).
   * @returns {boolean}
   */
  hasContentFilter() {
    return !!(this.grep || this.regex);
  }

  /**
   * Parse a time string into a Date object.
   * Supports ISO 8601, HH:MM, HH:MM:SS, and common date formats.
   * @param {string} timeStr
   * @returns {Date|null}
   */
  _parseTime(timeStr) {
    if (!timeStr) return null;

    // Already a Date
    if (timeStr instanceof Date) return timeStr;

    // ISO 8601 or full date-time
    const isoDate = new Date(timeStr);
    if (!isNaN(isoDate.getTime())) return isoDate;

    // HH:MM or HH:MM:SS (today)
    const timeOnly = timeStr.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (timeOnly) {
      const now = new Date();
      now.setHours(parseInt(timeOnly[1], 10));
      now.setMinutes(parseInt(timeOnly[2], 10));
      now.setSeconds(timeOnly[3] ? parseInt(timeOnly[3], 10) : 0);
      now.setMilliseconds(0);
      return now;
    }

    // Syslog-style: "Jan 15 10:30:00"
    const syslog = timeStr.match(/^([A-Z][a-z]{2})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})$/);
    if (syslog) {
      const months = {
        Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
        Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
      };
      const now = new Date();
      now.setMonth(months[syslog[1]] ?? 0);
      now.setDate(parseInt(syslog[2], 10));
      now.setHours(parseInt(syslog[3], 10));
      now.setMinutes(parseInt(syslog[4], 10));
      now.setSeconds(parseInt(syslog[5], 10));
      now.setMilliseconds(0);
      return now;
    }

    // Apache-style: "15/Jan/2024:10:30:00 +0000"
    const apache = timeStr.match(/^(\d{2})\/([A-Z][a-z]{2})\/(\d{4}):(\d{2}):(\d{2}):(\d{2})\s+([+-]\d{4})$/);
    if (apache) {
      const months = {
        Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
        Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12',
      };
      const iso = `${apache[3]}-${months[apache[2]]}-${apache[1]}T${apache[4]}:${apache[5]}:${apache[6]}${apache[7].slice(0, 3)}:${apache[7].slice(3)}`;
      const d = new Date(iso);
      if (!isNaN(d.getTime())) return d;
    }

    return null;
  }
}

module.exports = { LogFilter };
