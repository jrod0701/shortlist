import { readResume, readLetter, guessDetails, findSkills, inProgress, roleFocus, hasDegree, asks } from './resume.js?v=dev';
import { makeDocx } from './docx.js?v=dev';

const $ = s => document.querySelector(s);
const KEY = 'shortlist.v1';
const EMPTY = { profile: {}, resumeText: '', resumeFile: null, letter: '', tracked: {}, hidden: {}, hiddenCompanies: {}, picture: '', notes: {}, filters: {}, visit: '', lastVisit: '', guided: false };
const STAGES = { saved: 'Saved', applied: 'Applied', interview: 'Interviewing', offer: 'Offer', closed: 'Closed' };
const MODES = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site, ask about hybrid' };
const FIELDS = [
  ['firstName', 'First name'], ['lastName', 'Last name'], ['email', 'Email', 'email'], ['phone', 'Phone', 'tel'],
  ['city', 'City'], ['state', 'State'], ['zip', 'ZIP code'], ['linkedin', 'LinkedIn link', 'url'],
  ['website', 'Website', 'url'], ['currentTitle', 'Current or last title'], ['currentCompany', 'Current or last company'], ['years', 'Years of experience'],
  ['salary', 'Desired salary'], ['start', 'Earliest start date'],
  ['authorized', 'Authorized to work in the US', ['', 'Yes', 'No']], ['sponsorship', 'Needs visa sponsorship', ['', 'No', 'Yes']],
];

let state = load(), jobs = [], shown = 40, current = null, area = 'jobs', mySkills = [];

