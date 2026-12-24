import { readFile } from 'node:fs/promises';

// Read actual downloads including popup controls, rather than rebuilding the
// same table in the test. All the numeric count columns are at the end.
export async function mapRows(page, selector) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 8000 }),
    page.locator(selector).click({ timeout: 8000 }),
  ]);
  const text = await readFile(await download.path(), 'utf8');
  return text.trimEnd().split('\r\n').slice(1);
}

export function columnTotal(rows, column = -1) {
  return rows.reduce((n, row) => n + Number(row.split(',').at(column)), 0);
}
