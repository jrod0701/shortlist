// Fills empty fields only. Never submits, and never answers demographic questions.
window.__shortlistFill = me => {
  const p = me.profile || {};
  const full = [p.firstName, p.lastName].filter(Boolean).join(' ');
  const clean = s => (s || '').replace(/[✱*]|\(required\)|\(optional\)/gi, '').replace(/\s+/g, ' ').trim();
  const PERSONAL = /gender|\bsex\b|pronoun|race|ethnic|hispanic|latin|veteran|disab|orientation|transgender|date of birth|social security|\bssn\b/i;
  const OTHERS = /reference|emergency|referr|recruiter|manager'?s|spouse/i;
  const TEXT = [
    [/^(legal )?first name|^given name|^first_name$/i, p.firstName],
    [/^(legal )?last name|^surname|^family name|^last_name$/i, p.lastName],
    [/^(your |legal |full )*name( \(.*\))?$|^first (and|&) last name|^full name/i, full],
    [/^(your )?e-?mail( address)?$/i, p.email],
    [/^(your |mobile |cell )?(phone|telephone)( number)?$|^mobile( number)?$/i, p.phone],
    [/linkedin/i, p.linkedin],
    [/^(personal |your )?(website|portfolio)( url| link| or portfolio)?$/i, p.website],
    [/^current (or most recent |or last )?(company|employer)\??$|^most recent (company|employer)\??$/i, p.currentCompany],
    [/^current (or most recent |or last )?(job )?title\??$|^most recent (job )?title\??$/i, p.currentTitle],
    [/^city$/i, p.city], [/^state$/i, p.state], [/^(zip|postal)( ?code)?$/i, p.zip],
    [/^(current )?location( \(city\))?$/i, [p.city, p.state].filter(Boolean).join(', ')],
    [/(desired|expected) (salary|pay|compensation)|(salary|compensation) (expectation|requirement)/i, p.salary],
    [/(earliest|available|desired) start( date)?|when (can|could) you start/i, p.start],
  ];
  const yesNo = q => {
    const work = /(authori[sz]ed|eligible|legal(ly)?|right) .{0,40}\bwork\b/i.test(q), visa = /sponsor/i.test(q);
    if (work && visa) return ''; // combined wording is easy to get wrong, so leave it to the person
    return work ? p.authorized : visa ? p.sponsorship : '';
  };
  const question = e => clean(e.closest('.ashby-application-form-field-entry, .application-question, fieldset, [role=radiogroup], [role=group]')
    ?.querySelector('.ashby-application-form-question-title, .application-label, legend, label')?.innerText);
  const label = e => clean(e.labels?.[0]?.innerText || e.getAttribute('aria-label')
    || (e.getAttribute('aria-labelledby') || '').split(' ').map(i => document.getElementById(i)?.innerText || '').join(' '))
    .replace(/^attach$/i, '') || question(e) || clean(e.placeholder || e.name || e.id);
  const visible = e => e.getClientRects().length > 0;
  const put = (e, v) => { // go through the native setter so React notices
    const proto = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement : e.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(e, v);
    for (const t of ['input', 'change', 'blur']) e.dispatchEvent(new Event(t, { bubbles: true }));
  };
  let filled = 0, left = 0;
  const done = e => { filled++; e.style.outline = '2px solid #0a6650'; };

  for (const e of document.querySelectorAll('input, select')) {
    if (e.disabled || e.readOnly) continue;
    const q = label(e);
    if (e.type === 'file') {
      if (me.resumeFile && !e.files.length && /resume|\bcv\b/i.test([e.id, e.name, q].join(' ')) && !/cover/i.test(e.id + e.name)) {
        const [, b64] = me.resumeFile.data.split(',');
        const dt = new DataTransfer();
        dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], me.resumeFile.name, { type: me.resumeFile.type }));
        e.files = dt.files;
        for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true }));
        done(e.parentElement || e);
      }
      continue;
    }
    if (!visible(e) || PERSONAL.test(q) || PERSONAL.test(question(e))) continue;
    if (e.tagName === 'SELECT') {
      const want = yesNo(q), opt = want && [...e.options].find(o => new RegExp(`^${want}\\b`, 'i').test(o.text.trim()));
      if (opt && !e.value) { put(e, opt.value); done(e); }
    } else if (e.type === 'radio') {
      const want = yesNo(question(e));
      if (want && q.toLowerCase() === want.toLowerCase() && e.name && ![...document.getElementsByName(e.name)].some(r => r.checked)) { e.click(); done(e.parentElement || e); }
    } else if (/^(text|email|tel|url|number|)$/.test(e.type) && e.getAttribute('role') !== 'combobox' && !e.value && !OTHERS.test(q)) {
      const v = TEXT.find(([re]) => re.test(q))?.[1];
      if (v && !(e.type === 'number' && isNaN(v))) { put(e, v); done(e); }
    }
  }
  for (const box of document.querySelectorAll('.ashby-application-form-input-yesno')) {
    const want = yesNo(question(box)), b = want && box.querySelector(`[data-option="${want.toLowerCase()}"]`);
    if (b && !box.querySelector('[aria-pressed=true]')) { b.click(); done(box); }
  }
  for (const e of document.querySelectorAll('input[required], input[aria-required=true], select[required], textarea[required], textarea[aria-required=true]')) {
    if (!visible(e) || e.value && !/radio|checkbox/.test(e.type) || e.type === 'file') continue;
    if (/radio|checkbox/.test(e.type) && (e.checked || [...document.getElementsByName(e.name)].some(r => r.checked))) continue;
    // Dropdowns built from a text box keep their chosen answer beside the input.
    if (e.getAttribute('role') === 'combobox' && e.closest('[class*=control]')?.querySelector('[class*=single-value]')) continue;
    if (e.type === 'radio' && e !== document.getElementsByName(e.name)[0]) continue;
    e.style.outline = '3px solid #ffce3d'; left++;
  }
  return { filled, left };
};
