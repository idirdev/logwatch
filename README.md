# logwatch

> **[EN]** Real-time log file watcher and analyzer — tail, filter by level or pattern, parse JSON logs, track error rates and watch multiple files at once.
> **[FR]** Observateur et analyseur de fichiers de log en temps réel — tail, filtrer par niveau ou motif, parser les logs JSON, suivre les taux d'erreur et surveiller plusieurs fichiers à la fois.

---

## Features / Fonctionnalités

**[EN]**
- Tail and follow one or multiple log files simultaneously (`-f`)
- Filter lines by log level: error, warn, info, debug (`-l`)
- Grep by string (`-g`) or regex (`-e`) with optional highlighting (`-H`)
- Time-range filtering: show lines `--from` / `--to` a given timestamp
- JSON log parsing mode (`-j`) for structured log output
- Auto-detect format: plain, JSON, Apache access log, Nginx access log
- Stats mode (`-s`): live error/warn/info/debug counts and errors-per-minute rate
- Reads from stdin when no file argument is provided (pipe-friendly)
- Colorized output with `--no-color` option for plain text

**[FR]**
- Tail et suivi d'un ou plusieurs fichiers de log simultanément (`-f`)
- Filtrer les lignes par niveau de log : error, warn, info, debug (`-l`)
- Grep par chaîne (`-g`) ou regex (`-e`) avec surlignage optionnel (`-H`)
- Filtrage par plage horaire : afficher les lignes `--from` / `--to` un timestamp donné
- Mode de parsing des logs JSON (`-j`) pour une sortie de log structurée
- Détection automatique du format : plain, JSON, log d'accès Apache, log d'accès Nginx
- Mode stats (`-s`) : comptages live erreur/warn/info/debug et taux d'erreurs par minute
- Lit depuis stdin quand aucun argument de fichier n'est fourni (compatible avec les pipes)
- Sortie colorée avec option `--no-color` pour le texte brut

---

## Installation

```bash
npm install -g @idirdev/logwatch
```

---

## CLI Usage / Utilisation CLI

```bash
# Show last 20 lines / Afficher les 20 dernières lignes
logwatch app.log -n 20

# Follow a log file (like tail -f) / Suivre un fichier de log (comme tail -f)
logwatch app.log -f

# Filter errors only / Filtrer uniquement les erreurs
logwatch app.log -l error

# Filter errors and warnings, follow / Filtrer erreurs et avertissements, suivre
logwatch app.log -f -l error,warn

# Grep for a pattern / Chercher un motif
logwatch app.log -g "database"

# Regex filter / Filtre regex
logwatch app.log -e "timeout|connection refused"

# Highlight matches without filtering / Surligner sans filtrer
logwatch app.log -H -g "POST /api"

# Time range / Plage horaire
logwatch app.log --from "2026-03-16T08:00" --to "2026-03-16T09:00"

# Stats mode / Mode statistiques
logwatch app.log -f -s --stats-interval 30

# Watch multiple files / Surveiller plusieurs fichiers
logwatch access.log error.log -f -l error

# Pipe from stdin / Pipe depuis stdin
cat app.log | logwatch -l error
```

### Example Output / Exemple de sortie

```
Watching 2 file(s)...

access.log: 2026-03-16 08:42:11 INFO  GET /api/users 200 45ms
error.log:  2026-03-16 08:42:15 ERROR database connection timeout after 5000ms
error.log:  2026-03-16 08:42:16 ERROR failed to acquire connection from pool

──────────────────────────────────────────────────
 Rate Report
 Period: 30s
 Total: 142  ERR: 2  WARN: 5  INFO: 131  DEBUG: 4
 Errors/min: 4.0
──────────────────────────────────────────────────
```

---

## API (Programmatic) / API (Programmation)

```js
const { createWatcher, Watcher, parseLogLine, matchesFilter, formatLine } = require('@idirdev/logwatch');

// Create and start a watcher / Créer et démarrer un observateur
const watcher = createWatcher(['app.log', 'error.log'], {
  follow: true,
  tailLines: 50,
  format: 'auto',
});

watcher.on('line', (line, source) => {
  const parsed = parseLogLine(line);
  if (parsed.level === 'ERROR') {
    console.error('[ALERT]', parsed.message);
  }
});

watcher.on('error', (err) => console.error('Watcher error:', err.message));
watcher.start();

// Parse a log line manually / Parser une ligne de log manuellement
const entry = parseLogLine('2026-03-16T08:42:11Z [ERROR] db: connection refused');
// { timestamp: '2026-03-16T08:42:11Z', level: 'ERROR', message: 'db: connection refused' }

// Filter check / Vérification du filtre
const passes = matchesFilter(entry, { levels: ['ERROR', 'WARN'], grep: 'connection' });
```

---

## License

MIT — idirdev
