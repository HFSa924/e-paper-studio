const limit = 1000;
const trim = (value) =>
  String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim()
    .slice(0, 240);
const unescapeIcs = (value) =>
  trim(value.replace(/\\([nN,;\\])/g, (_, c) => (c.toLowerCase() === 'n' ? ' ' : c)));

export function parseIcs(input) {
  const unfolded = String(input).replace(/\r?\n[ \t]/g, '');
  if (!/^BEGIN:VCALENDAR\s*$/im.test(unfolded)) throw Error('需要 VCALENDAR 檔案');
  const results = [];
  let kind = null,
    record = null;
  for (const line of unfolded.split(/\r?\n/)) {
    if (line === 'BEGIN:VEVENT' || line === 'BEGIN:VTODO') {
      kind = line.slice(6);
      record = { kind };
    } else if (record && line === 'END:' + kind) {
      if (record.title && results.length < limit && record.status !== 'CANCELLED') results.push(record);
      kind = null;
      record = null;
    } else if (record) {
      const match = /^([A-Z-]+)(;[^:]*)?:(.*)$/.exec(line);
      if (!match) continue;
      const [, key, params, value] = match;
      if (key === 'SUMMARY') record.title = unescapeIcs(value);
      if (key === 'STATUS') record.status = value;
      if (key === 'DTSTART' || key === 'DUE') {
        const date = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value);
        if (date) {
          record.date = date[1] + '-' + date[2] + '-' + date[3];
          if (date[4]) record.time = date[4] + ':' + date[5];
          record.utc = !!date[7];
          record.zone = /TZID=([^;]+)/.exec(params || '')?.[1] || null;
        }
      }
      if (key === 'RRULE') record.recurring = true;
    }
  }
  return results.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
}

export function parseCsv(input) {
  const records = [];
  let row = [],
    cell = '',
    quoted = false;
  const source = String(input).replace(/^\uFEFF/, '');
  for (let i = 0; i <= source.length && records.length <= limit; i++) {
    const c = source[i];
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else if (c === undefined) throw Error('CSV 引號未關閉');
      else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === undefined) {
      row.push(cell.replace(/\r$/, ''));
      if (row.some((value) => value.trim())) records.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  const [head, ...data] = records,
    names = (head || []).map((v) => v.trim().toLowerCase());
  const index = names.findIndex((name) => ['title', 'summary', 'task', '標題', '內容'].includes(name));
  if (index < 0) throw Error('CSV 需要 title、summary 或 task 欄位');
  return data
    .map((values) => ({
      title: trim(values[index]),
      kind: /^(agenda|event|vevent)$/i.test(values[names.indexOf('type')] || '') ? 'VEVENT' : 'VTODO',
      date: trim(values[names.indexOf('date')]),
      time: trim(values[names.indexOf('time')]),
      status: /^(done|completed|true|1)$/i.test(values[names.indexOf('status')] || '') ? 'COMPLETED' : '',
    }))
    .filter((record) => record.title);
}

export function readFeedDocument(doc) {
  if (doc.getElementsByTagName('parsererror').length) throw Error('XML 內容無法讀取');
  const items = [...doc.getElementsByTagName('item'), ...doc.getElementsByTagNameNS('*', 'entry')];
  return items
    .slice(0, 100)
    .map((e) => ({
      kind: 'FEED',
      title: trim(e.getElementsByTagNameNS('*', 'title')[0]?.textContent),
      date: trim(
        e.getElementsByTagName('pubDate')[0]?.textContent ||
          e.getElementsByTagNameNS('*', 'updated')[0]?.textContent,
      ),
    }))
    .filter((v) => v.title);
}

export function summarizePersonal(records, today) {
  return {
    agenda: records
      .filter((item) => item.kind === 'VEVENT' && item.date === today)
      .slice(0, 16)
      .map((item) => [item.time, item.utc ? 'UTC' : item.zone, item.title].filter(Boolean).join(' ')),
    tasks: records
      .filter((item) => item.kind === 'VTODO' && item.status !== 'COMPLETED')
      .slice(0, 16)
      .map((item) => item.title),
    feed: records
      .filter((item) => item.kind === 'FEED')
      .slice(0, 16)
      .map((item) => item.title),
  };
}
