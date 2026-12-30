// Browsing categories defined for this page. Classify by whole final label,
// never free text or a partial keyword. New labels stay visible under Other.
const police = {
  'Violence, weapons & threats': [
    'AGG ASSAULT / ADW','ASSAULT / BATTERY','BOMB THREAT','FIGHT NO WEAPON','FIGHT W/WEAPONS',
    'HOMICIDE','KIDNAPPING','PERSON W/GUN','PERSON W/KNIFE','PERSON W/KNIFE CRIT','ROBBERY',
    'SHOOTING','SHOT SPOTTER','SHOTS FIRED','STABBING','STALKING','STRONGARM ROBBERY','THREATS / HARASSMENT'
  ],
  'Theft, burglary & fraud': [
    'AUTO BOOST / STRIP','BURGLARY','FRAUD','GRAND THEFT','PERSON BREAKING IN','PETTY THEFT',
    'PURSE SNATCH','RECOVER MISSING VEH','ROLLING DRUNK PERSON','STOLEN PROPERTY','STOLEN VEHICLE'
  ],
  'Traffic & parking': [
    'ABANDONED VEHICLE','DRUNK DRIVER','H&R INJURY ACCIDENT','H&R VEH ACCIDENT','INJURY VEH ACCIDENT',
    'TOW TRUCK','TRAF VIOLATION CITE','TRAF VIOLATION TOW','TRAFFIC HAZARD','TRAFFIC STOP','VEH ACCIDENT'
  ],
  'Health, welfare & missing people': [
    'AIDED CASE','INTOXICATED PERSON','MENTALLY DIST CRIT','MENTALLY DISTURBED','MISSING ADULT',
    'MISSING JUVENILE','PERSON DOWN','SENILE PERSON','SUICIDE ATT CRIT','SUICIDE ATTEMPT','WELL BEING CHECK'
  ],
  'Noise, disturbances & public space': [
    'AGGR SOLICITING','BLOCKED SIDEWALK','DEMO / PROTEST','HOMELESS COMPLAINT','INDECENT EXPOSURE',
    'NOISE NUISANCE','PERSON SCREAMING','PROSTITUTE/SOLICITE','SIT/LIE ENFORCEMENT','TRESPASSER'
  ],
  'Suspicious activity': [
    'PROWLER','RINGING DOORBELL','SUSPICIOUS MAILING','SUSPICIOUS PERSON','SUSPICIOUS VEHICLE'
  ],
  'Alarms': [
    '3SI ACTIVATION','ALARM','AUDIBLE ALARM','MUNI ALARM','PANIC ALARM','SILENT ALARM',
    'SILENT HOLDUP ALARM','VEHICLE ALARM'
  ],
  'Vandalism & dumping': ['BROKEN WINDOW','GRAFFITI VANDALISM','PERSON DUMPING','VANDALISM'],
  'Fire, explosions & hazards': ['BONFIRE','EXPLOSION','EXPLOSIVE FOUND','FIRE','HAZMAT INCIDENT'],
  'Police assistance & operations': [
    'ARREST MADE','CITIZEN ARREST','CITIZEN STANDBY','EMERGENCY BACKUP','MEET W/CITIZEN',
    'MEET W/CITY EMPLOYEE','MEET W/OFFICER','PRISONER TRANSPORT','RESISTING ARREST','URGENT NOTIFICATION',
    'WANTED VEHICLE / SUB','YGC / JAIL BREAK'
  ]
};
const fire = {
  'Fire & smoke': [
    'Marine Fire','Outside Fire','Smoke Investigation (Outside)','Structure Fire / Smoke in Building','Vehicle Fire'
  ],
  'Rescues': [
    'Confined Space / Structure Collapse','Elevator / Escalator Rescue','Extrication / Entrapped (Machinery, Vehicle)',
    'High Angle Rescue','Water Rescue'
  ],
  'Alarms': ['Alarms'],
  'Traffic & transportation': ['Traffic Collision','Train / Rail Incident','Watercraft in Distress'],
  'Hazards & spills': [
    'Electrical Hazard','Explosion','Fuel Spill','Gas Leak (Natural and LP Gases)','HazMat',
    'Industrial Accidents','Odor (Strange / Unknown)','Suspicious Package'
  ],
  'Assistance & administration': [
    'Administrative','Assist Police','Citizen Assist / Service Call','Mutual Aid / Assist Outside Agency'
  ]
};
function index(groups) {
  return new Map(Object.entries(groups).flatMap(([group,types])=>types.map(type=>[type,group])));
}
const lookup = {police:index(police),fire:index(fire)};

export function categoryFor(service,type) {
  if (service==='medical') return type;
  if (service==='police') {
    if (/ (DV|CA|EA)$/.test(type) || type==='ELDERLY ABUSE') return 'Domestic violence & abuse';
    if (type.startsWith('SEXUAL ASSAULT')) return 'Sexual assault';
    if (['TRUANCY','JUVE BEYOND CONTROL','JUVENILE DISTURBANCE'].includes(type)) return 'Juvenile calls';
    if (['DEATH / CORONER','PSYCH EVAL / HOLD','Psych escort','416 for medication'].includes(type))
      return 'Health, welfare & missing people';
  }
  return lookup[service].get(type) || 'Other';
}

// Total and missing counts cover all source calls in the selected months.
// Priority columns only include records used in the geographic comparison.
export function directory(service,months) {
  const byName = new Map();
  function entry(type) {
    if (!byName.has(type)) byName.set(type,{type,category:categoryFor(service,type),counts:{},total:0,missing:0,mapped:0});
    return byName.get(type);
  }
  for (const m of months) {
    for (const [type,n] of m.totals) entry(type).total += n;
    for (const [type,n] of m.missing) entry(type).missing += n;
    const entries = m.types.map(entry);
    for (const place of m.places) {
      for (const [p,k] of place.calls) {
        const row = entries[k];
        row.mapped++;
        row.counts[p] = (row.counts[p] || 0)+1;
      }
    }
  }
  return [...byName.values()].sort((a,b)=>a.category.localeCompare(b.category)||a.type.localeCompare(b.type));
}

export function highMissingRates(types) {
  // Compare exact counts before rounding. Combine months before dividing.
  return types.filter(t=>5*t.missing>t.total)
    .sort((a,b)=>b.missing*a.total-a.missing*b.total || b.missing-a.missing || a.type.localeCompare(b.type));
}
