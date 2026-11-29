/* Runs without a screen, started by Android a few times a day: fetch jobs, check application emails, notify. */
(function () {
  'use strict';
  const JC = window.JC, Native = window.Native;
  const finish = () => { if (Native && Native.backgroundDone) Native.backgroundDone(); };

  async function run() {
    const get = f => fetch('data/' + f).then(r => r.json());
    const P = JC.loadProfile();
    if (!P.done || !(P.notify || P.emailDigest || P.mailTracking)) return;
    const [countries, skills, sources, sectors] = await Promise.all([get('countries.json'), get('skills.json'), get('sources.json'), get('sectors.json').catch(() => ({}))]);
    JC.init(countries, skills);
    JC.setSectors(sectors, sources.sources);
    const U = JC.loadUser();

    let fresh = [], matches = [];
    if (P.notify || P.emailDigest) {
      const result = await JC.collect(P, sources.sources, () => {});
      if (result.jobs.length) {
        fresh = JC.markSeen(U, result.jobs);
        const isNew = new Set(fresh);
        matches = JC.rank(result.jobs.filter(j => isNew.has(j.u) && !U.hidden[j.u]), P).filter(x => x.isMatch && x.m.total >= 55);
        const cache = await JC.loadCache();
        const keepNew = cache && cache.fresh ? cache.fresh : [];
        await JC.saveCache({ jobs: result.jobs, meta: { time: Date.now(), note: result.note }, fresh: [...new Set(keepNew.concat(fresh))].slice(-500) });
      }
    }

    let changes = [];
    if (P.mailTracking && JC.mailAvailable()) {
      try { changes = (await JC.syncMail(U, sources.sources.map(s => s.name).concat(P.custom.map(s => s.name)), 30)).changes; } catch (e) { /* tried again next time */ }
    }
    JC.saveUser(U);

    if (P.notify && Native && Native.notify) {
      if (matches.length) Native.notify(1, matches.length + (matches.length === 1 ? ' new job for you' : ' new jobs for you'), matches.slice(0, 3).map(x => x.job.t + ' - ' + x.job.c).join('\n'));
      if (changes.length) Native.notify(2, 'Application update', changes.slice(0, 4).join('\n'));
    }
    if (P.emailDigest && (matches.length || changes.length) && JC.mailAvailable()) {
      const lines = [];
      if (matches.length) lines.push('New jobs that match you:', '', ...matches.slice(0, 20).map(x => x.m.total + '  ' + x.job.t + ' - ' + x.job.c + (x.job.l ? ' (' + x.job.l + ')' : '') + '\n    ' + x.job.u), '');
      if (changes.length) lines.push('Application updates:', ...changes);
      try { await JC.nativeCall('mailSend', 'JobCompass: ' + (matches.length ? matches.length + ' new job' + (matches.length === 1 ? '' : 's') : 'application update'), lines.join('\n')); } catch (e) { /* the notification already told them */ }
    }
  }
  run().catch(() => {}).then(finish);
})();
