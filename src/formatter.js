'use strict';

const chalk = require('chalk');

/**
 * LogFormatter - Produces colorized console output for parsed log entries.
 */
class LogFormatter {
  constructor(options = {}) {
    this.color = options.color !== false;
    this.highlight = options.highlight || false;
    this.grep = options.grep || null;
    this.regex = options.regex ? new RegExp(options.regex, 'gi') : null;
  }

  /**
   * Format a parsed log entry into a colorized string.
   * @param {{ raw: string, timestamp: string|null, level: string|null, message: string, source: string|null, meta: object }} entry
   * @returns {string}
   */
  format(entry) {
    if (!this.color) {
      return this._formatPlain(entry);
    }

    const parts = [];

    // Timestamp
    if (entry.timestamp) {
      parts.push(chalk.gray(entry.timestamp));
    }

    // Level badge
    if (entry.level) {
      parts.push(this._colorLevel(entry.level));
    }

    // Source
    if (entry.source) {
      parts.push(chalk.cyan(`[${entry.source}]`));
    }

    // Message
    let msg = entry.message;
    if (this.highlight) {
      msg = this._applyHighlight(msg);
    }

    if (entry.level && !this.highlight) {
      msg = this._colorMessage(msg, entry.level);
    }

    parts.push(msg);

    // Meta fields (for JSON logs)
    const metaKeys = Object.keys(entry.meta);
    if (metaKeys.length > 0) {
      const metaParts = metaKeys.map(k => {
        const v = typeof entry.meta[k] === 'object'
          ? JSON.stringify(entry.meta[k])
          : String(entry.meta[k]);
        return chalk.gray(`${k}=`) + chalk.white(v);
      });
      parts.push(chalk.gray(' | ') + metaParts.join(chalk.gray(', ')));
    }

    return parts.join(' ');
  }

  /**
   * Format without colors.
   */
  _formatPlain(entry) {
    const parts = [];
    if (entry.timestamp) parts.push(entry.timestamp);
    if (entry.level) parts.push(`[${entry.level}]`);
    if (entry.source) parts.push(`[${entry.source}]`);
    parts.push(entry.message);

    const metaKeys = Object.keys(entry.meta);
    if (metaKeys.length > 0) {
      const metaParts = metaKeys.map(k => {
        const v = typeof entry.meta[k] === 'object'
          ? JSON.stringify(entry.meta[k])
          : String(entry.meta[k]);
        return `${k}=${v}`;
      });
      parts.push('| ' + metaParts.join(', '));
    }

    return parts.join(' ');
  }

  /**
   * Colorize a log level string.
   */
  _colorLevel(level) {
    switch (level) {
      case 'ERROR':
        return chalk.bgRed.white.bold(' ERROR ');
      case 'WARN':
        return chalk.bgYellow.black.bold(' WARN  ');
      case 'INFO':
        return chalk.bgBlue.white.bold(' INFO  ');
      case 'DEBUG':
        return chalk.bgGray.white(' DEBUG ');
      case 'TRACE':
        return chalk.bgBlackBright.white(' TRACE ');
      default:
        return chalk.inverse(` ${level} `);
    }
  }

  /**
   * Colorize the message body based on level.
   */
  _colorMessage(msg, level) {
    switch (level) {
      case 'ERROR':
        return chalk.red(msg);
      case 'WARN':
        return chalk.yellow(msg);
      case 'INFO':
        return chalk.blue(msg);
      case 'DEBUG':
        return chalk.gray(msg);
      case 'TRACE':
        return chalk.dim(msg);
      default:
        return msg;
    }
  }

  /**
   * Highlight matching patterns in the message.
   */
  _applyHighlight(msg) {
    let result = msg;

    if (this.grep) {
      const escaped = this.grep.replace(/[.*+?^${}()|[\]\]/g, '\$&');
      const grepRegex = new RegExp(`(${escaped})`, 'gi');
      result = result.replace(grepRegex, (match) => chalk.bgYellow.black(match));
    }

    if (this.regex) {
      // Reset lastIndex for global regex
      this.regex.lastIndex = 0;
      result = result.replace(this.regex, (match) => chalk.bgMagenta.white(match));
    }

    return result;
  }
}

module.exports = { LogFormatter };
