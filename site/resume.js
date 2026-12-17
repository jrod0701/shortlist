// Reads a resume in the browser. The file is never uploaded anywhere.
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';

export async function readResume(file) {
  const buf = await file.arrayBuffer();
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) return pdfText(buf);
  if (name.endsWith('.docx')) return docxText(buf);
  if (name.endsWith('.txt')) return new TextDecoder().decode(buf);
  throw new Error('Use a PDF, .docx or .txt file. Older .doc files need to be saved as .docx first.');
}

async function pdfText(buf) {
  const pdfjs = await import(PDFJS + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: buf, isEvalSupported: false }).promise;
  let out = '';
  for (let i = 1; i <= doc.numPages; i++) {
    const { items } = await (await doc.getPage(i)).getTextContent();
    let y = null;
    for (const it of items) {
      if (y !== null && Math.abs(it.transform[5] - y) > 2 && !out.endsWith('\n')) out += '\n';
      out += it.str + (it.hasEOL ? '\n' : '');
      y = it.transform[5];
    }
    out += '\n';
  }
  return out;
}

// A .docx is a zip archive; find word/document.xml through the central directory.
async function docxText(buf) {
  const v = new DataView(buf);
  let end = buf.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("This Word file couldn't be read. Try saving it as a PDF.");
  let p = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const nameLen = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen));
    if (name === 'word/document.xml') {
      const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), at = v.getUint32(p + 42, true);
      const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
      let body = new Blob([new Uint8Array(buf, start, size)]);
      if (method === 8) body = await new Response(body.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      const xml = new DOMParser().parseFromString(await body.text(), 'application/xml');
      return [...xml.getElementsByTagName('w:p')].map(par => [...par.getElementsByTagName('*')].map(e =>
        e.nodeName === 'w:t' ? e.textContent : /^w:(tab|br)$/.test(e.nodeName) ? ' ' : '').join('')).join('\n');
    }
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  throw new Error("This Word file couldn't be read. Try saving it as a PDF.");
}

export function guessDetails(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const out = {
    email: text.match(/[\w.+-]+@[\w-]+\.[\w.-]*\w/)?.[0],
    phone: text.match(/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/)?.[0].trim(),
    linkedin: text.match(/(?:www\.)?linkedin\.com\/in\/[\w%-]+/i)?.[0],
  };
  if (out.linkedin) out.linkedin = 'https://' + out.linkedin;
  const name = (lines[0] || '').split(/[|,•]/)[0].trim().split(/\s+/);
  if (name.length >= 2 && name.length <= 4 && name.every(w => /^[A-Za-z.'’-]+$/.test(w)) && !/resume|curriculum/i.test(name.join(' '))) {
    const nice = w => w === w.toUpperCase() && w.length > 2 ? w[0] + w.slice(1).toLowerCase() : w;
    out.firstName = nice(name[0]);
    out.lastName = nice(name.at(-1));
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
}

const S = (label, re) => [label, new RegExp(re || `\\b${label}\\b`, 'i')];
export const SKILLS = [
  S('PMP', '\\bPMP\\b'), S('CAPM', '\\bCAPM\\b'), S('CSM / Scrum certification', '\\bCSM\\b|certified scrum|\\bPSM\\b'), S('PRINCE2'), S('Six Sigma', 'six sigma|\\blean\\b'),
  S('Agile'), S('Scrum'), S('Kanban'), S('Waterfall'), S('SAFe', 'scaled agile|\\bSAFe\\b(?= |,)(?=.{0,40}(agile|framework|certif))'), S('SDLC', '\\bSDLC\\b|software development life'),
  S('Jira'), S('Confluence'), S('Asana'), S('Smartsheet'), S('MS Project', '(ms|microsoft) project'), S('Monday.com', 'monday\\.com'), S('Trello'), S('ClickUp'), S('Wrike'), S('Notion'),
  S('Excel'), S('Power BI', 'power ?bi'), S('Tableau'), S('SQL'), S('SharePoint'), S('Visio'), S('Salesforce'), S('ServiceNow', 'service ?now'), S('SAP', '\\bSAP\\b'), S('Workday'), S('NetSuite'), S('HubSpot'), S('Procore'),
  S('Budgeting', 'budget'), S('Forecasting', 'forecast'), S('Scheduling', 'schedul|timeline'), S('Risk management', 'risk (management|mitigation|register|assessment)|(manage|mitigate|identify)\\w* (project )?risks?'),
  S('Stakeholder management', 'stakeholder'), S('Scope management', '\\bscope\\b'), S('Resource planning', 'resource (plan|allocat|manage)'), S('Change management', 'change (management|control)'),
  S('Vendor management', 'vendor|supplier|subcontractor'), S('Contracts', '\\bcontracts?\\b(?! (position|role|to hire))|\\bSOWs?\\b|statements? of work'), S('Procurement'), S('Reporting', 'status report|dashboards?|\\bKPIs?\\b|\\breporting\\b'),
  S('Cross-functional teams', 'cross[- ]functional'), S('Leading teams', '(led|lead|leading|manag(ed|ing)|supervis\\w+) (a |an |the )?(\\w+ ){0,3}teams?'), S('Process improvement', 'process (improvement|optimization)|continuous improvement|streamlin'),
  S('Requirements gathering', 'requirements? (gather|analys|defin|document)|business requirements|user stories'), S('Documentation', 'documentation|\\bSOPs?\\b'), S('Training', '\\btrain(ing|ed)\\b'), S('Implementation', 'implementations?\\b'), S('Onboarding'),
  S('Customer facing', 'client[- ]facing|customer[- ]facing|client relationship'), S('Executive communication', 'executives?\\b|c-suite|senior leadership'), S('Roadmaps', 'road ?maps?'), S('Quality assurance', 'quality (assurance|control)|\\bUAT\\b|acceptance testing'),
  S('Governance'), S('Portfolio management', 'portfolio'), S('PMO', '\\bPMO\\b|project management office'), S('Strategic planning', 'strategic plan'), S('Data analysis', 'data analy|analytics'),
  S('Healthcare', 'healthcare|\\bclinical\\b|\\bHIPAA\\b|\\bEHR\\b'), S('Finance industry', 'financial services|banking|fintech'), S('Insurance industry', 'insurance (industry|carrier|company|products)|\\bclaims\\b'), S('Construction'), S('Government', 'federal|government|public sector'), S('Marketing', 'marketing (campaign|team|project)s?'),
  S('Events', 'event (planning|management)'), S('Logistics', 'logistics|supply chain'), S('SaaS', '\\bSaaS\\b'), S('Cloud', '\\bAWS\\b|\\bAzure\\b|cloud (migration|infrastructure|platform)'), S('AI tools', '\\b(generative )?AI\\b (tools|projects)|\\bLLMs?\\b'),
];
export const findSkills = text => SKILLS.filter(([, re]) => re.test(text)).map(([l]) => l);
