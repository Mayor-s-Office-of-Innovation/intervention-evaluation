// The homepage and Drug Activity dashboard use the same incident count.
export const dealerArrestsNote = `
  <p><strong>Each incident counts once</strong>, even if officers cite or arrest several people.
    The initial SFPD report must list drug dealing or distribution and record an adult citation or arrest.
    Possession of drugs or paraphernalia alone doesn’t count.</p>
  <p>SFPD groups citations and arrests together. For some offenses, officers can arrest someone,
    issue a citation and release them at the scene. The count doesn’t show how many people were booked
    or taken to jail.</p>`;

const policeReportNote = `
  <p><strong>Each police report counts once per measure.</strong> A report that lists both commercial
    burglary and commercial robbery adds one to the combined count. If it also lists shoplifting,
    it counts once for shoplifting too.</p>
  <p>One case can have several reports. Police can file a supplemental report to add details
    about stolen property or record a later arrest. It has its own report ID and counts separately
    if it meets the criteria for that measure.</p>
  <p>The <a href="https://sfdigitalservices.gitbook.io/dataset-explainers/sfpd-incident-report-2018-to-present"
    target="_blank" rel="noopener">SFPD data guide</a> calls the report ID <code>incident_id</code>
    and the case number <code>incident_number</code>.</p>`;

export const theftReportNote = `
  <p>The two goals for theft at businesses count only reports marked <strong>“Open or Active” when filed</strong>.
    A later arrest doesn’t change the status on the original report.
    That status doesn’t tell you whether the case is still open or who filed the report.</p>
  ${policeReportNote}`;

export const localReportNote = `
  <p>This count includes reports regardless of their status when filed.</p>
  ${policeReportNote}`;
