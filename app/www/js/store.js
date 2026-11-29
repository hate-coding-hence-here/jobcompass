/* Everything the person enters stays on their phone: settings and tracking in local storage, jobs in IndexedDB. */
(function (global) {
  'use strict';
  const JC = global.JC = global.JC || {};
  const PROFILE = 'jc.profile.v1', USER = 'jc.user.v1';

  JC.defaultProfile = () => ({
    done: false, name: '', titles: [], wantJobs: true, wantInternships: false, years: '', yearsSet: false, autoFollowed: null, countries: [], remote: true,
    skills: [], cvName: '', languages: [], deskOnly: false, needSponsorship: false, exclude: [], maxAgeDays: 45,
    theme: 'system', accent: '#D8401B', backendUrl: '', followed: [], custom: [], hiddenCompanies: [], adzunaId: '', adzunaKey: '',
    logos: true, about: { headline: '', university: '', degree: '', achievements: [] }, notify: false, emailDigest: false, mailTracking: false, checkHours: 12
  });
  const defaultUser = () => ({ saved: {}, hidden: {}, apps: [], seen: {}, mailSeen: [], track: {} });

  function read(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v ? Object.assign(fallback(), v) : fallback(); }
    catch (e) { return fallback(); }
  }
  function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; } }

  JC.loadProfile = () => {
    const p = read(PROFILE, JC.defaultProfile);
    if (p.accent === '#2563eb' && !p.accentChosen) p.accent = '#D8401B';   // the earlier version's default colour
    if (p.years === 2 && !p.yearsSet) p.years = '';   // earlier versions filled in 2 years by themselves
    return p;
  };
  JC.saveProfile = p => write(PROFILE, p);
  JC.loadUser = () => {
    const u = read(USER, defaultUser);
    for (const a of u.apps) if (a.status === 'Assessment') a.status = 'Assessment given';   // renamed status
    return u;
  };
  JC.saveUser = u => write(USER, u);

  function db() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open('jobcompass', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('cache');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async function put(key, value) {
    try { const d = await db(); await new Promise((res, rej) => { const t = d.transaction('cache', 'readwrite'); t.objectStore('cache').put(value, key); t.oncomplete = res; t.onerror = rej; }); return true; } catch (e) { return false; }
  }
  async function take(key) {
    try { const d = await db(); return await new Promise(res => { const r = d.transaction('cache').objectStore('cache').get(key); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); } catch (e) { return null; }
  }
  JC.saveCache = value => put('jobs', value);   // if it fails the jobs are simply fetched again next time
  JC.loadCache = () => take('jobs');
  JC.saveConnections = list => put('connections', list);
  JC.loadConnections = async () => (await take('connections')) || [];

  // never in a backup: keys, the mailbox, the connections file
  JC.backup = (profile, user) => JSON.stringify({ app: 'JobCompass', format: 1, exported: new Date().toISOString(), profile: Object.assign({}, profile, { adzunaId: '', adzunaKey: '', mailTracking: false, emailDigest: false }), user: { saved: user.saved, hidden: user.hidden, apps: user.apps, track: user.track } }, null, 1);
  JC.restore = text => {
    const b = JSON.parse(text);
    if (!b || b.app !== 'JobCompass' || !b.profile) throw new Error('That is not a JobCompass backup file.');
    const p = Object.assign(JC.defaultProfile(), b.profile);
    const u = Object.assign(defaultUser(), b.user || {});
    // a backup is a file someone else may have made: keep only the shapes the app expects
    for (const k of ['titles', 'countries', 'skills', 'languages', 'exclude', 'followed', 'custom', 'hiddenCompanies']) if (!Array.isArray(p[k])) p[k] = [];
    if (!/^#[0-9a-f]{6}$/i.test(p.accent)) p.accent = '#D8401B';
    const a = p.about && typeof p.about === 'object' ? p.about : {};
    p.about = { headline: String(a.headline || ''), university: String(a.university || ''), degree: String(a.degree || ''), achievements: Array.isArray(a.achievements) ? a.achievements.map(String) : [] };
    // a restored file can never switch on the mailbox features
    p.mailTracking = false; p.emailDigest = false;
    if (!Array.isArray(u.apps)) u.apps = [];
    return { profile: p, user: u };
  };

})(typeof window !== 'undefined' ? window : globalThis);
