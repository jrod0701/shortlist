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

// Letters need their paragraphs intact. A PDF only knows lines, so wrapped lines are joined back together.
export async function readLetter(file) {
  if (!file.name.toLowerCase().endsWith('.pdf')) return readResume(file);
  const doc = await openPdf(await file.arrayBuffer()), lines = [];
  for (let page = 1; page <= doc.numPages; page++) {
    const { items } = await (await doc.getPage(page)).getTextContent();
    let line = null;
    for (const it of items) {
      if (!it.str.trim()) { if (line && it.str) line.text += ' '; continue; }
      const x = it.transform[4], y = it.transform[5];
      if (!line || Math.abs(line.y - y) > 2) lines.push(line = { page, x, y, text: '', right: x });
      line.text += it.str;
      line.right = Math.max(line.right, x + it.width);
    }
  }
  const gaps = lines.slice(1).map((l, i) => l.page === lines[i].page ? lines[i].y - l.y : 0).filter(g => g > 0).sort((a, b) => a - b);
  const pitch = gaps[Math.floor(gaps.length / 5)] || 0, margin = Math.max(...lines.map(l => l.right));
  return lines.map((l, i) => {
    const text = l.text.trim(), next = lines[i + 1];
    if (!next) return text;
    const sameParagraph = next.page !== l.page || l.y - next.y <= pitch * 1.3;
    const words = next.text.trim(), firstWord = (next.right - next.x) * (words.split(/\s/)[0].length + 1) / words.length;
    if (sameParagraph && l.right + firstWord > margin * 0.98) return text + ' '; // the next word didn't fit, so the line wrapped
    return text + (sameParagraph && next.page === l.page ? '\n' : '\n\n');
  }).join('');
}

