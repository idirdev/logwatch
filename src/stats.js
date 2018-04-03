'use strict';

class Stats {
  constructor() {
    this.counts = { error: 0, warn: 0, info: 0, debug: 0, other: 0 };
    this.rate = [];
    this.startTime = Date.now();
  }

  record(level) {
    const key = (level || 'other').toLowerCase();
    if (this.counts[key] !== undefined) this.counts[key]++;
    else this.counts.other++;
    this.rate.push(Date.now());
    this.rate = this.rate.filter(t => Date.now() - t < 60000);
  }

  getRate() { return this.rate.length; }
  getTotal() { return Object.values(this.counts).reduce((a, b) => a + b, 0); }
  getSummary() { return { ...this.counts, total: this.getTotal(), rate: this.getRate() + '/min', uptime: Math.floor((Date.now() - this.startTime) / 1000) + 's' }; }
}

/**
 * LogStats - structured stats for log entries with direct property access.
 * Tracks total count, per-level counts, and per-source counts.
 */
class LogStats {
  constructor() {
    this.total = 0;
    this.byLevel = {};
    this.bySource = {};
  }

  record(entry) {
    this.total++;
    const level = (entry && entry.level) ? entry.level : 'UNKNOWN';
    this.byLevel[level] = (this.byLevel[level] || 0) + 1;
    if (entry && entry.source) {
      this.bySource[entry.source] = (this.bySource[entry.source] || 0) + 1;
    }
  }

  reset() {
    this.total = 0;
    this.byLevel = {};
    this.bySource = {};
  }
}

module.exports = { Stats, LogStats };