function load() {
  try { return { ...structuredClone(EMPTY), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return structuredClone(EMPTY); }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; }
  catch { toast("This browser is out of storage, so that change wasn't saved."); return false; }
}
function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(k => k != null && k !== false));
  return n;
}
const put = (node, ...kids) => node.replaceChildren(...kids.filter(k => k != null && k !== false && k !== ''));
let toastTimer;
function toast(msg, ...buttons) {
  clearTimeout(toastTimer);
  $('#toast').replaceChildren(msg, ...buttons.map(([label, fn]) => el('button', { textContent: label, onclick: () => { $('#toast').hidden = true; fn(); } })));
  $('#toast').hidden = false;
  if (!buttons.length) toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 4500);
}
async function copy(text, what) {
  try { await navigator.clipboard.writeText(text); toast(what + ' copied.'); } catch { toast("Copying didn't work. Select the text and copy it by hand."); }
}
const days = iso => Math.floor((Date.now() - new Date(iso.length === 10 ? iso + 'T12:00:00' : iso)) / 864e5);
const ago = iso => { const d = iso ? days(iso) : null; return d === null ? 'Date not listed' : d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : `${d} days ago`; };
const money = p => !p ? '' : (p[0] === p[1] ? `$${Math.round(p[0] / 1000)}k` : `$${Math.round(p[0] / 1000)}k to $${Math.round(p[1] / 1000)}k`);
const payText = j => money(j.pay) || (j.rate ? (j.rate[0] === j.rate[1] ? `$${j.rate[0]} an hour` : `$${j.rate[0]} to $${j.rate[1]} an hour`) : '');
const today = () => new Date().toLocaleDateString('en-CA');
const closesText = j => {
  if (!j.closes) return '';
  const left = -days(j.closes);
  return left <= 0 ? 'Closes today' : left === 1 ? 'Closes tomorrow' : left <= 10 ? `Closes in ${left} days` : `Closes ${new Date(j.closes + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
};

// "New" means first collected since the previous visit; a visit ends after four quiet hours.
if (!state.visit || Date.now() - new Date(state.visit) > 4 * 36e5) state.lastVisit = state.visit;
state.visit = new Date().toISOString();
save();

// ---------- encouragement ----------
const PEP = [
  'New day, new missions. Pick one that looks good and go get it.',
  'You’re the main character. These companies just don’t know it yet.',
  "You keep projects on track for a living. This is one more project, and you're the right person to run it.",
  "You don't need to meet every bullet point. If you can do most of the job, go for it.",
  'One good application today counts. So does a break with a cat.',
  'Every band needs a bass player, and every team needs someone holding it all together. That’s you.',
  'Find your groove: pick one job you like, and start there.',
  "Budgets, deadlines, big personalities: you've handled harder things than an application form.",
  "The right team is going to be so glad you applied.",
  'Steady rhythm wins. A little each day adds up.',
  "You bring calm to chaos. Plenty of companies are looking for exactly that.",
  'Curiosity is a good thing. Open the listing that caught your eye.',
];
const MILESTONES = { 1: 'First one done! That’s the hardest one.', 5: 'Five applications! You’ve found your rhythm.', 10: 'Ten applications! Encore!', 25: 'Twenty-five! That is serious dedication.', 50: 'Fifty! You’re a headliner.' };
function renderCheer() {
  const name = state.profile.firstName || 'Christina', h = new Date().getHours();
  const view = document.body.dataset.view, titles = { sites: 'More sites', tracker: 'My applications', me: 'Resume and details' };
  $('#hello').textContent = titles[view] || `${h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}${', ' + name}. You’ve got this!`;
  const week = Object.values(state.tracked).filter(t => t.appliedOn && days(t.appliedOn) < 7).length;
  $('#pep').textContent = (week ? `${week} ${week === 1 ? 'application' : 'applications'} in the last week. Nice work! ` : '') + PEP[Math.floor(Date.now() / 864e5) % PEP.length];
  $('#picture').hidden = $('#pictureClear').hidden = !state.picture;
  if (state.picture) $('#picture').src = state.picture;
}
function celebrate(stage, job) {
  const sent = Object.values(state.tracked).filter(t => t.appliedOn).length;
  const msg = { applied: MILESTONES[sent] || `Sent! ${job.company} would be lucky to have you.`, interview: `An interview with ${job.company}! They already see it. Go show them.`,
    offer: `An offer from ${job.company}! You did it!`, closed: 'Not this one, and that’s okay. It says nothing about how good you are. On to the next.' }[stage];
  if (!msg) return;
  const big = { applied: 'Mission passed', interview: 'Next mission', offer: 'You made it' }[stage];
  if (!big) toast(msg);
  else {
    const m = $('#mission').cloneNode(); // a fresh node restarts the animation
    $('#mission').replaceWith(m);
    m.append(el('b', { textContent: big }), el('span', { textContent: msg }));
    m.hidden = false;
    setTimeout(() => { m.hidden = true; m.replaceChildren(); }, 3600);
  }
  if (stage === 'closed') { document.querySelectorAll('.note-fly').forEach(n => n.remove()); return; }
  for (let i = 0; i < (stage === 'offer' ? 24 : 9); i++) {
    const n = el('span', { className: 'note-fly', textContent: ['🌴', '💗', '🎸', '🐾', '🦩'][i % 5], ariaHidden: 'true' });
    n.style.left = Math.random() * 92 + 'vw'; n.style.animationDelay = Math.random() * .7 + 's';
    document.body.append(n); setTimeout(() => n.remove(), 3500);
  }
}
$('#pictureFile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const img = await createImageBitmap(file), k = Math.min(1, 420 / Math.max(img.width, img.height));
    const c = el('canvas', { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const before = state.picture;
    state.picture = c.toDataURL('image/png');
    if (save()) toast('Picture added.'); else state.picture = before;
    renderCheer();
  } catch { toast("That picture couldn't be opened. Try a JPG or PNG."); }
};
$('#pictureClear').onclick = () => { state.picture = ''; save(); renderCheer(); };

// ---------- matching ----------
const middleman = j => j.company === 'Jobgether'; // posts for employers it doesn't name
const SENIOR = /\b(principal|director|head of|vice president|vp|staff|distinguished|group product)\b/i;
let planned = [];
function score() {
  const text = state.resumeText, focus = text ? roleFocus(text) : 'product';
  planned = inProgress(text);
  mySkills = findSkills(text).filter(s => !planned.includes(s));
  const mine = new Set(mySkills), degree = hasDegree(text), years = +state.profile.years || 0;
  for (const j of jobs) {
    j.have = j.wants.filter(s => mine.has(s));
    j.lack = j.wants.filter(s => !mine.has(s));
    const cover = j.have.length / Math.max(j.wants.length, 6);
    j.score = (mine.size ? cover * 64 : 0) + (j.kind === focus ? 26 : j.kind === 'adjacent' ? 8 : 18)
      + Math.max(0, 10 - (j.posted ? days(j.posted) : 20) / 3) - (middleman(j) ? 12 : 0);
    if (mine.size) {
      if (j.asks.degree === 'required' && !degree) j.score -= 12;
      if (years && j.asks.years > years) j.score -= Math.min(20, (j.asks.years - years) * 5);
      if (SENIOR.test(j.title)) j.score -= 10;
    }
    j.stars = !mine.size ? 0 : j.score >= 82 ? 5 : j.score >= 72 ? 4 : j.score >= 60 ? 3 : j.score >= 45 ? 2 : 1;
    j.fit = ['', '', '', 'Good match', 'Strong match', 'Top match'][j.stars];
  }
}

// ---------- hiding ----------
// "Acme, Inc." and "Acme" count as the same company.
const firm = name => (name.toLowerCase().replace(/\b(inc|llc|ltd|corp|corporation|company|co|systems)\b/g, '').replace(/[^\p{L}\p{N}]/gu, '') || name.toLowerCase());
const isHidden = j => !!(state.hidden[j.id] || state.hiddenCompanies[firm(j.company)]);
const hiddenJobs = () => jobs.filter(j => state.hidden[j.id]).sort((a, b) => String(state.hidden[b.id]).localeCompare(String(state.hidden[a.id])));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
let listY = 0; // where the list was on a phone before a job was opened
function backToList() {
  document.body.classList.remove('reading');
  if (!wide()) scrollTo(0, listY);
}
function hide(j, company) {
  const before = filtered(), at = before.findIndex(x => x.id === j.id), key = firm(j.company);
  if (company) state.hiddenCompanies[key] = { name: j.company, date: new Date().toISOString() };
  else state.hidden[j.id] = new Date().toISOString();
  save(); current = null;
  const next = wide() && (before.slice(at + 1).find(x => !isHidden(x)) || before.slice(0, Math.max(at, 0)).reverse().find(x => !isHidden(x)));
  if (next) open(next, false); else put($('#detail'), el('p', { className: 'empty', textContent: 'Choose a job to see the details.' }));
  renderList(); backToList();
  const n = company ? jobs.filter(x => firm(x.company) === key).length : 0;
  toast(company ? `${j.company} hidden (${plural(n, 'job')}).` : 'Job hidden.',
    ['Undo', () => { if (company) delete state.hiddenCompanies[key]; else delete state.hidden[j.id]; save(); if (wide()) open(j, false); renderList(); }], ['See hidden', openHidden], ['OK', () => {}]);
}
function renderHidden() {
  const companies = Object.entries(state.hiddenCompanies).sort(([, a], [, b]) => b.date.localeCompare(a.date)), list = hiddenJobs();
  const row = (title, sub, undo) => el('li', {}, el('span', {}, el('b', { textContent: title }), el('span', { className: 'meta', textContent: sub })),
    el('button', { textContent: 'Unhide', ariaLabel: `Unhide ${title}`, onclick: e => {
      const all = [...document.querySelectorAll('#hiddenList button')], i = all.indexOf(e.currentTarget);
      undo(); save(); renderList(); renderHidden();
      const left = document.querySelectorAll('#hiddenList button');
      (left[Math.min(i, left.length - 1)] || $('#hiddenClose')).focus();
    } }));
  put($('#hiddenList'),
    !companies.length && !list.length && el('p', { textContent: 'Nothing is hidden right now.' }),
    companies.length > 0 && el('h3', { textContent: 'Companies' }),
    companies.length > 0 && el('ul', {}, ...companies.map(([key, c]) => row(c.name, `${plural(jobs.filter(j => firm(j.company) === key).length, 'current job')}, plus any new ones`, () => { delete state.hiddenCompanies[key]; }))),
    list.length > 0 && el('h3', { textContent: 'Jobs' }),
    list.length > 0 && el('ul', {}, ...list.map(j => row(j.title, j.company + (state.hiddenCompanies[firm(j.company)] ? '. This company is hidden too.' : ''), () => { delete state.hidden[j.id]; }))));
}
function openHidden() { renderHidden(); $('#hidden').showModal(); $('#hidden').scrollTop = 0; }
$('#hiddenBtn').onclick = openHidden;
$('#hiddenClose').onclick = () => $('#hidden').close();
$('#hidden').onclick = e => { if (e.target === $('#hidden')) $('#hidden').close(); };

// ---------- job list ----------
function filtered() {
  const f = Object.fromEntries(['q', 'mode', 'kind', 'pay', 'age', 'sort'].map(k => [k, $('#' + k).value]));
  state.filters = { ...f, q: '' };
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return jobs.filter(j => !isHidden(j) && !!j.gig === (area === 'gigs') && !(j.closes && j.closes < today())
    && (!f.mode || j.mode === f.mode) && (!f.kind || j.kind === f.kind)
    && (!+f.pay || (j.pay ? j.pay[1] : j.rate ? j.rate[1] * 2080 : 0) >= +f.pay)
    && (!+f.age || (j.posted && days(j.posted) <= +f.age))
    && words.every(w => j.hay.includes(w)))
    .sort((a, b) => f.sort === 'new' ? (b.posted || '').localeCompare(a.posted || '') || b.score - a.score : b.score - a.score);
}
const starRow = j => j.stars >= 3 && el('span', { className: 'stars', role: 'img', ariaLabel: `${j.stars} of 5 stars for fit` }, '★'.repeat(j.stars), el('i', { textContent: '★'.repeat(5 - j.stars) }));
const isNew = j => state.lastVisit && j.firstSeen > state.lastVisit;
function renderList() {
  const found = filtered();
  $('#clear').hidden = !['q', 'mode', 'kind'].some(k => $('#' + k).value) && !+$('#pay').value && !+$('#age').value;
  $('#resumeHint').hidden = !!state.resumeText;
  const n = hiddenJobs().length + Object.keys(state.hiddenCompanies).length;
  $('#hiddenBtn').hidden = !n; $('#hiddenBtn').textContent = `Hidden (${n})`;
  $('#resultCount').textContent = found.length ? `${found.length} ${area === 'gigs' ? 'contract, freelance and part-time' : 'full-time'} ${found.length === 1 ? 'role' : 'roles'}` + (+$('#pay').value ? '. Jobs that don’t list pay are left out.' : '')
    : $('#mode').value === 'hybrid' || $('#mode').value === 'onsite' ? 'No local jobs in the current listings. Try the Tampa Bay links under More sites.' : 'No jobs match. Try widening the filters.';
  $('#list').replaceChildren(...found.slice(0, shown).map(j => {
    const stage = state.tracked[j.id]?.stage;
    const b = el('button', { onclick: () => open(j) },
      (stage || j.stars >= 3 || isNew(j)) && el('span', { className: 'flags' }, starRow(j), j.fit && el('span', { className: 'fit', textContent: j.fit }),
        stage ? el('span', { className: 'tag', textContent: STAGES[stage] }) : isNew(j) && el('span', { className: 'tag new', textContent: 'New' })),
      el('strong', { textContent: j.title }), el('span', { textContent: j.company }),
      el('span', { className: 'meta', textContent: [MODES[j.mode], j.gig, payText(j), ago(j.posted), j.closes && days(j.closes) >= -10 ? closesText(j) : ''].filter(Boolean).join(', ') }));
    if (current?.id === j.id) b.setAttribute('aria-current', 'true');
    return el('li', {}, b);
  }));
  $('#more').hidden = found.length <= shown;
}

// ---------- one job ----------
const fillLetter = (text, j) => text
  .replace(/\[(the )?(company|company name|employer)\]/gi, () => j.company)
  .replace(/\[(the )?(job title|job|position|role|title)\]/gi, () => j.title)
  .replace(/\[(today'?s )?date\]/gi, () => new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }));
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function coverNote(j) {
  if (state.notes[j.id]) return state.notes[j.id];
  if (state.letter) return fillLetter(state.letter, j);
  const p = state.profile, top = j.have.filter(s => !/PMP|CAPM|CSPO|CSM|PRINCE2|Product ownership|Food and|Retail and|B2B|SaaS|Six Sigma|Six Sigma|SAFe|industry|Customer facing/.test(s)).slice(0, 3).map(s => /^[A-Z][a-z]/.test(s) && !/Jira|Confluence|Asana|Smartsheet|Excel|Scrum|Agile|Kanban|Trello|Tableau|Salesforce|Notion|Power|Visio|Workday|Monday|Six|Click|Wrike|Share|Service|Net|Hub|Procore/.test(s) ? s.toLowerCase() : s);
  const listed = top.length > 1 ? top.slice(0, -1).join(', ') + ' and ' + top.at(-1) : top[0];
  const bg = p.currentTitle ? `I'm a ${p.currentTitle}${p.years ? ` with ${p.years} years of experience` : ''}` : p.years ? `I have ${p.years} years of relevant experience` : `My background is in ${j.kind === 'product' ? 'product' : 'project'} management`;
  return `Hello ${j.company} team,\n\nI'm applying for the ${j.title} role. ${bg}${listed ? `, and my work has involved ${listed}, which your posting asks for` : ''}.\n\n[Add one result you're proud of that relates to this job.]\n\n`
    + `I'd welcome the chance to talk about how I could help.\n\nThank you,\n${[p.firstName, p.lastName].filter(Boolean).join(' ') || '[Your name]'}${p.phone ? '\n' + p.phone : ''}${p.email ? '\n' + p.email : ''}`;
}
function tailorPrompt(j) {
  return `Help me tailor my resume to this job. Only use experience that is already in my resume; never invent or exaggerate anything. Suggest specific wording changes, list requirements I don't appear to meet, and write a short cover letter in a natural voice.\n\nJOB: ${j.title} at ${j.company}\n${j.desc}\n\nMY RESUME:\n${state.resumeText || '[paste resume here]'}`;
}
function track(j, stage) {
  const { id, title, company, url } = j, old = state.tracked[id];
  state.tracked[id] = { note: '', ...old, id, title, company, url, stage, date: old?.stage === stage ? old.date : new Date().toISOString() };
  if (stage === 'applied') state.tracked[id].appliedOn ||= new Date().toISOString();
  save(); counts(); renderCheer();
  if (old?.stage !== stage) celebrate(stage, j);
}
function apply(j) {
  const note = $('#note')?.value;
  if (note && !note.includes('[')) navigator.clipboard?.writeText(note).catch(() => {});
  window.open(j.url, '_blank', 'noopener');
  if (!state.tracked[j.id]) track(j, 'saved');
  open(j, false);
  toast(`Did you finish applying to ${j.company}?`, ['Yes, mark as applied', () => { track(j, 'applied'); if (current?.id === j.id) open(j, false); renderList(); }], ['Not yet', () => { }]);
}
function open(j, focus = true) {
  const keep = current?.id === j.id ? $('#detail').scrollTop : 0; // redrawing the same job shouldn't move it
  if (focus && !wide() && !document.body.classList.contains('reading')) listY = scrollY;
  current = j;
  const t = state.tracked[j.id];
  const note = el('textarea', { id: 'note', rows: 11, value: coverNote(j), oninput: e => { state.notes[j.id] = e.target.value; save(); } });
  const chips = (title, list, cls) => list.length ? [el('h3', { textContent: title }), el('p', { className: 'chips' }, ...list.map(s => el('span', { className: cls, textContent: s })))] : [];
  put($('#detail'),
    el('button', { id: 'back', textContent: 'Back to jobs', onclick: () => { current = null; renderList(); backToList(); } }),
    j.stars >= 3 && el('div', { className: 'flags' }, starRow(j), j.fit && el('span', { className: 'fit', textContent: j.fit })),
    el('h2', { textContent: j.title }),
    el('p', { className: 'sub', textContent: `${j.company.replace(/\.$/, '')}. ${[MODES[j.mode], j.gig, payText(j) || 'Pay not listed', 'Posted ' + ago(j.posted).toLowerCase(), closesText(j)].filter(Boolean).join(', ')}` }),
    el('p', { className: 'sub', textContent: `Location: ${j.location}` }),
    j.posted && days(j.posted) > 30 && el('p', { className: 'note', textContent: 'Still open on the company’s site, but posted over a month ago, so it may be close to filled.' }),
    j.checkLocation && el('p', { className: 'note', textContent: 'The listing is unclear about which states are allowed. Check that Florida is included before applying.' }),
    middleman(j) && el('p', { className: 'note', textContent: 'Jobgether posts this for another employer. If the description names the company, applying on that company’s own site is usually better.' }),
    el('div', { className: 'row' },
      el('button', { className: 'primary', textContent: 'Apply', onclick: () => apply(j) }),
      el('button', { textContent: t ? `In my applications: ${STAGES[t.stage]}` : 'Save', onclick: () => { if (t) show('tracker'); else { track(j, 'saved'); open(j, false); renderList(); } } }),
      el('button', { textContent: 'Hide job', onclick: () => hide(j) }),
      el('button', { textContent: 'Hide company', title: `Hide every job from ${j.company}`, onclick: () => hide(j, true) })),
    el('p', { className: 'meta', textContent: j.ats ? 'Opens the company’s own application form, where the autofill helper works best.' : `Opens the listing on ${j.source}, which links to the application.` }),
    j.asks.years > 0 && el('p', { textContent: `Mentions ${j.asks.years}+ years of experience.` }),
    state.resumeText && !hasDegree(state.resumeText) && j.asks.degree && el('p', { className: 'note', textContent: j.asks.degree === 'flexible'
      ? 'Mentions a bachelor’s degree, but the wording looks flexible. Your experience may count instead.'
      : 'Lists a bachelor’s degree. Many employers bend on this for solid experience, so it can still be worth a try.' }),
    ...(mySkills.length ? [...chips('What you already bring', j.have, 'have'), ...chips('Also mentioned (add to your resume if you have it)', j.lack.map(s => planned.includes(s) ? s + ' (in progress)' : s), '')] : chips('Skills mentioned', j.wants, '')),
    el('h3', { textContent: 'Cover letter' }), el('label', {}, state.letter ? 'Your letter, filled in for this job. Changes here apply only to this job. Clicking Apply copies it once any [brackets] are gone.'
      : 'A starting point to edit. Clicking Apply copies it once the [brackets] are gone.', note),
    !state.letter && el('p', { className: 'meta' }, 'Have your own letter? ', el('button', { className: 'link', textContent: 'Add it once and reuse it', onclick: () => { show('me'); $('#letter').focus(); } })),
    el('div', { className: 'row' }, el('button', { textContent: 'Copy letter', onclick: () => copy(note.value, 'Cover letter') }),
      el('button', { textContent: 'Download as Word', onclick: () => {
        saveBlob(makeDocx(note.value), `Cover letter - ${j.company}.docx`.replace(/[\\/:*?"<>|]/g, ''));
        toast(note.value.includes('[') ? 'Downloaded, but it still has [brackets] to fill in.' : 'Cover letter downloaded.');
      } }),
      el('button', { textContent: 'Copy AI tailoring prompt', title: 'Paste into Claude or another assistant', onclick: () => copy(tailorPrompt(j), 'Prompt, including the resume text,') })),
    el('h3', { textContent: 'Job description' }), el('p', { className: 'desc', textContent: j.desc || 'The full description is on the listing page.' }),
    el('p', {}, el('a', { href: j.url, target: '_blank', rel: 'noopener', textContent: j.ats ? `Read the full posting at ${j.company}` : `Source: ${j.source}` })));
  document.body.classList.add('reading');
  $('#detail').scrollTop = keep;
  if (focus) { renderList(); $('#detail').scrollTop = 0; $('#detail').focus({ preventScroll: true }); if (innerWidth <= 800) scrollTo(0, 0); }
}

// ---------- tracker ----------
function counts() {
  const n = Object.values(state.tracked).filter(t => t.stage !== 'closed').length;
  $('#trackCount').hidden = !n; $('#trackCount').textContent = n;
}
function renderBoard() {
  const all = Object.values(state.tracked).sort((a, b) => b.date.localeCompare(a.date));
  $('#board').replaceChildren(...Object.entries(STAGES).map(([key, label]) => {
    const mine = all.filter(t => t.stage === key);
    return el('div', {}, el('h3', {}, label + ' ', el('span', { textContent: mine.length })),
      key === 'saved' && !all.length && el('p', { className: 'empty', textContent: 'Your setlist starts here. Save a job you like and it will show up.' }), ...mine.map(t => {
      const pick = el('select', { ariaLabel: `Stage for ${t.title}`, onchange: e => { track(t, e.target.value); renderBoard(); renderList(); } },
        ...Object.entries(STAGES).map(([v, l]) => el('option', { value: v, textContent: l, selected: v === key })));
      return el('div', { className: 'card' }, el('strong', { textContent: t.title }), el('span', { textContent: t.company }),
        el('span', { className: 'meta', textContent: `${label} ${ago(t.date).toLowerCase()}` }),
        key === 'applied' && days(t.date) >= 7 && el('span', { className: 'due', textContent: 'Time to follow up' }), pick,
        el('textarea', { rows: 2, placeholder: 'Notes, contacts, next step', ariaLabel: `Notes for ${t.title}`, value: t.note || '', oninput: e => { t.note = e.target.value; save(); } }),
        el('div', { className: 'row', style: 'margin:0' }, t.url && el('a', { href: t.url, target: '_blank', rel: 'noopener', textContent: 'Open listing' }),
          el('button', { className: 'link', textContent: 'Remove', onclick: () => {
            delete state.tracked[t.id]; save(); counts(); renderCheer(); renderBoard(); renderList();
            toast('Removed.', ['Undo', () => { state.tracked[t.id] = t; save(); counts(); renderCheer(); renderBoard(); renderList(); }], ['OK', () => {}]);
          } })));
    }));
  }));
}
$('#addJobBtn').onclick = () => { $('#addJob').hidden = !$('#addJob').hidden; $('#addJob input').focus(); };
$('#addJob').onsubmit = e => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  track({ id: 'own-' + Date.now(), title: d.title, company: d.company, url: /^https?:\/\//i.test(d.url) ? d.url : '' }, 'saved');
  e.target.reset(); e.target.hidden = true; renderBoard();
};

// ---------- resume and details ----------
function renderMe() {
  $('#letter').value = state.letter; letterHint();
  $('#resumeText').value = state.resumeText;
  $('#resumeStatus').textContent = state.resumeFile ? `${state.resumeFile.name} is ready to attach to applications.` : state.resumeText ? 'Using pasted text. Add a file so it can be attached to applications.' : 'No resume added yet.';
  $('#skills').replaceChildren(...(mySkills.length ? mySkills.map(s => el('span', { className: 'have', textContent: s })) : ['None yet.']));
  $('#profile').replaceChildren(...FIELDS.map(([k, label, type]) => {
    const set = e => { state.profile[k] = e.target.value.trim(); if (save()) $('#savedMsg').textContent = 'Saved in this browser.'; renderCheer(); if (['city', 'state', 'zip'].includes(k)) renderElsewhere(); };
    return el('label', {}, label, Array.isArray(type)
      ? el('select', { onchange: set }, ...type.map(v => el('option', { value: v, textContent: v || 'Choose', selected: v === (state.profile[k] || '') })))
      : el('input', { type: type || 'text', value: state.profile[k] || '', oninput: set }));
  }));
}
function useText(text) {
  state.resumeText = text; score(); save(); renderList(); if (current) open(current, false);
}
$('#resumeFile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  $('#resumeError').textContent = '';
  if (file.size > 2e6) { $('#resumeError').textContent = 'That file is over 2 MB. Save a smaller copy and try again.'; return; }
  $('#resumeStatus').textContent = 'Reading the resume…';
  try {
    const text = (await readResume(file)).replace(/[ \t]+/g, ' ').trim();
    const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
    state.resumeFile = { name: file.name, type: file.type, data };
    for (const [k, v] of Object.entries(guessDetails(text))) state.profile[k] ||= v;
    useText(text);
    if (text.length < 200) $('#resumeError').textContent = 'Very little text was found, so this may be a scanned image. Paste the resume text below so matching works.';
    else toast(`Look at that: ${mySkills.length} skills found in your resume!`);
  } catch (err) { $('#resumeError').textContent = err.message || "The file couldn't be read. Paste the text below instead."; }
  renderMe(); renderCheer();
};
function letterHint() {
  $('#letterHint').textContent = !state.letter ? 'No letter yet. Until you add one, each job gets a short starter note.'
    : /\[(the )?(company|company name|employer)\]/i.test(state.letter) ? 'Ready. Each job will show this letter with its own company and title filled in.'
    : 'Saved, but it has no [Company] in it, so every job would get the same wording. Put [Company] and [Job title] where those belong.';
}
function setLetter(text) { state.letter = text.trim() ? text : ''; save(); letterHint(); if (current) open(current, false); document.body.classList.remove('reading'); }
let lettering;
$('#letter').oninput = e => { clearTimeout(lettering); lettering = setTimeout(() => setLetter(e.target.value), 300); };
$('#letterFile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  $('#letterError').textContent = '';
  try {
    const text = (await readLetter(file)).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (text.length < 40) throw new Error('Very little text was found. Paste the letter below instead.');
    setLetter(text); renderMe(); toast('Cover letter added.');
  } catch (err) { $('#letterError').textContent = err.message || "The file couldn't be read. Paste the text below instead."; }
};
let typing;
$('#resumeText').oninput = e => { clearTimeout(typing); typing = setTimeout(() => {
  useText(e.target.value);
  $('#skills').replaceChildren(...mySkills.map(s => el('span', { className: 'have', textContent: s })));
}, 400); };
$('#backup').onclick = () => {
  saveBlob(new Blob([JSON.stringify(state)], { type: 'application/json' }), `shortlist-backup-${new Date().toISOString().slice(0, 10)}.json`);
};
$('#restore').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  try {
    const d = JSON.parse(await file.text());
    if (d?.picture && !/^data:image\//.test(d.picture)) d.picture = '';
    if (!d || typeof d.tracked !== 'object' || typeof d.profile !== 'object') throw 0;
    for (const t of Object.values(d.tracked)) if (!/^https?:\/\//i.test(t.url || '')) t.url = '';
    const before = state;
    state = { ...structuredClone(EMPTY), ...d };
    if (save()) refresh(); else state = before;
    toast('Backup restored.', ['Undo', () => { state = before; save(); refresh(); }], ['OK', () => {}]);
  } catch { toast("That file isn't a Shortlist backup."); }
};
$('#erase').onclick = () => {
  if (!confirm('Erase the resume, details and application history from this browser? This cannot be undone without a backup.')) return;
  state = structuredClone(EMPTY); localStorage.removeItem(KEY); refresh(); toast('Everything was erased.');
};

// ---------- other sites ----------
function renderElsewhere() {
  const p = state.profile, e = encodeURIComponent, role = $('#role').value, q = e(role), slug = role.replace(/ /g, '-');
  const place = p.zip || (p.city ? `${p.city}, ${p.state || 'FL'}` : 'Tampa, FL'), near = e(place);
  const employer = n => [n, `https://www.google.com/search?q=${e(`${n} careers ${role} Tampa`)}`];
  const groups = {
    'Big job boards': [
      ['LinkedIn, remote', `https://www.linkedin.com/jobs/search/?keywords=${q}&location=United%20States&f_WT=2&f_TPR=r604800`],
      ['LinkedIn, hybrid near home', `https://www.linkedin.com/jobs/search/?keywords=${q}&location=${near}&distance=25&f_WT=3&f_TPR=r604800`],
      ['Indeed, remote', `https://www.indeed.com/jobs?q=${q}&l=Remote&fromage=7`],
      ['Indeed, near home', `https://www.indeed.com/jobs?q=${q}&l=${near}&radius=35&fromage=7`],
      ['Google Jobs', `https://www.google.com/search?q=${e(`${role} jobs remote or hybrid near ${place}`)}&udm=8`],
      ['ZipRecruiter', `https://www.ziprecruiter.com/jobs-search?search=${q}&location=${near}&days=5`],
      ['Glassdoor', 'https://www.glassdoor.com/Job/index.htm'],
      ['Monster', `https://www.monster.com/jobs/search?q=${q}&where=${near}`],
      ['SimplyHired', `https://www.simplyhired.com/search?q=${q}&l=${near}`],
    ],
    'Specialist and remote boards': [
      ['Dice, tech', `https://www.dice.com/jobs?q=${q}&location=${near}&filters.postedDate=SEVEN`],
      ['Built In, tech companies', `https://builtin.com/jobs/remote?search=${q}`],
      ['Wellfound, startups', 'https://wellfound.com/jobs'],
      ['The Muse', `https://www.themuse.com/search/keyword/${slug}`],
      ['FlexJobs (paid membership)', `https://www.flexjobs.com/search?search=${q}`],
      ['Idealist, nonprofits', `https://www.idealist.org/en/jobs?q=${q}`],
    ],
    'Tampa Bay and government': [
      ['Employ Florida', 'https://www.employflorida.com'],
      ['USAJOBS, including MacDill', `https://www.usajobs.gov/search/results/?l=${e('Tampa, Florida')}&k=${q}`],
      ['City and county jobs', `https://www.governmentjobs.com/jobs?keyword=${q}&location=${near}`],
      ...['Raymond James', 'Jabil', 'Citi', 'Moffitt Cancer Center', 'Tampa General Hospital', 'BayCare', 'TECO Energy', 'Mosaic', 'University of South Florida'].map(employer),
    ],
    'Gig and freelance work': [
      ['Upwork, newest first', `https://www.upwork.com/nx/search/jobs/?q=${q}&sort=recency`],
      ['LinkedIn, contract', `https://www.linkedin.com/jobs/search/?keywords=${q}&location=United%20States&f_JT=C&f_WT=2&f_TPR=r604800`],
      ['Indeed, contract', `https://www.indeed.com/jobs?q=${e(role + ' contract')}&l=Remote&fromage=7`],
      ['Freelancer', 'https://www.freelancer.com/jobs/project-management/'],
      ['Fiverr, offer a service', 'https://www.fiverr.com/start_selling'],
      ['Contra', 'https://contra.com'],
      ['Toptal, screened freelancers', 'https://www.toptal.com/freelance-jobs'],
      ['Braintrust', 'https://app.usebraintrust.com/jobs'],
      ['Catalant, consulting projects', 'https://catalant.com'],
      ['PeoplePerHour', 'https://www.peopleperhour.com/freelance-jobs'],
      ['Guru', 'https://www.guru.com/d/jobs/'],
      ['Belay, remote assistant roles', 'https://belaysolutions.com'],
    ],
    'Staffing firms with contract roles': [
      ['Kforce, based in Tampa', 'https://www.kforce.com'], ['Robert Half', 'https://www.roberthalf.com/us/en/jobs'],
      ['Insight Global', 'https://insightglobal.com'], ['TEKsystems', 'https://www.teksystems.com'], ['Randstad', 'https://www.randstadusa.com/jobs'],
    ],
  };
  $('#siteGroups').replaceChildren(...Object.entries(groups).map(([name, links]) => el('div', { className: 'panel' }, el('h3', { textContent: name, style: 'margin:0' }),
    el('ul', { className: 'links' }, ...links.map(([t, href]) => el('li', {}, el('a', { href, target: '_blank', rel: 'noopener', textContent: t })))))));
}
$('#role').onchange = renderElsewhere;
$('#addFromSites').onclick = () => { show('tracker'); $('#addJob').hidden = false; $('#addJob input').focus(); };

// ---------- navigation and start ----------
const wide = () => innerWidth > 800;
function openFirst() { // fill the reading pane on wide screens
  const j = !current && wide() && filtered()[0];
  if (j) { open(j, false); document.body.classList.remove('reading'); renderList(); }
}
function show(view) {
  document.body.classList.remove('reading');
  document.body.dataset.view = view;
  if (location.hash.slice(1) !== view) history.pushState(null, '', '#' + view);
  renderCheer();
  const list = view === 'jobs' || view === 'gigs';
  for (const v of ['jobs', 'sites', 'tracker', 'me']) $('#' + v).hidden = v === 'jobs' ? !list : v !== view;
  if (list && area !== view) {
    area = view; shown = 40; current = null;
    put($('#detail'), el('p', { className: 'empty', textContent: 'Choose a job to see the details.' }));
    renderList(); openFirst();
  }
  for (const b of document.querySelectorAll('nav button')) b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  if (view === 'tracker') renderBoard();
  if (view === 'me') renderMe();
  scrollTo(0, 0);
}
function refresh() { renderCheer(); score(); counts(); renderList(); renderElsewhere(); renderMe(); renderBoard(); if (current) open(current, false); }
document.addEventListener('click', e => { const b = e.target.closest('button[data-view]'); if (b) show(b.dataset.view); });
const VIEWS = ['jobs', 'gigs', 'sites', 'tracker', 'me'];
const fromAddress = () => VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'jobs';
addEventListener('resize', () => { if (!$('#jobs').hidden) openFirst(); });
addEventListener('popstate', () => show(fromAddress()));
$('#clear').onclick = () => {
  for (const id of ['q', 'mode', 'kind']) $('#' + id).value = '';
  $('#pay').value = $('#age').value = '0';
  shown = 40; renderList(); save();
};
// Keyboard: / to search, J and K (or the arrows) to move through jobs.
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || $('#jobs').hidden || document.querySelector('dialog[open]')) return;
  if (e.target.closest('input, textarea, select')) { if (e.key === 'Escape') e.target.blur(); return; }
  if (e.key === '/') { e.preventDefault(); $('#q').focus(); return; }
  const inList = e.target.closest('#list'), step = { j: 1, k: -1, ...(inList && { ArrowDown: 1, ArrowUp: -1 }) }[e.key];
  if (!step || !wide()) return;
  e.preventDefault();
  const list = filtered(), at = list.findIndex(j => j.id === current?.id), next = list[Math.max(0, Math.min(list.length - 1, at + step))];
  if (!next) return;
  if (list.indexOf(next) >= shown) shown += 40;
  open(next, false); renderList(); $('#detail').scrollTop = 0;
  const b = $('#list [aria-current]'); b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest' });
});
for (const id of ['mode', 'kind', 'pay', 'age', 'sort']) {
  if (state.filters[id]) $('#' + id).value = state.filters[id];
  $('#' + id).onchange = () => { shown = 40; renderList(); save(); };
}
let searching;
$('#q').oninput = () => { clearTimeout(searching); searching = setTimeout(() => { shown = 40; renderList(); }, 120); };
$('#more').onclick = () => { shown += 40; renderList(); };

try {
  const r = await fetch('data/jobs.json', { cache: 'no-cache' });
  if (!r.ok) throw 0;
  const d = await r.json();
  jobs = d.jobs.filter(j => /^https:\/\//.test(j.url));
  for (const j of jobs) {
    j.wants = findSkills(j.title + '\n' + j.desc);
    j.asks = asks(j.desc);
    j.hay = `${j.title} ${j.company} ${j.location} ${j.desc}`.toLowerCase();
  }
  $('#updated').textContent = `Updated ${new Date(d.updated).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
  if (days(d.updated) >= 3) { $('#stale').hidden = false; $('#stale').textContent = `These listings are ${days(d.updated)} days old, so the daily update may have stopped. Some jobs may be closed.`; }
} catch { $('#updated').textContent = "Listings couldn't be loaded. Refresh to try again."; }
refresh();
const start = fromAddress();
if (start !== 'jobs') show(start);
openFirst();

// ---------- guide ----------
const guide = $('#guide');
const openGuide = () => { guide.showModal(); guide.scrollTop = 0; };
$('#help').onclick = openGuide;
$('#guideClose').onclick = () => guide.close();
$('#guideStart').onclick = () => { guide.close(); show('me'); $('#resumeFile').focus(); };
guide.onclick = e => { if (e.target === guide) guide.close(); }; // a click on the backdrop
guide.onclose = () => { state.guided = true; save(); };
if (!state.guided) openGuide(); // first visit
