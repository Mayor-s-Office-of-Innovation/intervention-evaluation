// Build exports from the same filtered data as the open map. Keep numeric
// values numeric and treat source-supplied names as text in spreadsheets.
function field(value) {
  if (typeof value === 'number') return String(value);
  const text = String(value ?? '');
  const safe = /^\s*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function countsDownload(label, filename, rows) {
  const button = document.createElement('button');
  button.className = 'map-download';
  button.type = 'button';
  button.textContent = label + ' (CSV)';
  button.onclick = () => downloadCSV(filename, rows());
  return button;
}

export function downloadCSV(filename, rows) {
  const csv = rows.map(row => row.map(field).join(',')).join('\r\n') + '\r\n';
  const file = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.download = filename + '.csv';
  link.href = URL.createObjectURL(file);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
