"""Freeze one citywide extract per signal before geographic assignment."""
import datetime
import hashlib
import json
from pathlib import Path
import subprocess
import urllib.parse

ROOT = Path(__file__).resolve().parents[2]
TODAY = datetime.date.today()
CUTOFF = (TODAY + datetime.timedelta(days=1)).isoformat()
PAGE = 10000

EMERGING = {
    "fraud": "incident_category = 'Fraud'",
    "dog_bites": "incident_description = 'Dog, Bite or Attack'",
    "street_robbery": "incident_subcategory = 'Robbery - Street'",
}


def registry(dash, signals, start):
    specs = {}
    for key, s in (signals | ({k: {"where": w} for k, w in EMERGING.items()} if dash == 'theft' else {})).items():
        first = s.get("detail", {}).get("start", start) if dash == 'theft' else start
        ds = s.get("dataset", "wg3w-h783")
        cols = s.get('select', '')
        if ds == 'wg3w-h783':
            cols = ('row_id, incident_id, incident_date, incident_datetime, report_datetime, resolution, '
                    'incident_description, intersection, latitude, longitude, point')
        elif ds == 'vw6y-z8j6':
            cols = 'service_request_id, requested_datetime, lat, long, address, point, point_geom'
            if key == 'encampment':
                cols += ', service_name, service_subtype, status_description, agency_responsible, source'
        # Each matching SFPD report can have multiple offense rows. Keep its ID
        # separate from the case number shared by initial and follow-up reports.
        unit = 'incident_id' if ds == 'wg3w-h783' else s['id_col']
        specs[key] = dict(dataset=ds, start=first, date=s.get('date_col','incident_date'),
                          id=unit, select=cols+', police_district', where=s['where'],
                          detail=[c for c, label in s.get('detail', [])] if dash != 'theft' else [],
                          distinct=True)
    return specs


def query(ds, sql):
    return 'https://data.sf.gov/resource/'+ds+'.json?'+urllib.parse.urlencode({'$query': sql})


def fetch(url):
    for attempt in range(3):
        try:
            return json.loads(subprocess.check_output(['curl', '-fsSL', '--compressed', '--max-time', '150',
                                                       '--retry', '3', '--retry-delay', '3', url]))
        except json.JSONDecodeError:
            if attempt == 2:
                raise


def pull(dash, specs, keys=()):
    cache = ROOT / dash / 'build/cache'
    cache.mkdir(exist_ok=True)
    keys = list(keys or specs)
    if 'encampment' in keys and 'encampment_only' not in keys:
        keys.append('encampment_only')
    for key in keys:
        spec = specs[key]
        if key == 'encampment_only':
            # The subset has to come from precisely the same snapshot as the combined signal.
            rows = [r for r in json.loads((cache/'encampment_raw.json').read_bytes())
                    if r.get('service_name') in ('Encampment','Encampments')]
        else:
            where = f"({spec['where']}) AND {spec['date']} >= '{spec['start']}' AND {spec['date']} < '{CUTOFF}'"
            rows = []
            limit = 5000 if spec['dataset'] == 'vw6y-z8j6' else PAGE
            while True:
                url = query(spec['dataset'], f"SELECT {spec['select']} WHERE {where} ORDER BY :id "
                                             f"LIMIT {limit} OFFSET {len(rows)}")
                page = fetch(url)
                rows.extend(page)
                print(f'{dash}/{key}: {len(rows):,} rows', flush=True)
                if len(page) < limit:
                    break
        if not rows:
            raise ValueError(f'{key}: empty source extract')
        raw = json.dumps(rows, separators=(',', ':')).encode()
        (cache/f'{key}_raw.json').write_bytes(raw)
        metadata = dict(**spec, end=CUTOFF, retrieved=datetime.datetime.now(datetime.timezone.utc).isoformat(),
                        sha256=hashlib.sha256(raw).hexdigest(), rows=len(rows))
        (cache/f'{key}_source.json').write_text(json.dumps(metadata))


def assign(dash, keys):
    subprocess.run(['node', str(ROOT/'shared/build/assign.mjs'), dash, *keys], check=True)


def publish_coverage(dash, specs, as_of=TODAY):
    """Publish date-bucketed reconciliation counts, never the recovery lookup or raw records."""
    cache = ROOT / dash / 'build/cache'
    reference = json.loads((ROOT/'shared/build/reference/manifest.json').read_text())
    checksum = hashlib.sha256(json.dumps(reference, separators=(',', ':')).encode()).hexdigest()
    cutoff = (as_of + datetime.timedelta(days=1)).isoformat()
    result = dict(reference=reference, districts=['Northern','Central','Mission','Tenderloin','Southern',
                  'Bayview','Park','Richmond','Ingleside','Taraval'], metrics={}, generated=as_of.isoformat())
    for key, spec in specs.items():
        coverage = json.loads((cache/f'{key}_coverage.json').read_text())
        meta = coverage['spec']
        if (meta['end'] != cutoff or coverage['reference'] != checksum or meta != json.loads((cache/f'{key}_source.json').read_text())
                or any(meta[k] != v for k, v in spec.items())):
            raise ValueError(f'{key}: stale inputs, re-run pull and assignment')
        for metric, record in coverage['metrics'].items():
            pred = meta['where']
            if key in ('shoplifting','commercial','vehicle') and metric != 'vehicle_detail':
                pred = f"({pred}) AND resolution=" + ("'Open or Active'" if key == metric else "'Cite or Arrest Adult'")
            record.update(dataset=meta['dataset'], date=meta['date'], where=pred, source=key,
                          count=f"count(distinct {meta['id']})" if meta['distinct'] else "count(*)",
                          snapshot=meta['sha256'], retrieved=meta['retrieved'], end=meta['end'])
            if coverage['audit']:
                record['agreement'] = coverage['audit']
            result['metrics'][metric] = record
    (ROOT/dash/'data/locations.json').write_text(json.dumps(result, separators=(',', ':')))
    return result


def monthly_query(spec, start, predicate=None, cutoff=CUTOFF):
    date = spec['date']
    count = f"count(distinct {spec['id']})" if spec['distinct'] else "count(*)"
    where = predicate or spec['where']
    return query(spec['dataset'], f"SELECT date_trunc_ym({date}) AS month, {count} AS reports "
                 f"WHERE ({where}) AND {date} >= '{start}' AND {date} < '{cutoff}' GROUP BY month ORDER BY month")
