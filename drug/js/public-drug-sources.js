// Match the map's stored offsets without publishing request IDs in the snapshot.
// At a half step, JS floating-point subtraction can round differently from
// DataSF decimal arithmetic. Test each endpoint with the build's own rule.
function bounds(column, origin, offset) {
  const center = Math.round(origin * 1e5) + offset;
  const low = (center - 0.5) / 1e5, high = (center + 0.5) / 1e5;
  const inclusive = value => Math.round((value - origin) * 1e5) === offset ? '=' : '';
  return `${column} >${inclusive(low)} ${low} AND ${column} <${inclusive(high)} ${high}`;
}

export function recordLinks(day, nextDay, points) {
  // Multiple reports at one spot need just one predicate, even across pages.
  const locations = [...new Set(points.map(({ lon, lat }) =>
    `(${bounds('long', -122.4, lon)} AND ${bounds('lat', 37.78, lat)})`))];
  const urls = [];
  // Keep URLs below 2 KB even when many locations have reports on the same day.
  for (let i = 0; i < locations.length; i += 10) {
    const query = 'SELECT service_request_id, date_trunc_ymd(requested_datetime) AS day, service_details, lat, long ' +
      "WHERE service_details='public_drug_activity' " +
      `AND requested_datetime >= '${day}' AND requested_datetime < '${nextDay}' ` +
      `AND (${locations.slice(i, i + 10).join(' OR ')}) ORDER BY service_request_id LIMIT 50000`;
    urls.push('https://data.sf.gov/resource/vw6y-z8j6.json?' + new URLSearchParams({ $query: query }));
  }
  return urls;
}