async function openPdf(buf) {
  const pdfjs = await import(PDFJS + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
  return pdfjs.getDocument({ data: buf, isEvalSupported: false }).promise;
}

async function pdfText(buf) {
  const doc = await openPdf(buf);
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

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen'];
export function guessDetails(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const out = {
    email: text.match(/[\w.+-]+@[\w-]+\.[\w.-]*\w/)?.[0],
    phone: text.match(/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/)?.[0].trim(),
    linkedin: text.match(/(?:www\.)?linkedin\.com\/in\/[\w%-]+/i)?.[0],
  };
  const years = text.match(/\b(\d{1,2}|[a-z]+)\+? years\b/i)?.[1].toLowerCase();
  if (years) out.years = /^\d+$/.test(years) ? years : WORDS.indexOf(years) > 0 ? String(WORDS.indexOf(years)) : '';
  const place = lines.slice(0, 6).join(' | ').match(/([A-Z][A-Za-z. ]+), ([A-Z]{2})\b/);
  if (place) [out.city, out.state] = [place[1].trim(), place[2]];
  // First job under Experience, written as "Title | Company".
  const at = lines.findIndex(l => /^(professional |work )?experience$/i.test(l));
  const job = at >= 0 && lines.slice(at + 1, at + 3).join(' ').match(/^([^|]{4,70}?) \| ([^|(]{2,50}?)(?= \(| \||  | (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{4})/);
  if (job) [out.currentTitle, out.currentCompany] = [job[1].trim(), job[2].trim()];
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
  S('PMP', '\\bPMP\\b'), S('CAPM', '\\bCAPM\\b'), S('CSPO', '\\bCSPO\\b|certified scrum product owner|\\bPSPO\\b'), S('CSM', '\\bCSM\\b|certified scrum ?master|\\bPSM\\b'), S('PRINCE2'), S('Six Sigma', 'six sigma|\\blean (manufacturing|method|process|certif)'),
  S('Backlog management', 'backlog'), S('User stories', 'user stor(y|ies)|acceptance criteria'), S('Product ownership', 'product owner(ship)?\\b'), S('Prioritization', 'prioriti[sz]'),
  S('Release management', 'release (management|calendar|planning|notes)|go-live'), S('Integrations', '\\bAPIs?\\b|integrations?\\b'), S('EDI', '\\bEDI\\b'), S('Mobile apps', 'mobile (app|product|inventory)|\\biOS\\b|\\bAndroid\\b'),
  S('AI and machine learning', '\\bAI\\b|machine learning|\\bLLMs?\\b'), S('Offshore teams', 'offshore|distributed (development|engineering) teams?'), S('B2B', '\\bB2B\\b'), S('Retail and restaurants', '\\bretail(ers?)?\\b|restaurants?|hospitality|point[- ]of[- ]sale|\\bPOS\\b'),
  S('Food and beverage', 'beverages?|\\bCPG\\b|consumer packaged'), S('Inventory', 'inventory'), S('Customer support', 'customer support|technical support|zendesk'), S('Account management', 'account manage(r|ment)'),
  S('Product strategy', 'product (strategy|vision)'), S('User research', 'user research|customer (discovery|interviews|research)|product discovery|usability'), S('Experimentation', 'a/b test|experimentation'), S('OKRs', '\\bOKRs?\\b'), S('Figma'), S('Wireframes', 'wireframes?|prototyp'),
  S('Agile'), S('Scrum'), S('Kanban'), S('Waterfall'), S('SAFe', 'scaled agile|\\bSAFe\\b(?= |,)(?=.{0,40}(agile|framework|certif))'), S('SDLC', '\\bSDLC\\b|software development life'),
  S('Jira'), S('Confluence'), S('Asana'), S('Smartsheet'), S('MS Project', '(ms|microsoft) project'), S('Monday.com', 'monday\\.com'), S('Trello'), S('ClickUp'), S('Wrike'), S('Notion'),
  S('Excel'), S('Power BI', 'power ?bi'), S('Tableau'), S('SQL'), S('SharePoint'), S('Visio'), S('Salesforce'), S('ServiceNow', 'service ?now'), S('SAP', '\\bSAP\\b'), S('Workday'), S('NetSuite'), S('HubSpot'), S('Procore'),
  S('Budgeting', 'budget'), S('Forecasting', 'forecast'), S('Scheduling', 'schedul|timeline'), S('Risk management', 'risk (and \\w+ )?(management|mitigation|register|assessment)|(manage|mitigate|identify)\\w* (project )?risks?'),
  S('Stakeholder management', 'stakeholder'), S('Scope management', '\\bscope\\b'), S('Resource planning', 'resource (plan|allocat|manage)'), S('Change management', 'change (management|control)'),
  S('Vendor management', 'vendor|supplier|subcontractor'), S('Contracts', '\\bcontracts?\\b(?! (position|role|to hire))|\\bSOWs?\\b|statements? of work'), S('Procurement'), S('Reporting', 'status report|dashboards?|\\bKPIs?\\b|\\breporting\\b'),
  S('Cross-functional teams', 'cross[- ]functional'), S('Leading teams', '(led|lead|leading|manag(ed|ing)|supervis\\w+) (a |an |the )?(\\w+ ){0,3}teams?'), S('Process improvement', 'process (improvement|optimization)|continuous improvement|streamlin'),
  S('Requirements gathering', 'requirements? (gather|analys|defin|document|and workflows)|(business|clear|product|technical|functional) requirements|wrote the requirements'), S('Documentation', 'documentation|\\bSOPs?\\b'), S('Training', '\\btrain(ing|ed)\\b'), S('Implementation', 'implementations?\\b'), S('Onboarding'),
  S('Customer facing', 'client[- ]facing|customer[- ]facing|client relationship'), S('Executive communication', 'executives?\\b|c-suite|senior leadership'), S('Roadmaps', 'road ?maps?'), S('Quality assurance', 'quality (assurance|control)|\\bUAT\\b|acceptance testing'),
  S('Governance'), S('Portfolio management', 'portfolio'), S('PMO', '\\bPMO\\b|project management office'), S('Strategic planning', 'strategic plan'), S('Data analysis', 'data analy|analytics'),
  S('Healthcare', 'healthcare|\\bclinical\\b|\\bHIPAA\\b|\\bEHR\\b'), S('Finance industry', 'financial services|banking|fintech'), S('Insurance industry', 'insurance (industry|carrier|company|products)|\\bclaims\\b'), S('Construction'), S('Government', 'federal|government|public sector'), S('Marketing', 'marketing (campaign|team|project)s?'),
  S('Events', 'event (planning|management)'), S('Logistics', 'logistics|supply chain'), S('SaaS', '\\bSaaS\\b'), S('Cloud', '\\bAWS\\b|\\bAzure\\b|cloud (migration|infrastructure|platform)'),
];
export const findSkills = text => SKILLS.filter(([, re]) => re.test(text)).map(([l]) => l);

// Certifications the resume describes as planned or in progress. These must never be presented as earned.
export const inProgress = text => ['PMP', 'CAPM', 'CSPO', 'CSM'].filter(c => {
  const mentions = text.split(/\n|(?<=[.;]) /).filter(l => new RegExp(`\\b${c}\\b`).test(l));
  return mentions.some(l => /candidate|planned|in progress|pursuing|expected|scheduled|studying/i.test(l));
});
const FAMILIES = { product: /product (owner|manager)/gi, core: /(project|program) (manager|coordinator|lead)|scrum master|delivery (manager|lead)/gi };
// Which kind of role the resume leans toward, by how often it names each.
export const roleFocus = text => {
  const n = Object.fromEntries(Object.entries(FAMILIES).map(([k, re]) => [k, (text.match(re) || []).length]));
  return n.product > n.core ? 'product' : 'core';
};
export const hasDegree = text => /bachelor|master'?s degree|\bB\.?[AS]\.?\b,? |\bMBA\b/i.test(text);
export function asks(desc) {
  const years = desc.match(/(\d{1,2})\s?\+?\s?(?:(?:-|–|to)\s?\d{1,2}\s?\+?\s?)?years?[’']? (?:of )?(?:\w+[ ,/-]+){0,6}experience/i)?.[1];
  const line = desc.split(/\n|(?<=[a-z]\.) /).find(l => /bachelor|\bBA\/BS\b|\bBS\/BA\b|undergraduate degree|4-year degree/i.test(l)) || '';
  return { years: +years || 0, degree: !line ? '' : /equivalent|experience in lieu|commensurate|preferred|a plus|nice to have|or (related|relevant) experience/i.test(line) ? 'flexible' : 'required' };
}
