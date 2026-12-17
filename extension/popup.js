const $ = id => document.getElementById(id);
const tab = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
const say = t => { $('msg').textContent = t; };

async function showWho() {
  const { me } = await chrome.storage.local.get('me');
  if (!me) return;
  const name = [me.profile.firstName, me.profile.lastName].filter(Boolean).join(' ') || 'your details';
  $('who').textContent = `Ready with ${name}${me.resumeFile ? ' and ' + me.resumeFile.name : ', but no resume file'}.`;
  $('fill').disabled = false;
}

$('load').onclick = async () => {
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: (await tab()).id }, func: () =>
      document.querySelector('meta[name="job-shortlist"]') ? localStorage.getItem('shortlist.v1') : null });
    if (!result) return say('Open your Shortlist site in this tab first, with a resume or details saved.');
    const { profile, resumeFile } = JSON.parse(result);
    await chrome.storage.local.set({ me: { profile, resumeFile } });
    await showWho();
    say('Loaded. Load again whenever the resume or details change.');
  } catch { say('Open your Shortlist site in this tab first.'); }
};

$('fill').onclick = async () => {
  try {
    const { me } = await chrome.storage.local.get('me');
    const target = { tabId: (await tab()).id, allFrames: true };
    await chrome.scripting.executeScript({ target, files: ['fill.js'] });
    const runs = await chrome.scripting.executeScript({ target, func: m => window.__shortlistFill(m), args: [me] });
    const sum = k => runs.reduce((n, r) => n + (r.result?.[k] || 0), 0);
    say(sum('filled') ? `Filled ${sum('filled')} fields. ${sum('left') ? `${sum('left')} required ones outlined in yellow still need an answer. ` : ''}Check everything, then submit it yourself.`
      : 'No matching fields found. Open the application form itself, then try again.');
  } catch { say("This page can't be filled. Open the application form in its own tab and try again."); }
};
showWho();
