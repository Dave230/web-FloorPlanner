// Merges findings/*.json and verdicts/*.json into ledger.json: one entry per finding with the auditor's and the
// verifier's severity, the verdict, the root-cause group and duplicates folded into the finding they repeat.
import fs from 'node:fs';
import path from 'node:path';

const dir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const read = folder => fs.readdirSync(path.join(dir, folder)).filter(f => f.endsWith('.json'))
  .flatMap(f => JSON.parse(fs.readFileSync(path.join(dir, folder, f), 'utf8')).map(r => ({ ...r, file: f })));
const findings = read('findings');
const verdicts = new Map(read('verdicts').map(v => [v.id, v]));
// Duplicates the verifiers recommended merging, on top of the duplicate_of fields of the records.
const merges = { 'F-14': 'F-52', 'F-57': 'F-12', 'F-41': 'F-75', 'F-42': 'F-15', 'F-24': 'F-34' };
const order = ['KRYTYCZNE', 'WYSOKIE', 'ŚREDNIE', 'SUGESTIE'];
const ledger = findings.map(f => {
  const v = verdicts.get(f.id) ?? {};
  return {
    id: f.id, surface: f.surface, title: f.title, paths: f.paths, poc: f.poc, claim: f.claim, evidence: f.evidence, fix: f.fix,
    auditor_severity: f.severity, verdict: v.verdict ?? 'unverified', severity: v.severity ?? f.severity,
    severity_reason: v.severity_reason ?? '', verifier_reason: v.reason ?? '', reproduced: v.reproduced ?? '',
    root_cause_group: v.root_cause_group ?? '', duplicate_of: f.duplicate_of ?? merges[f.id] ?? null
  };
}).sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity) || Number(a.id.slice(2)) - Number(b.id.slice(2)));
fs.writeFileSync(path.join(dir, 'ledger.json'), JSON.stringify(ledger, null, 2) + '\n');
const main = ledger.filter(f => !f.duplicate_of);
console.log('findings', ledger.length, 'unique', main.length, 'verdicts', JSON.stringify(Object.groupBy(ledger, f => f.verdict), (k, v) => Array.isArray(v) ? v.length : v));
for (const s of order) console.log(s.padEnd(10), main.filter(f => f.severity === s).map(f => f.id + (f.auditor_severity !== f.severity ? '(' + f.auditor_severity[0] + '→' + f.severity[0] + ')' : '')).join(' '));
console.log('duplicates', ledger.filter(f => f.duplicate_of).map(f => f.id + '→' + f.duplicate_of).join(' '));
