/* Getting the jobs and noting which are new. Used by the app screen and by the background check. */
(function (global) {
  'use strict';
  const JC = global.JC = global.JC || {};

  async function directFetch(list, onProgress, titles) {
    const jobs = [], failed = [];
    let next = 0, done = 0;
    const worker = async () => {
      while (next < list.length) {
        const s = list[next++];
        try {
          const got = await JC.readSource(s, titles);
          // listed employers carry their sponsor-register answer for UK jobs (the job server checks every employer itself)
          if (s.uksponsor != null) for (const j of got) if (j.cc.includes('GB')) j.sp = s.uksponsor;
          jobs.push(...got);
        } catch (e) { failed.push(s.name); }
        onProgress(++done, list.length, jobs);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    return { jobs, failed };
  }

  // national job services are used by themselves when their country is one of the person's places
  JC.followedSources = (P, sources) => { const f = new Set(P.followed); return sources.filter(s => s.auto ? s.auto.some(c => P.countries.includes(c)) : f.has(JC.sourceKey(s))).concat(P.custom); };

  // keep only the places asked for, once each, so the phone stores little
  function wanted(P, jobs) {
    const where = new Set(P.countries), seen = new Set();
    return jobs.filter(j => j && j.u && !seen.has(j.u) && seen.add(j.u) && (!where.size || !j.cc.length || j.r || j.cc.some(c => where.has(c))));
  }

  // partial (optional) is given the jobs gathered so far, so a first fetch can show them while the rest arrive
  JC.collect = async function (P, sources, progress, partial) {
    let jobs = [];
    const notes = [];
    let usedBackend = false;
    const early = got => { if (partial) { const list = wanted(P, got); if (list.length) partial(list); } };
    if (P.backendUrl) {
      try {
        const m = await JC.loadManifest(P.backendUrl);
        const codes = P.countries.concat(P.remote ? ['REMOTE'] : []).filter(c => m.countries[c]);
        let n = 0;
        for (const code of codes) { progress('Downloading ' + JC.countryName(code) + ' (' + (++n) + '/' + codes.length + ')'); jobs.push(...await JC.loadShard(P.backendUrl, code)); early(jobs); }
        usedBackend = true;
      } catch (e) { notes.push('Your job server could not be reached (' + e.message + '), so company pages were read directly.'); }
    }
    const direct = usedBackend ? P.custom : JC.followedSources(P, sources);
    if (direct.length) {
      const base = jobs.slice();
      const r = await directFetch(direct, (d, t, got) => { progress('Reading company pages ' + d + '/' + t); if (d < t) early(base.concat(got)); }, P.titles);
      jobs.push(...r.jobs);
      if (r.failed.length) notes.push('Could not read: ' + r.failed.slice(0, 5).join(', ') + (r.failed.length > 5 ? ' and ' + (r.failed.length - 5) + ' more' : '') + '.');
    } else if (!usedBackend) notes.push('You are not following any companies yet. Pick some in Companies.');
    if (P.adzunaId && P.adzunaKey && P.titles.length && P.countries.length) {
      progress('Searching Adzuna...');
      try { jobs.push(...await JC.loadAdzuna({ id: P.adzunaId, key: P.adzunaKey }, P.countries, P.titles)); }
      catch (e) { notes.push('Adzuna did not answer (' + e.message + '). Check your keys.'); }
    }
    return { jobs: wanted(P, jobs), note: notes.join(' ') };
  };

  /* records when each job was first seen; returns the addresses that are new this time (none on the very first fetch) */
  // a short fingerprint is kept, not the whole link: tens of thousands of links would fill the phone's storage, and
  // then saved jobs and applications could no longer be saved
  JC.seenKey = url => {
    let a = 2166136261, b = 5381;
    for (let i = 0; i < url.length; i++) { const c = url.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b, 33) ^ c; }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  };
  JC.markSeen = function (user, jobs) {
    // earlier versions kept the links themselves
    const old = new Set(Object.keys(user.seen).map(k => /^https?:/i.test(k) ? JC.seenKey(k) : k));
    const first = !old.size, seen = {}, fresh = [];
    for (const j of jobs) {
      const key = JC.seenKey(j.u);
      if (!first && !old.has(key)) fresh.push(j.u);
      seen[key] = 1;
    }
    user.seen = seen;
    return fresh;
  };

  /* calls a phone ability that answers later (mail) */
  const pending = new Map();
  let seq = 0;
  global.__onCall = function (id, ok, error) {
    const w = pending.get(id); if (!w) return;
    pending.delete(id);
    if (ok) fetch('__r/' + id).then(r => r.text()).then(w.resolve, w.reject); else w.reject(new Error(error || 'failed'));
  };
  JC.nativeCall = function (name, a, b) {
    return new Promise((resolve, reject) => {
      if (!global.Native || !global.Native[name]) { reject(new Error('Only available in the Android app.')); return; }
      const id = 'c' + (++seq) + '-' + Date.now();
      pending.set(id, { resolve, reject });
      if (a === undefined) global.Native[name](id); else global.Native[name](id, a, b);
      setTimeout(() => { if (pending.delete(id)) reject(new Error('timed out')); }, 180000);
    });
  };

})(typeof window !== 'undefined' ? window : globalThis);
