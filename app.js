'use strict';

const SAMPLE_LOGS = `[2026-12-03 09:14:02] INFO 192.168.1.15 GET /api/users 200 34ms "User list loaded"
[2026-12-03 09:14:18] WARN 10.0.0.42 POST /api/login?token=abc987xyz 401 120ms "Invalid password for admin@site.ru"
[2026-12-03 09:15:01] ERROR 192.168.1.15 GET /api/orders/99 500 845ms "Database timeout"
--- server worker restarted manually ---
[2026-12-03 09:15:33] INFO 172.16.0.8 POST /api/orders 201 62ms "Order created by user@mail.ru"
[2026-12-03 09:16:10] WARN 192.168.1.15 DELETE /api/users/5 403 18ms "Access denied"
[2026-12-03 09:16:45] INFO 10.0.0.42 GET /api/products?api_key=SECRET_KEY_42 200 29ms "Catalog fetched"
[2026-12-03 09:17:02] ERROR 192.168.1.15 GET /api/payments 502 1520ms "Upstream gateway error"
BROKEN LINE WITHOUT FORMAT
[2026-12-03 09:17:40] INFO 172.16.0.8 GET /api/health 200 5ms "OK"
[2026-12-03 09:18:11] WARN 85.140.12.99 GET /admin 404 11ms "Route not found"
[2026-12-03 09:18:55] ERROR 10.0.0.42 POST /api/export 500 910ms "Out of memory"`;

// g - все совпадения, m - ^ и $ работают для каждой строки
const LOG_REGEX = /^\[(?<timestamp>\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\] (?<level>INFO|WARN|ERROR) (?<ip>(?:\d{1,3}\.){3}\d{1,3}) (?<method>GET|POST|PUT|PATCH|DELETE) (?<path>\S+) (?<status>\d{3}) (?<duration>\d+)ms "(?<message>.*)"[ \t]*$/gm;

const COLUMNS = ['timestamp', 'level', 'ip', 'method', 'path', 'status', 'duration', 'message'];

// ---------- Обработка данных ----------

function parseLogs(rawText) {
  const entries = Array.from(rawText.matchAll(LOG_REGEX), ({ groups }) => ({
    ...groups,
    status: Number(groups.status),
    duration: Number(groups.duration),
  }));
  const total = rawText.split(/\r?\n/).filter((line) => line.trim() !== '').length;
  return { entries, total, failed: total - entries.length };
}

function calcStats(entries) {
  const count = entries.length;
  const errors = entries.filter((e) => e.status >= 400).length;
  const sum = entries.reduce((acc, e) => acc + e.duration, 0);
  const ipCounts = {};
  for (const { ip } of entries) ipCounts[ip] = (ipCounts[ip] || 0) + 1;
  return {
    count,
    errors,
    errorRate: count ? (errors / count) * 100 : 0,
    average: count ? sum / count : 0,
    max: entries.reduce((max, e) => Math.max(max, e.duration), 0),
    topIps: Object.entries(ipCounts).sort((a, b) => b[1] - a[1]).slice(0, 3),
  };
}

function filterEntries(entries, level, statusClass, query) {
  const q = query.trim().toLowerCase();
  return entries.filter((e) =>
    (level === 'all' || e.level === level) &&
    (statusClass === 'all' || Math.floor(e.status / 100) === Number(statusClass)) &&
    [e.ip, e.path, e.message].some((value) => value.toLowerCase().includes(q)));
}

function anonymizeLogs(text) {
  return text
    // IP: первые три октета сохраняем в $1
    .replace(/\b(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}\b/g, '$1.xxx')
    // Секреты: $1 - имя параметра вместе с ? или & и знаком =
    .replace(/([?&](?:token|api_key|password)=)[^&\s"#]*/gi, '$1***')
    // Email: $1 - первая буква, $2 - @домен
    .replace(/([\w%+-])[\w.%+-]*(@[\w-]+(?:\.[\w-]+)+)/g, '$1***$2');
}

// ---------- Интерфейс ----------

const $ = (id) => document.getElementById(id);
let parsedEntries = [];

function createEl(tag, text, className = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  return el;
}

function renderStats({ total, failed }, stats) {
  const items = [
    ['Всего строк', total],
    ['Распознано (запросов)', stats.count],
    ['Не распознано', failed],
    ['Ошибки 4xx/5xx', `${stats.errors} (${stats.errorRate.toFixed(1)}%)`],
    ['Среднее время ответа', `${stats.average.toFixed(1)} ms`],
    ['Максимальное время', `${stats.max} ms`],
    ['Топ-3 IP', stats.topIps.map(([ip, n]) => `${ip}: ${n}`).join('\n') || 'нет данных'],
  ];
  $('stats').replaceChildren(...items.map(([label, value]) => {
    const card = createEl('div', label, 'stat');
    card.append(createEl('b', value));
    return card;
  }));
}

function renderTable() {
  const rows = filterEntries(parsedEntries, $('levelFilter').value, $('statusFilter').value, $('search').value);
  $('logBody').replaceChildren(...rows.map((entry) => {
    const tr = createEl('tr', '', entry.level.toLowerCase());
    tr.append(...COLUMNS.map((key) => createEl('td', entry[key])));
    return tr;
  }));
  $('shown').textContent = `Показано: ${rows.length} из ${parsedEntries.length}`;
}

$('btnSample').addEventListener('click', () => {
  $('rawLogs').value = SAMPLE_LOGS;
});

$('btnParse').addEventListener('click', () => {
  const result = parseLogs($('rawLogs').value);
  parsedEntries = result.entries;
  renderStats(result, calcStats(parsedEntries));
  renderTable();
});

$('levelFilter').addEventListener('change', renderTable);
$('statusFilter').addEventListener('change', renderTable);
$('search').addEventListener('input', renderTable);

$('btnMask').addEventListener('click', () => {
  $('masked').textContent = anonymizeLogs($('rawLogs').value);
  $('copyStatus').textContent = '';
});

$('btnCopy').addEventListener('click', async () => {
  const text = $('masked').textContent;
  if (!text) {
    $('copyStatus').textContent = 'Сначала обезличьте логи';
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    $('copyStatus').textContent = 'Скопировано';
  } catch {
    $('copyStatus').textContent = 'Не удалось скопировать';
  }
});
