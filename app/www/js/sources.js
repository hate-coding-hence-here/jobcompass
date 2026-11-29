/* Getting jobs: from the backend's files, from company careers feeds directly, and optionally from Adzuna. */
(function (global) {
  'use strict';
  const JC = global.JC = global.JC || {};

  /* ---------- web: the Android app fetches natively (no browser cross-site limits); a browser uses fetch ---------- */
  let seq = 0;
  const waiting = new Map();
  global.__onNative = function (id, status, error) {
    const w = waiting.get(id); if (!w) return;
    waiting.delete(id);
    if (status >= 200 && status < 300) fetch('__r/' + id).then(r => r.text()).then(w.resolve, w.reject);   // the body is handed over as a page resource
    else w.reject(new Error(status > 0 ? 'HTTP ' + status : error || 'network error'));
  };
  JC.request = function (url, opts) {
    opts = opts || {};
    if (global.Native && global.Native.http) {
      return new Promise((resolve, reject) => {
        const id = 'r' + (++seq);
        waiting.set(id, { resolve, reject });
        global.Native.http(id, opts.method || 'GET', url, JSON.stringify(opts.headers || {}), opts.body || '');
        setTimeout(() => { if (waiting.delete(id)) reject(new Error('timed out')); }, 60000);
      });
    }
    return fetch(url, { method: opts.method || 'GET', headers: opts.headers, body: opts.body })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); });
  };
  const json = (url, opts) => JC.request(url, opts).then(t => JSON.parse(t));

  const day = v => {
    if (v == null || v === '') return '';
    const d = new Date(v);
    return isNaN(d) ? '' : d.toISOString().slice(0, 10);
  };
  const posted = text => {
    if (/today/i.test(text || '')) return day(Date.now());
    if (/yesterday/i.test(text || '')) return day(Date.now() - 86400000);
    const m = String(text || '').match(/(\d+)(\+)?\s+days?/i);
    return m ? day(Date.now() - (+m[1] + (m[2] ? 1 : 0)) * 86400000) : '';
  };

  /* ---------- one reader per careers system (mirrors backend\collect.ps1) ---------- */
  const READERS = {
    async greenhouse(s) {
      const j = await json('https://boards-api.greenhouse.io/v1/boards/' + encodeURIComponent(s.slug) + '/jobs?content=true');
      const place = x => {
        const l = (x.location && x.location.name) || '';
        return /^(hybrid|in[- ]office|on[- ]?site|n\/a|)$/i.test(l) && x.offices ? x.offices.map(o => o.location || o.name).filter(Boolean).slice(0, 6).join('; ') : l;
      };
      return j.jobs.map(x => JC.makeJob({ company: s.name, title: x.title, location: place(x), url: x.absolute_url, date: day(x.first_published || x.updated_at), description: JC.plainText(x.content) }));
    },
    async lever(s) {
      const j = await json('https://api.lever.co/v0/postings/' + encodeURIComponent(s.slug) + '?mode=json');
      return j.map(x => JC.makeJob({ company: s.name, title: x.text, location: (x.categories && (x.categories.allLocations || []).join('; ')) || (x.categories && x.categories.location), url: x.hostedUrl, date: day(x.createdAt), remote: x.workplaceType === 'remote', description: JC.plainText([x.descriptionPlain, x.additionalPlain, (x.lists || []).map(l => l.content).join(' ')].join(' ')) }));
    },
    async ashby(s) {
      const j = await json('https://api.ashbyhq.com/posting-api/job-board/' + encodeURIComponent(s.slug) + '?includeCompensation=true');
      return j.jobs.filter(x => x.isListed !== false).map(x => JC.makeJob({ company: s.name, title: x.title, location: [x.location].concat((x.secondaryLocations || []).map(l => l.location)).filter(Boolean).join('; '), url: x.jobUrl, date: day(x.publishedAt), remote: !!x.isRemote, salary: x.compensation && x.compensation.compensationTierSummary, description: JC.plainText(x.descriptionPlain) }));
    },
    async workable(s) {
      const j = await json('https://apply.workable.com/api/v1/widget/accounts/' + encodeURIComponent(s.slug) + '?details=true');
      return j.jobs.map(x => JC.makeJob({ company: s.name, title: x.title, location: [x.city, x.country].filter(Boolean).join(', '), url: x.url, date: day(x.published_on), remote: !!x.telecommuting, description: JC.plainText(x.description) }));
    },
    async smartrecruiters(s) {
      const out = [];
      for (let offset = 0; offset < 300; offset += 100) {
        const j = await json('https://api.smartrecruiters.com/v1/companies/' + encodeURIComponent(s.slug) + '/postings?limit=100&offset=' + offset);
        for (const x of j.content) {
          const l = x.location || {}; let iso = String(l.country || '').toUpperCase(); if (iso === 'UK') iso = 'GB';
          out.push(JC.makeJob({ company: s.name, title: x.name, location: [l.city, l.region, iso].filter(Boolean).join(', '), countries: [iso], url: 'https://jobs.smartrecruiters.com/' + s.slug + '/' + x.id, date: day(x.releasedDate), remote: !!l.remote }));
        }
        if (j.content.length < 100) break;
      }
      return out;
    },
    async workday(s) {
      const base = 'https://' + s.slug + '.' + s.host + '.myworkdayjobs.com', out = [];
      let total = 0;
      for (let offset = 0; offset < 200; offset += 20) {
        const j = await json(base + '/wday/cxs/' + s.slug + '/' + s.site + '/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }, body: JSON.stringify({ limit: 20, offset, searchText: '', appliedFacets: {} }) });
        if (!offset) total = j.total;
        for (const x of j.jobPostings) {
          if (!x.externalPath) continue;
          let loc = x.locationsText || '';
          const m = /^\d+\s+Locations?$/.test(loc) && x.externalPath.match(/^\/job\/([^/]+)\//);
          if (m) loc = m[1].replace(/-+/g, ' ').trim() + ' (+ more)';
          out.push(JC.makeJob({ company: s.name, title: x.title, location: loc, url: base + '/en-US/' + s.site + x.externalPath, date: posted(x.postedOn) }));
        }
        if (j.jobPostings.length < 20 || offset + 20 >= total) break;
      }
      return out;
    }
  };
  /* national services, read straight from the phone: only the newest pages, or a search for the wanted titles */
  READERS.teachingvacancies = async () => {
    const out = [];
    let url = 'https://teaching-vacancies.service.gov.uk/api/v1/jobs.json';
    for (let page = 0; url && page < 6; page++) {
      const j = await json(url, { headers: { Accept: 'application/json', Referer: 'https://github.com/' } });
      for (const x of j.data) {
        const a = ([].concat(x.jobLocation)[0] || {}).address || {};
        const job = JC.makeJob({ company: x.hiringOrganization && x.hiringOrganization.name, title: x.title, location: [a.addressLocality, a.addressRegion, 'England'].filter(Boolean).join(', '), countries: ['GB'], url: x.url, date: day(x.datePosted), description: JC.plainText(x.description) });
        const site = /^https?:\/\/(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})/i.exec((x.hiringOrganization && x.hiringOrganization.sameAs) || '');
        if (job && site) job.dm = site[1].toLowerCase();
        out.push(job);
      }
      url = j.links && j.links.next;
    }
    return out;
  };
  READERS.jobtech = async (s, titles) => {
    const out = [];
    for (const q of (titles && titles.length ? titles.slice(0, 4) : [''])) {
      const j = await json('https://jobsearch.api.jobtechdev.se/search?limit=100&sort=pubdate-desc&q=' + encodeURIComponent(q), { headers: { Accept: 'application/json' } });
      for (const x of j.hits) {
        const w = x.workplace_address || {};
        const job = JC.makeJob({ company: (x.employer && x.employer.name) || 'Not named', title: x.headline, location: [w.municipality, w.region, 'Sweden'].filter(Boolean).join(', '), countries: ['SE'], url: x.webpage_url, date: day(x.publication_date), description: (x.description && x.description.text) || '' });
        if (job && /^https:\/\/arbetsformedlingen\.se\//.test(x.logo_url || '')) job.img = x.logo_url;
        out.push(job);
      }
    }
    return out;
  };
  JC.systems = Object.keys(READERS);
  JC.readSource = async (s, titles) => {
    if (!READERS[s.ats]) throw new Error('unsupported careers system');
    return (await READERS[s.ats](s, titles)).filter(Boolean);
  };
  JC.sourceKey = s => (s.ats + ':' + s.slug + (s.site ? ':' + s.site : '')).toLowerCase();

  /* Turns a careers page address into a source the app can read, e.g. https://boards.greenhouse.io/monzo */
  JC.detectSource = function (input) {
    let u;
    try { u = new URL(/^https?:\/\//i.test(input) ? input : 'https://' + input); } catch (e) { return null; }
    const host = u.hostname.toLowerCase(), parts = u.pathname.split('/').filter(Boolean);
    const name = slug => decodeURIComponent(slug).replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const make = (ats, slug, extra) => slug ? Object.assign({ name: name(slug), ats, slug }, extra || {}) : null;
    if (/(^|\.)greenhouse\.io$/.test(host)) return make('greenhouse', u.searchParams.get('for') || parts[parts[0] === 'embed' ? 1 : 0]);
    if (host === 'jobs.lever.co' || host === 'jobs.eu.lever.co') return make('lever', parts[0]);
    if (host === 'jobs.ashbyhq.com') return make('ashby', parts[0]);
    if (host === 'apply.workable.com') return make('workable', parts[0]);
    if (/\.workable\.com$/.test(host)) return make('workable', host.split('.')[0]);
    if (host === 'jobs.smartrecruiters.com' || host === 'careers.smartrecruiters.com') return make('smartrecruiters', parts[0]);
    const wd = host.match(/^([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com$/);
    if (wd) {
      const site = parts.find(p => !/^[a-z]{2}-[A-Z]{2}$/.test(p));
      return site ? make('workday', wd[1], { host: wd[2], site }) : null;
    }
    return null;
  };

  /* SmartRecruiters and Workday list jobs without their text; fetch it when the person opens one */
  JC.loadDetail = async function (job) {
    let text = '', m;
    if ((m = job.u.match(/^https:\/\/jobs\.smartrecruiters\.com\/([^/]+)\/(\d+)/))) {
      const j = await json('https://api.smartrecruiters.com/v1/companies/' + m[1] + '/postings/' + m[2]);
      text = JC.plainText(Object.values((j.jobAd && j.jobAd.sections) || {}).map(s => s.text || '').join(' '));
    } else if ((m = job.u.match(/^https:\/\/([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/en-US\/([^/]+)(\/job\/.+)$/i))) {
      const j = await json('https://' + m[1] + '.' + m[2] + '.myworkdayjobs.com/wday/cxs/' + m[1] + '/' + m[3] + m[4], { headers: { Accept: 'application/json' } });
      text = JC.plainText(j.jobPostingInfo && j.jobPostingInfo.jobDescription);
    }
    if (!text) return false;
    const full = JC.makeJob({ company: job.c, title: job.t, location: job.l, countries: job.cc, url: job.u, date: job.d, remote: !!job.r, salary: job.s, description: text });
    Object.assign(job, { sk: full.sk, y: full.y, f: full.f, lg: full.lg, v: full.v, sn: full.sn });
    return true;
  };

  /* ---------- backend files ---------- */
  JC.cleanBackendUrl = url => String(url || '').trim().replace(/\/+$/, '').replace(/\/manifest\.json$/i, '');
  JC.loadManifest = base => json(JC.cleanBackendUrl(base) + '/manifest.json?t=' + Math.floor(Date.now() / 3600000)).then(m => {
    if (!m || m.format !== 1 || !m.countries) throw new Error('that address does not serve JobCompass data');
    return m;
  });
  JC.loadShard = (base, code) => json(JC.cleanBackendUrl(base) + '/jobs/' + code + '.json?t=' + Math.floor(Date.now() / 3600000)).then(s => s.jobs || []);

  /* ---------- Adzuna (optional, with the person's own free key) ---------- */
  const ADZUNA = ['at', 'au', 'be', 'br', 'ca', 'ch', 'de', 'es', 'fr', 'gb', 'in', 'it', 'mx', 'nl', 'nz', 'pl', 'sg', 'us', 'za'];
  JC.adzunaSupports = code => ADZUNA.includes(code.toLowerCase());
  JC.loadAdzuna = async function (key, countries, titles) {
    const out = [];
    for (const code of countries.filter(JC.adzunaSupports).slice(0, 3)) {
      for (const title of titles.slice(0, 4)) {
        const j = await json('https://api.adzuna.com/v1/api/jobs/' + code.toLowerCase() + '/search/1?app_id=' + encodeURIComponent(key.id) + '&app_key=' + encodeURIComponent(key.key) + '&results_per_page=50&sort_by=date&what=' + encodeURIComponent(title));
        for (const x of j.results || []) out.push(JC.makeJob({ company: (x.company && x.company.display_name) || 'Not named', title: JC.plainText(x.title), location: x.location && x.location.display_name, countries: [code], url: x.redirect_url, date: day(x.created), description: JC.plainText(x.description), salary: x.salary_min ? Math.round(x.salary_min).toLocaleString() + (x.salary_max && x.salary_max !== x.salary_min ? ' - ' + Math.round(x.salary_max).toLocaleString() : '') : '' }));
      }
    }
    return out.filter(Boolean);
  };

})(typeof window !== 'undefined' ? window : globalThis);
