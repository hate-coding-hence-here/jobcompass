/* JobCompass screens. All text from job feeds, emails, files and backups is escaped before it is shown. */
(function () {
  'use strict';
  const JC = window.JC;
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';

  const APP_STATUSES = ['Applied', 'Assessment given', 'Assessment completed', 'Interviewing', 'Offer', 'Rejected', 'Withdrawn'];
  const APP_CLASS = { Applied: '', 'Assessment given': 'accent', 'Assessment completed': 'accent', Interviewing: 'accent', Offer: 'good', Rejected: 'bad', Withdrawn: '' };
  const APP_ORDER = { Offer: 0, Interviewing: 1, 'Assessment completed': 2, 'Assessment given': 3, Applied: 4, Rejected: 5, Withdrawn: 6 };
  const VISA = { licensed: ['good', 'employer holds a sponsor licence'], mentioned: ['good', 'advert mentions sponsorship'], refused: ['bad', 'advert says no sponsorship'], notfound: ['warn', 'employer not found on the register'], unknown: ['', 'not stated'] };
  const TRACK = ['Not started', 'Message sent', 'Replied', 'Call scheduled', 'Referred / applied', 'Closed'];
  const TABS = [['roles', 'Roles'], ['internships', 'Internships'], ['network', 'Network'], ['applied', 'Applied'], ['cv', 'My CV']];
  const CHIPS = {
    roles: [['new', 'New'], ['cv', 'Good CV match'], ['sal', 'Salary listed'], ['fit', 'Good fit'], ['visa', 'Sponsors visa'], ['remote', 'Remote'], ['warm', 'People I know'], ['saved', 'Saved'], ['hid', 'Hidden']],
    internships: [['new', 'New'], ['cv', 'Good CV match'], ['sal', 'Salary listed'], ['visa', 'Sponsors visa'], ['remote', 'Remote'], ['saved', 'Saved'], ['hid', 'Hidden']],
    applied: [['act', 'Active'], ['ass', 'Assessments'], ['int', 'Interviewing'], ['closed', 'Rejected / withdrawn']]
  };
  const ACCENTS = ['#D8401B', '#2563eb', '#0f766e', '#7c3aed', '#db2777', '#d97706', '#16a34a', '#475569'];
  const POPULAR = ['Stripe', 'Spotify', 'Monzo', 'Wise', 'Cloudflare', 'Airbnb', 'Deliveroo', 'GitLab', 'HelloFresh', 'Unilever', 'Diageo', 'AstraZeneca', 'PwC', 'GSK', 'Pfizer', 'Medtronic', 'CVS Health', 'Cleveland Clinic', 'Home Depot', 'Nike', 'Primark', 'H&M', 'Accor', 'Sodexo', 'Boeing', 'Rolls-Royce', 'Shell', 'Maersk', 'Barclays', 'AECOM'];

  const popularKeys = () => SOURCES.filter(s => POPULAR.includes(s.name)).map(JC.sourceKey);
  let P = JC.loadProfile(), U = JC.loadUser();
  let SOURCES = [], JOBS = [], FRESH = new Set(), meta = { time: 0, note: '' };
  let PEOPLE = [], CONN = new Map(), ITEMS = [], BY = new Map();
  const S = { tab: 'roles', scope: 'relevant', q: '', chips: {}, field: '', exp: '', sal: '', sort: 'cv', limit: 40, selected: null, draft: 0, step: 0, busy: '', companyQ: '', countryQ: '', adding: false, open: '' };
  let needsRefresh = false;

  /* ---------- helpers ---------- */
  const save = () => { if (!JC.saveProfile(P)) toast('Could not save settings: phone storage is full.'); };
  const saveU = () => { if (!JC.saveUser(U)) toast('Could not save: phone storage is full.'); };
  const today = () => new Date().toISOString().slice(0, 10);
  const ago = d => { const n = JC.daysOld(d); return n == null ? '' : n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? n + 'd ago' : Math.round(n / 7) + 'w ago'; };
  const fmtDay = iso => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? String(iso) : d.toLocaleDateString([], { day: 'numeric', month: 'short' }); };
  const splitList = s => String(s || '').split(/[,\n;]+/).map(x => x.trim()).filter(Boolean);
  const hash = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
  let DOMAINS = new Map();   // employer name -> its website, for the logo
  const noLogo = new Set();  // addresses that turned out to have no usable picture
  function logo(name, cls, job) {
    const letter = esc((name || '?').replace(/^the\s+/i, '').charAt(0).toUpperCase());
    const domain = (job && job.dm) || DOMAINS.get(name);
    // Sweden's adverts bring their own logo; other employers use their website's icon (through Google's icon service)
    const src = !P.logos || !(job || domain) ? '' : job && /^https:\/\/arbetsformedlingen\.se\//.test(job.img || '') ? job.img : domain ? 'https://www.google.com/s2/favicons?sz=128&domain=' + encodeURIComponent(domain) : '';
    const base = '<span class="logo ' + (cls || '') + (src && !noLogo.has(src) ? ' has-img' : '') + '" style="--h:' + (hash(name || '?') % 360) + '" aria-hidden="true" data-letter="' + letter + '">';
    return base + (src && !noLogo.has(src) ? '<img src="' + esc(src) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : letter) + '</span>';
  }
  function dropLogo(img) {
    noLogo.add(img.getAttribute('src'));
    const tile = img.parentElement; tile.classList.remove('has-img'); tile.textContent = tile.dataset.letter;
  }
  document.addEventListener('error', e => { if (e.target.tagName === 'IMG' && e.target.parentElement.classList.contains('logo')) dropLogo(e.target); }, true);
  // the icon service answers with a tiny 16px globe when a site has no icon: show the letter instead
  document.addEventListener('load', e => { const i = e.target; if (i.tagName === 'IMG' && i.parentElement.classList.contains('logo') && i.naturalWidth <= 16) dropLogo(i); }, true);
  const known = company => JC.connectionsAt(CONN, company);
  const hasCv = () => !!(P.about && (P.about.headline || (P.about.achievements || []).length));
  const wide = () => window.matchMedia('(min-width:1040px)').matches;
  function toast(text) {
    const t = $('#toast'); t.textContent = text; t.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 3500);
  }
  function applyTheme() {
    const root = document.documentElement;
    if (P.theme === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', P.theme);
    // the default colour keeps its own light and dark shades from the style sheet
    if (!P.accent || P.accent.toUpperCase() === '#D8401B') { root.style.removeProperty('--accent'); root.style.removeProperty('--accent-soft'); root.style.removeProperty('--accent-ink'); }
    else { root.style.setProperty('--accent', P.accent); root.style.setProperty('--accent-ink', '#fff'); root.style.setProperty('--accent-soft', 'color-mix(in srgb, ' + P.accent + ' 16%, var(--surface))'); }
  }
  function openUrl(url) {
    if (!safeUrl(url)) return;
    if (window.Native && window.Native.openUrl) window.Native.openUrl(url); else window.open(url, '_blank', 'noopener');
  }
  async function copy(text, done) {
    try { if (window.Native && window.Native.copy) window.Native.copy(text); else await navigator.clipboard.writeText(text); toast(done || 'Copied.'); }
    catch (e) { toast('Press and hold the text to copy it.'); }
  }
  function download(name, text) {
    if (window.Native && window.Native.saveFile) { window.Native.saveFile(name, text); return; }
    // an iPhone web app cannot download a file reliably; its share sheet can save it to Files
    if (/iP(hone|ad|od)/.test(navigator.userAgent) && navigator.canShare) {
      const file = new File([text], name, { type: 'application/json' });
      if (navigator.canShare({ files: [file] })) { navigator.share({ files: [file] }).catch(() => { /* closed without saving */ }); return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; a.click();
  }

  /* ---------- the list of roles, each scored once ---------- */
  const appFor = job => U.apps.find(a => a.url && a.url === job.u);
  const trk = id => U.track[id] || {};
  const isTracked = x => { const t = trk(x.id); return !!(t.status && t.status !== 'Not started'); };
  const isDue = x => { const t = trk(x.id); return !!(t.followup && t.followup <= today() && t.status !== 'Closed'); };

  function build() {
    const followed = new Set(JC.followedSources(P, SOURCES).map(s => s.name));
    const seen = new Set();
    ITEMS = [];
    const prefs = Object.assign({}, P, { wantJobs: true, wantInternships: true });
    const add = job => {
      if (!job || seen.has(job.u)) return;
      seen.add(job.u);
      const m = JC.score(job, P), n = known(job.c).length;
      ITEMS.push({
        // companies the app followed by itself earn no lead points: the person did not choose them
        id: job.u, job, m, known: n, lead: JC.leadScore(job, P, m, n, !P.autoFollowed && followed.has(job.c)), followed: followed.has(job.c),
        match: !P.titles.length || m.title >= 0.6, intern: JC.isInternship(job.t), field: JC.fieldOf(job.t),
        rejected: JC.rejectReason(job, prefs)
      });
    };
    JOBS.forEach(add);
    Object.values(U.saved).forEach(add);
    // the same title at the same employer is one row; its other places are listed inside it. The one the person has
    // acted on (applied, tracked, saved, hidden) stands for the group, then one that passes the filters, then the newest
    const acted = x => appFor(x.job) ? 4 : U.track[x.id] ? 3 : U.saved[x.id] ? 2 : U.hidden[x.id] ? 1 : 0;
    const groups = new Map();
    for (const x of ITEMS) {
      const key = (x.job.c + '|' + x.job.t).toLowerCase().replace(/\s+/g, ' ');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(x);
    }
    BY = new Map();
    ITEMS = [...groups.values()].map(group => {
      group.sort((a, b) => acted(b) - acted(a) || !!a.rejected - !!b.rejected || String(b.job.d).localeCompare(String(a.job.d)));
      const first = group[0];
      first.twins = group.slice(1).filter(x => !x.rejected).map(x => x.job);
      group.forEach(x => BY.set(x.id, first));
      return first;
    });
  }
  const inFeed = x => !x.rejected && !U.hidden[x.id] && !appFor(x.job);
  const mine = x => x.match;

  function pool() {
    if (S.chips.hid) return ITEMS.filter(x => U.hidden[x.id] && (S.tab === 'internships') === x.intern);
    if (S.chips.saved) return ITEMS.filter(x => U.saved[x.id] && (S.tab === 'internships') === x.intern);
    let list = ITEMS.filter(x => inFeed(x) && (S.tab === 'internships') === x.intern);
    return list.filter(inScope);
  }
  // no list ever shows jobs unrelated to the wanted titles
  const relevant = x => !P.titles.length || x.m.title >= 0.5;
  const inScope = x => relevant(x) && (S.scope === 'matches' ? mine(x) : S.scope === 'followed' ? x.followed : true);
  // a score is only shown once the person has given what it is worked out from
  const showCv = () => P.skills.length > 0;
  const showLead = () => JC.hasYears(P) || PEOPLE.length > 0;
  function spread(list, scoreOf) {
    const taken = new Map();
    return list.map((x, i) => { const n = taken.get(x.job.c) || 0; taken.set(x.job.c, n + 1); return { x, key: scoreOf(x) - 6 * n, i }; }).sort((a, b) => b.key - a.key || a.i - b.i).map(o => o.x);
  }
  function visible() {
    const q = S.q.trim().toLowerCase(), c = S.chips;
    const r = pool().filter(x => {
      const j = x.job;
      if (q && (j.t + ' ' + j.c + ' ' + j.l + ' ' + (j.sn || '') + ' ' + (x.twins || []).map(o => o.l).join(' ')).toLowerCase().indexOf(q) < 0) return false;
      if (S.field && x.field !== S.field) return false;
      if (S.exp && x.m.exp !== S.exp) return false;
      if (S.sal && (S.sal === 'yes') !== !!j.s) return false;
      if (c.new && !FRESH.has(x.id)) return false;
      if (c.cv && x.m.total < 65) return false;
      if (c.sal && !j.s) return false;
      if (c.fit && x.m.exp !== 'Fits your experience') return false;
      if (c.visa && !['licensed', 'mentioned'].includes(JC.visa(j))) return false;
      if (c.remote && !j.r) return false;
      if (c.warm && !x.known) return false;
      return true;
    });
    const byCv = (a, b) => b.m.total - a.m.total || b.lead.score - a.lead.score || String(b.job.d).localeCompare(String(a.job.d));
    const byLead = (a, b) => b.lead.score - a.lead.score || byCv(a, b);
    if (S.sort === 'new') return r.sort((a, b) => String(b.job.d).localeCompare(String(a.job.d)) || byCv(a, b));
    if (S.sort === 'cvraw') return r.sort(byCv);
    if (S.sort === 'lead') return spread(r.sort(byLead), x => x.lead.score);
    return spread(r.sort(byCv), x => x.m.total);
  }

  /* ---------- fetching ---------- */
  async function refresh() {
    if (S.busy) return;
    if (!P.countries.length && !P.remote) { toast('Choose at least one place (or Remote) in Settings.'); return; }
    const progress = text => { S.busy = text; renderHello(); };
    progress('Getting jobs...');
    // with nothing on screen yet, jobs are shown as they arrive; an existing list is only replaced at the end
    const first = !JOBS.length, listing = () => P.done && ['roles', 'internships'].includes(S.tab);
    let shownAt = 0;
    const early = first ? list => {
      if (Date.now() - shownAt < 2000) return;
      shownAt = Date.now(); JOBS = list; build();
      if (listing()) { renderChrome(); renderToolbar(); renderList(); }
    } : null;
    if (first && listing()) renderList();
    try {
      const result = await JC.collect(P, SOURCES, progress, early);
      if (!result.jobs.length && JOBS.length) meta.note = (result.note + ' Nothing could be downloaded, so the earlier list is kept.').trim();
      else {
        FRESH = new Set(JC.markSeen(U, result.jobs)); saveU();
        JOBS = result.jobs; meta = { time: Date.now(), note: result.note };
        await JC.saveCache({ jobs: JOBS, meta, fresh: [...FRESH] });
      }
      if (P.mailTracking && JC.mailAvailable()) await checkMail(true);
    } catch (e) { toast('Refresh failed: ' + e.message); }
    S.busy = '';
    build(); render(true);
  }
  async function checkMail(quiet) {
    try {
      S.busy = 'Checking your email...'; renderHello();
      const r = await JC.syncMail(U, SOURCES.concat(P.custom).map(s => s.name), 60);
      saveU();
      if (r.changes.length) toast(r.changes.length === 1 ? r.changes[0] : r.changes.length + ' application updates.');
      else if (!quiet) toast('No application updates (' + r.read + ' new emails read).');
    } catch (e) { toast('Email check failed: ' + e.message); }
    S.busy = '';
    if (!quiet) render(true);
  }

  /* ---------- top of the page ---------- */
  function renderHello() {
    const hr = new Date().getHours();
    $('#greet').textContent = (hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening') + (P.name ? ', ' + P.name : '');
    const when = meta.time ? 'Updated ' + new Date(meta.time).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Not updated yet';
    const status = $('#updated'), count = S.busy.match(/(\d+)\/(\d+)/);
    status.classList.toggle('busy', !!S.busy);
    status.setAttribute('role', 'status');
    status.innerHTML = S.busy ? '<span class="spin" aria-hidden="true"></span><span>' + esc(S.busy) + '</span>' + (count ? '<span class="busy-bar" style="width:' + Math.round(100 * Math.min(1, count[1] / count[2])) + '%" aria-hidden="true"></span>' : '')
      : esc(when) + '<button type="button" data-act="refresh">Refresh</button>';
    $('#avatar').textContent = (P.name || 'Me').trim().slice(0, 2).toUpperCase();
    $('#avatar').setAttribute('aria-pressed', S.tab === 'settings');
  }
  function renderChrome() {
    renderHello();
    const live = ITEMS.filter(x => inFeed(x) && !x.intern && mine(x));
    const due = ITEMS.filter(isDue).length;
    const tiles = [['new', live.filter(x => FRESH.has(x.id)).length, 'New since last run', ''], JC.hasYears(P) ? ['fit', live.filter(x => x.m.exp === 'Fits your experience').length, 'Match your experience', ''] : ['sal', live.filter(x => x.job.s).length, 'List a salary', ''],['warm', live.filter(x => x.known).length, 'People you know', 'hot'], ['due', due, due === 1 ? 'Follow-up due' : 'Follow-ups due', due ? 'alert' : '']];
    $('#tiles').innerHTML = tiles.map(t => '<button type="button" class="tile ' + t[3] + '" data-tile="' + t[0] + '"><b class="num">' + t[1] + '</b><span>' + t[2] + '</span></button>').join('');
    $('#notice').hidden = !meta.note; $('#noticeText').textContent = meta.note || '';
    const counts = {
      roles: ITEMS.filter(x => inFeed(x) && !x.intern && inScope(x)).length,
      internships: ITEMS.filter(x => inFeed(x) && x.intern && inScope(x)).length,
      network: ITEMS.filter(x => inFeed(x) && (isTracked(x) || (x.match && x.known))).length,
      applied: U.apps.length, cv: hasCv() ? '✓' : '+'
    };
    $('#tabs').innerHTML = TABS.map(t => '<button class="tab" role="tab" type="button" data-tab="' + t[0] + '" aria-selected="' + (S.tab === t[0]) + '">' + t[1] + '<span class="count num">' + counts[t[0]] + '</span></button>').join('');
  }
  function renderToolbar() {
    const tb = $('#toolbar');
    tb.hidden = ['network', 'cv', 'settings'].includes(S.tab);
    if (tb.hidden) return;
    if (S.tab === 'applied') { tb.innerHTML = '<div class="chips">' + CHIPS.applied.map(c => '<button type="button" class="chip" data-chip="' + c[0] + '" aria-pressed="' + !!S.chips[c[0]] + '">' + c[1] + '</button>').join('') + '</div>'; return; }
    const fields = [...new Set(ITEMS.filter(x => (S.tab === 'internships') === x.intern && relevant(x)).map(x => x.field))].sort();
    const opt = (v, label, sel) => '<option value="' + esc(v) + '"' + (sel === v ? ' selected' : '') + '>' + esc(label) + '</option>';
    tb.innerHTML = '<div class="toolbar-row">' +
      '<div class="seg" role="group" aria-label="Which roles">' + [['relevant', 'My titles + related'], ['matches', 'My titles only'], ['followed', 'Followed companies']].map(o => '<button type="button" data-scope="' + o[0] + '" aria-pressed="' + (S.scope === o[0]) + '">' + o[1] + '</button>').join('') + '</div>' +
      '<span class="spacer"></span>' +
      '<select class="sel" data-filter="field" aria-label="Field">' + opt('', 'All fields', S.field) + fields.map(f => opt(f, f, S.field)).join('') + '</select>' +
      (JC.hasYears(P) ? '<select class="sel" data-filter="exp" aria-label="Experience">' + opt('', 'Any experience', S.exp) + ['Fits your experience', 'A stretch', 'Asks for more experience', 'You may be over-qualified'].map(v => opt(v, v, S.exp)).join('') + '</select>' : '') +
      '<select class="sel" data-filter="sal" aria-label="Salary">' + opt('', 'Any salary', S.sal) + opt('yes', 'Salary listed', S.sal) + opt('no', 'Not stated', S.sal) + '</select>' +
      '<select class="sel" data-filter="sort" aria-label="Sort">' + opt('cv', showCv() ? 'Best CV match (mixed companies)' : 'Best match (mixed companies)', S.sort) + opt('cvraw', showCv() ? 'CV match, strict order' : 'Best match, strict order', S.sort) + (showLead() ? opt('lead', 'Best lead score (mixed)', S.sort) : '') + opt('new', 'Newest first', S.sort) + '</select></div>' +
      '<div class="chips">' + CHIPS[S.tab].filter(c => (c[0] !== 'cv' || showCv()) && (c[0] !== 'fit' || JC.hasYears(P))).map(c => '<button type="button" class="chip" data-chip="' + c[0] + '" aria-pressed="' + !!S.chips[c[0]] + '">' + c[1] + '</button>').join('') + '</div>';
  }

  /* ---------- list ---------- */
  const ring = (value, size) => {
    const r = size / 2 - (size > 60 ? 6 : 3), c = 2 * Math.PI * r, colour = value >= 65 ? 'var(--good)' : value >= 45 ? 'var(--accent)' : 'var(--warn)';
    return '<span class="ring"><svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '"><circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="var(--ring-track)" stroke-width="' + (size > 60 ? 8 : 4) + '"/><circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + colour + '" stroke-width="' + (size > 60 ? 8 : 4) + '" stroke-linecap="round" stroke-dasharray="' + (c * value / 100).toFixed(1) + ' ' + c.toFixed(1) + '"/></svg><b class="num">' + value + '</b></span>';
  };
  function tagsFor(x) {
    const j = x.job, t = [];
    if (isDue(x)) t.push('<span class="tag due">Follow-up due</span>');
    else if (isTracked(x)) t.push('<span class="tag accent">' + esc(trk(x.id).status) + '</span>');
    if (FRESH.has(x.id)) t.push('<span class="tag accent">New</span>');
    if (x.known) t.push('<span class="tag warm">You know ' + x.known + '</span>');
    if (j.s) t.push('<span class="tag">' + esc(j.s) + '</span>');
    if (j.r) t.push('<span class="tag">Remote</span>');
    if (x.m.exp === 'Fits your experience') t.push('<span class="tag good">Fits your experience</span>');
    else if (x.m.exp === 'Asks for more experience') t.push('<span class="tag warn">May be too senior</span>');
    const vs = JC.visa(j);
    if (vs === 'licensed') t.push('<span class="tag good">Visa sponsor licence</span>');
    else if (vs === 'mentioned') t.push('<span class="tag good">Sponsors visa</span>');
    else if (vs === 'refused') t.push('<span class="tag bad">No visa sponsorship</span>');
    else if (vs === 'notfound') t.push('<span class="tag warn">Not on sponsor register</span>');
    return t.slice(0, 4).join('');
  }
  function rowHtml(x) {
    const j = x.job, when = ago(j.d);
    return '<button type="button" class="row" data-id="' + esc(x.id) + '" aria-current="' + (S.selected === x.id) + '">' + logo(j.c, '', j) +
      '<span class="row-main"><span class="row-title">' + esc(j.t) + '</span><span class="row-sub">' + esc(j.c) + ' &middot; ' + esc(j.l || 'Place not given') + (x.twins && x.twins.length ? ' (+' + x.twins.length + ' more)' : '') + (when ? ' &middot; ' + when : '') + '</span><span class="tags">' + tagsFor(x) + '</span></span>' +
      (showLead() || showCv() ? '<span class="scores">' + (showLead() ? '<span class="sc">' + ring(x.lead.score, 38) + '<small>Lead</small></span>' : '') + (showCv() ? '<span class="sc">' + ring(x.m.total, 38) + '<small>CV</small></span>' : '') + '</span>' : '') + '</button>';
  }
  const empty = (title, text, button) => '<div class="empty"><h3>' + title + '</h3><p>' + text + '</p>' + (button || '') + '</div>';
  /* sites that do not let apps collect their adverts: the person's own search is opened there instead */
  function elsewhere() {
    const title = (P.titles[0] || '').trim();
    if (!title) return '';
    const q = encodeURIComponent(title), c = P.countries;
    const links = [['LinkedIn', 'https://www.linkedin.com/jobs/search/?keywords=' + q], ['Indeed', 'https://www.indeed.com/jobs?q=' + q], ['Google', 'https://www.google.com/search?q=' + q + '+jobs']];
    if (c.includes('GB')) links.unshift(['NHS Jobs', 'https://www.jobs.nhs.uk/candidate/search/results?keyword=' + q], ['Find a Job (GOV.UK)', 'https://findajob.dwp.gov.uk/search?q=' + q], ['Civil Service Jobs', 'https://www.civilservicejobs.service.gov.uk/']);
    if (c.includes('US')) links.unshift(['USAJOBS', 'https://www.usajobs.gov/Search/Results?k=' + q]);
    return '<h3 class="group-h">Search elsewhere <small>for &ldquo;' + esc(title) + '&rdquo;</small></h3><div class="link-row">' + links.map(l => '<button type="button" class="btn small" data-url="' + esc(l[1]) + '">' + esc(l[0]) + '</button>').join('') + '</div>';
  }
  function renderList() {
    const el = $('#list'), m = $('#listMeta');
    if (S.tab === 'network') return renderNetwork(el, m);
    if (S.tab === 'applied') return renderApplied(el, m);
    const r = visible(), shown = r.slice(0, S.limit), word = S.tab === 'internships' ? 'internship' : 'role';
    const rings = [showLead() ? 'lead score' : '', showCv() ? 'CV match' : ''].filter(Boolean);
    m.innerHTML = '<span>' + r.length + ' ' + word + (r.length === 1 ? '' : 's') + '</span><span>' + (rings.length ? 'Rings: ' + rings.join(' and ') : '') + '</span>' +
      (rings.length === 2 ? '' : '<p class="hint" style="flex-basis:100%">' + (showCv() ? '' : '<button type="button" class="btn small" data-tab="cv">Add your CV</button> to see how well each job matches it. ') + (showLead() ? '' : '<button type="button" class="btn small" data-open-section="work">Add your experience</button> to see lead scores.') + '</p>');
    if (!r.length && S.busy && (!meta.time || !JOBS.length)) el.innerHTML = empty('Getting your jobs', 'Each employer is read in turn, and jobs appear here as they arrive. Progress is shown at the top.') + elsewhere();
    else if (!JOBS.length) el.innerHTML =empty('No jobs yet', 'Get the latest openings for your places.', '<button type="button" class="btn primary" data-act="refresh">Get jobs</button>') + elsewhere();
    else if (!r.length) el.innerHTML = empty('Nothing matches these filters', 'Clear a filter, or add more job titles, places or employers in Settings.', '<button type="button" class="btn primary" data-act="clear">Clear filters</button>') + elsewhere();
    else el.innerHTML = '<div class="list">' + shown.map(rowHtml).join('') + '</div>' + (r.length > shown.length ? '<button type="button" class="more" data-act="more">Show ' + Math.min(40, r.length - shown.length) + ' more</button>' : elsewhere());
  }
  function renderNetwork(el, m) {
    const base = ITEMS.filter(inFeed).filter(x => !S.q || (x.job.t + ' ' + x.job.c).toLowerCase().includes(S.q.toLowerCase()));
    const seen = new Set(), take = fn => base.filter(x => !seen.has(x.id) && fn(x)).map(x => { seen.add(x.id); return x; }).sort((a, b) => b.lead.score - a.lead.score);
    const due = take(isDue), prog = take(x => isTracked(x) && trk(x.id).status !== 'Closed'), warm = take(x => x.known && x.match).slice(0, 40), best = take(x => x.match).slice(0, 15);
    const group = (title, note, list) => list.length ? '<h3 class="group-h">' + title + ' <small>' + list.length + (note ? ' &middot; ' + note : '') + '</small></h3><div class="list">' + list.map(rowHtml).join('') + '</div>' : '';
    m.innerHTML = '<span>Who to reach, in order</span><button type="button" class="btn small" data-act="exporttrack">Copy tracker as CSV</button>';
    el.innerHTML = (group('Follow-ups due', 'nudge these first', due) + group('In progress', '', prog) + group('People you know', 'warmest first', warm) + group('Best of the rest', 'ranked by lead score', best)) ||
      empty('No roles to show', 'Roles you are working on, and companies where you know someone, appear here.');
    if (!PEOPLE.length) el.innerHTML = '<div class="hint" style="margin-bottom:12px">Add your LinkedIn connections file in Settings to see who you know. <button type="button" class="btn small" data-open-section="people">Add it</button></div>' + el.innerHTML;
  }
  function renderApplied(el, m) {
    const c = S.chips;
    const list = U.apps.filter(a => (!c.act || !/^(Rejected|Withdrawn)$/.test(a.status)) && (!c.ass || /^Assessment/.test(a.status)) && (!c.int || a.status === 'Interviewing') && (!c.closed || /^(Rejected|Withdrawn)$/.test(a.status)) && (!S.q || (a.title + ' ' + a.company).toLowerCase().includes(S.q.toLowerCase())))
      .sort((a, b) => APP_ORDER[a.status] - APP_ORDER[b.status] || String(b.updated || b.date).localeCompare(String(a.updated || a.date)));
    m.innerHTML = '<span>' + list.length + ' application' + (list.length === 1 ? '' : 's') + '</span><span>' + (JC.mailAvailable() ? '<button type="button" class="btn small" data-act="checkmail">Check email</button> ' : '') + '<button type="button" class="btn small" data-act="addapp">Add</button></span>';
    const form = S.adding ? '<div class="card" style="margin-bottom:10px"><label class="field">Job title<input id="adTitle"></label><label class="field">Company<input id="adCompany"></label><label class="field">Link (optional)<input id="adUrl" type="url"></label><div class="actions"><button type="button" class="btn primary" data-act="saveapp">Add application</button><button type="button" class="btn" data-act="canceladd">Cancel</button></div></div>' : '';
    el.innerHTML = form + (list.length ? '<div class="list">' + list.map(a => '<button type="button" class="row" data-id="app:' + esc(a.id) + '" aria-current="' + (S.selected === 'app:' + a.id) + '">' + logo(a.company) + '<span class="row-main"><span class="row-title">' + esc(a.title || 'Role not named in the email') + '</span><span class="row-sub">' + esc(a.company) + ' &middot; applied ' + esc(fmtDay(a.date)) + (a.updated && a.updated !== a.date ? ' &middot; updated ' + esc(fmtDay(a.updated)) : '') + (a.source === 'email' ? ' &middot; via your email' : '') + '</span><span class="tags"><span class="tag ' + APP_CLASS[a.status] + '">' + esc(a.status) + '</span></span></span></button>').join('') + '</div>'
      : empty('No applications yet', 'Tap &ldquo;I applied&rdquo; on a role' + (JC.mailAvailable() ? ', or apply by email and it appears here by itself.' : WEB ? '.' : '. Connect your email in Settings and statuses update by themselves.')));
  }

  /* ---------- detail ---------- */
  function appSection(a) {
    return '<section class="sec"><h3>Your application</h3><div class="pills">' + APP_STATUSES.map(s => '<button type="button" class="pill" data-appstatus="' + s + '" aria-pressed="' + (a.status === s) + '">' + s + '</button>').join('') + '</div>' +
      '<p class="desc">Applied ' + esc(fmtDay(a.date)) + (a.source === 'email' ? ' &middot; updated from your email' : '') + (a.evidence ? '<br>Latest email: ' + esc(a.evidence) : '') + '</p>' +
      '<label class="field" style="margin-top:12px">Note<input data-appnote="' + esc(a.id) + '" value="' + esc(a.notes || '') + '" placeholder="Interview date, recruiter&rsquo;s name"></label>' +
      '<button type="button" class="btn small danger" data-act="dropapp">Not applied: remove</button></section>';
  }
  function peopleSection(x) {
    const mineThere = known(x.job.c);
    return '<section class="sec"><h3>People to connect with</h3>' +
      (mineThere.length ? '<div class="people">' + mineThere.slice(0, 6).map(p => '<div class="person">' + logo(p.n) + '<div><b>' + esc(p.n) + '</b><br><span>' + esc(p.p) + '</span></div>' + (safeUrl(p.u) ? '<button type="button" class="btn small" data-url="' + esc(p.u) + '">Profile</button>' : '') + '</div>').join('') + (mineThere.length > 6 ? '<span class="draft-note">and ' + (mineThere.length - 6) + ' more in your connections</span>' : '') + '</div>' : '') +
      '<div class="fp">' + JC.peopleSearches(x.job, P).map(g => '<div class="fp-item"><b>' + esc(g.title) + '</b><p>' + esc(g.why) + '</p><div class="fp-actions">' + g.links.map((l, i) => '<button type="button" class="btn small ' + (i ? '' : 'primary') + '" data-url="' + esc(l[1]) + '">' + esc(l[0]) + '</button>').join('') + '</div></div>').join('') + '</div>' +
      '<p class="draft-note">Each button opens one search with your own login. You choose who to contact.</p></section>';
  }
  function draftSection(x) {
    const drafts = JC.drafts(x.job, P, known(x.job.c)[0]), i = Math.min(S.draft, drafts.length - 1), d = drafts[i];
    return '<section class="sec"><h3>Outreach drafts</h3>' + (hasCv() ? '' : '<p class="hint" style="margin-bottom:10px">Add your CV so these mention your own experience. <button type="button" class="btn small" data-tab="cv">Add CV</button></p>') +
      '<div class="drafts-tabs" role="tablist">' + drafts.map((v, n) => '<button type="button" class="dtab" role="tab" data-draft="' + n + '" aria-selected="' + (n === i) + '">' + esc(v.label) + '</button>').join('') + '</div>' +
      '<div class="draft-box"><textarea id="draftText" aria-label="Draft message">' + esc(d.text) + '</textarea><div class="draft-bar"><span class="num" id="draftCount">' + d.text.length + ' characters' + (d.limit ? ' (limit ' + d.limit + ')' : '') + '</span><button type="button" class="btn primary small" data-act="copydraft">Copy message</button></div></div>' +
      '<p class="draft-note">Replace [Name], edit freely, then send it yourself.</p></section>';
  }
  function cvSection(x) {
    const j = x.job, m = x.m;
    const tags = (ids, cls) => ids.map(s => '<span class="tag ' + cls + '">' + esc(JC.skillLabel(s)) + '</span>').join('');
    const body = !showCv() ?'<p class="desc">Add your CV to see how well it fits this role.</p><div class="actions"><button type="button" class="btn small primary" data-tab="cv">Add your CV</button></div>'
      : '<div class="fit">' + ring(m.total, 88) + '<div class="bars"><p class="desc">' + (P.titles.length ? 'Title fit ' + Math.round(m.title * 100) + '%. ' : '') + (m.exp ? esc(m.exp) + (j.y != null ? ' (asks ' + j.y + '+ years)' : '') + '.' : (j.y != null ? 'Asks for ' + j.y + '+ years.' : '')) + '</p></div></div>' +
      (m.shared.length ? '<p class="sub-h">In your CV and this role</p><div class="tags">' + tags(m.shared, 'good') + '</div>' : '') +
      (m.missing.length ? '<p class="sub-h">Mentioned, not on your CV</p><div class="tags">' + tags(m.missing, 'warn') + '</div>' : '');
    return '<section class="sec"><h3>CV match</h3>' + body + '</section>';
  }
  function tailorSection(x) {
    if (!hasCv()) return '';
    const j = x.job, best = JC.bestAchievement(j, P.about.achievements);
    const ordered = (P.about.achievements || []).slice().sort((a, b) => JC.skillsIn(b).filter(s => (j.sk || []).includes(s)).length - JC.skillsIn(a).filter(s => (j.sk || []).includes(s)).length).slice(0, 3);
    return '<section class="sec"><h3>Tailor your CV</h3>' +
      (ordered.length ? '<p class="sub-h" style="margin-top:0">Lead with these lines</p><ul class="bl">' + ordered.map(a => '<li>' + esc(a) + (a === best ? '<small>Closest to this role</small>' : '') + '</li>').join('') + '</ul>' : '') +
      (x.m.shared.length ? '<p class="sub-h">Use the advert&rsquo;s words for</p><div class="tags">' + x.m.shared.slice(0, 8).map(s => '<span class="tag accent">' + esc(JC.skillLabel(s)) + '</span>').join('') + '</div>' : '') +
      (x.m.missing.length ? '<p class="hint" style="margin-top:12px">Add only if true: ' + esc(x.m.missing.slice(0, 6).map(s => JC.skillLabel(s)).join(', ')) + '.</p>' : '') + '</section>';
  }
  function similarSection(x) {
    const core = x.job.t.split(/ [-|(,]/)[0].replace(/\b(senior|junior|lead|principal|staff|sr|jr)\b\.?/gi, '').trim() || x.job.t;
    const like = ITEMS.filter(o => o.id !== x.id && inFeed(o) && relevant(o) &&o.intern === x.intern && JC.titleScore(o.job.t, [core]) >= 0.9).sort((a, b) => b.m.total - a.m.total).slice(0, 4);
    return '<section class="sec"><h3>More like this</h3>' + (like.length ? '<div class="list" style="margin-bottom:10px">' + like.map(rowHtml).join('') + '</div>' : '') +
      '<div class="link-row"><button type="button" class="btn small" data-url="https://www.linkedin.com/jobs/search/?keywords=' + encodeURIComponent(core) + (P.countries[0] ? '&location=' + encodeURIComponent(JC.countryName(P.countries[0])) : '') + '">Similar roles on LinkedIn</button></div></section>';
  }
  function trackerSection(x) {
    const t = trk(x.id);
    return '<section class="sec"><h3>Your tracker</h3><div class="pills">' + TRACK.map(s => '<button type="button" class="pill" data-trk="' + s + '" aria-pressed="' + ((t.status || 'Not started') === s) + '">' + s + '</button>').join('') + '</div>' +
      '<label class="field">Follow up on<input type="date" data-trkfield="followup" value="' + esc(t.followup || '') + '"></label><label class="field">Notes<input data-trkfield="notes" value="' + esc(t.notes || '') + '" placeholder="Who you contacted, what they said"></label></section>';
  }
  const backBar = '<div class="d-top"><button type="button" data-act="back"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>Back to roles</button></div>';
  function detailHtml() {
    if (!S.selected) return '<div class="pane-empty">Select a role to see the detail.</div>';
    let app = S.selected.startsWith('app:') ? U.apps.find(a => 'app:' + a.id === S.selected) : null;
    const x = BY.get(app ? app.url : S.selected);
    if (!x) {
      if (!app) return '<div class="pane-empty">This role is no longer listed.</div>';
      return backBar + '<div class="d-body"><div class="d-head">' + logo(app.company, 'lg') + '<div style="min-width:0"><h2>' + esc(app.title || 'Role not named in the email') + '</h2><p class="sub">' + esc(app.company) + '</p></div></div>' +
        (safeUrl(app.url) ? '<div><button type="button" class="btn primary" data-url="' + esc(app.url) + '">View listing</button></div>' : '') + appSection(app) + '</div>';
    }
    const j = x.job;
    if (!app) app = appFor(j);
    const facts = [x.m.exp ? '<span class="tag ' + (x.m.exp === 'Fits your experience' ? 'good' : 'warn') + '">Experience: ' + esc(x.m.exp) + '</span>' : (j.y != null ? '<span class="tag">Asks for ' + j.y + '+ years</span>' : ''),
      '<span class="tag ' + VISA[JC.visa(j)][0] + '">' + ((j.cc || []).includes('GB') ? 'UK visa: ' : 'Visa: ') + VISA[JC.visa(j)][1] + '</span>',
      '<span class="tag ' + (j.s ? 'good' : '') + '">Salary: ' + esc(j.s || 'not stated') + '</span>', '<span class="tag">' + esc(x.field) + '</span>'];
    if (j.lg) facts.push('<span class="tag">Language: ' + esc(j.lg.join(', ')) + '</span>');
    return backBar + '<div class="d-body">' +
      '<div><div class="d-head">' + logo(j.c, 'lg', j) + '<div style="min-width:0"><h2>' + esc(j.t) + '</h2><p class="sub">' + esc(j.c) + ' &middot; ' + esc(j.l || 'Place not given') + '</p>' + (j.d ? '<p class="sub" style="margin-top:2px">Posted ' + esc(ago(j.d)) + '</p>' : '') + '</div></div>' +
      '<div class="d-actions"><button type="button" class="btn primary" data-url="' + esc(safeUrl(j.u)) + '">View listing &#8599;</button>' +
      (app ? '' : '<button type="button" class="btn" data-act="applied">I applied</button>') +
      (U.hidden[x.id] ? '<button type="button" class="btn" data-act="unhide">Restore</button>' : '<button type="button" class="btn" data-act="hide">Expired / hide</button>') +
      '<button type="button" class="btn" data-act="save">' + (U.saved[x.id] ? 'Saved ✓' : 'Save') + '</button></div></div>' +
      '<div class="facts">' + facts.join('') + '</div>' + (x.twins && x.twins.length ? '<section class="sec"><h3>Also advertised</h3><div class="link-row">' + x.twins.slice(0, 20).map(o => '<button type="button" class="btn small" data-url="' + esc(safeUrl(o.u)) + '">' + esc(o.l || 'Place not given') + ' &#8599;</button>').join('') + '</div></section>' : '') +((j.cc || []).includes('GB') && ['licensed', 'notfound'].includes(JC.visa(j)) ? '<p class="draft-note" style="margin-top:-16px">' + (JC.visa(j) === 'licensed' ? 'A licence means this employer can sponsor visas, not that this job will be sponsored. Ask before you rely on it.' : 'The register lists legal names, so an employer can be on it under another name. Check with them.') + '</p>' : '') + (app ? appSection(app) : '') +
      (!showLead() ? '' : '<section class="sec"><h3>Lead score</h3><div class="fit">' + ring(x.lead.score, 88) + '<div class="bars">' + x.lead.parts.map(p => '<div class="bar-row"><span>' + p[0] + '</span><span class="bar-track"><span class="bar-fill" style="width:' + Math.round(p[1] / p[2] * 100) + '%"></span></span><span class="pts num">' + p[1] + '/' + p[2] + '</span></div>').join('') + '</div></div>' +
      (x.lead.why.length ? '<ul class="why">' + x.lead.why.map(w => '<li>' + esc(w) + '</li>').join('') + '</ul>' : '') + '</section>') +
      cvSection(x) + tailorSection(x) + similarSection(x) + peopleSection(x) + draftSection(x) + trackerSection(x) +
      '<section class="sec"><h3>About the role</h3><p class="desc about">' + esc(j.sn || 'This source gives no description. Open the listing to read it.') + '</p><div class="link-row" style="margin-top:10px"><button type="button" class="btn small" data-act="hideco">Never show ' + esc(j.c) + '</button></div></section></div>';
  }
  function renderDetail(entering) {
    const pane = $('#detailPane'), y = pane.scrollTop;
    pane.innerHTML = detailHtml();
    const open = !!S.selected && S.open === S.selected && !wide();
    pane.classList.toggle('open', open);
    pane.classList.toggle('enter', open && !!entering);
    document.body.classList.toggle('locked', open);
    pane.scrollTop = entering ? 0 : y;
  }
  function select(id) {
    S.selected = id; S.open = id; S.draft = 0;
    $$('.row').forEach(r => r.setAttribute('aria-current', String(r.dataset.id === id)));
    renderDetail(true);
    const x = BY.get(id);
    if (x && !x.job.sn) JC.loadDetail(x.job).then(got => { if (got && S.selected === id) { build(); renderDetail(); } }).catch(() => { /* the listing still has it */ });
  }

  /* ---------- My CV and settings ---------- */
  const field = (label, key, extra) => '<label class="field">' + label + '<input data-field="' + key + '" value="' + esc(Array.isArray(P[key]) ? P[key].join(', ') : P[key]) + '" ' + (extra || '') + '></label>';
  const toggle = (label, key) => '<label class="check"><input type="checkbox" data-toggle="' + key + '"' + (P[key] ? ' checked' : '') + '><span>' + label + '</span></label>';
  const aboutField = (label, key, hint) => '<label class="field">' + label + '<input data-about="' + key + '" value="' + esc(P.about[key]) + '" placeholder="' + hint + '"></label>';
  function companyRows() {
    const q = S.companyQ.toLowerCase(), f = new Set(P.followed);
    const list = SOURCES.filter(s => !s.auto && (!q || s.name.toLowerCase().includes(q))).sort((a, b) => (f.has(JC.sourceKey(b)) - f.has(JC.sourceKey(a))) || a.name.localeCompare(b.name));
    return list.slice(0, q ? 200 : 60).map(s => '<label class="check"><input type="checkbox" data-follow="' + esc(JC.sourceKey(s)) + '"' + (f.has(JC.sourceKey(s)) ? ' checked' : '') + '><span>' + esc(s.name) + (s.field ? ' <span class="draft-note">' + esc(s.field) + '</span>' : '') + '</span></label>').join('') + (!q && list.length > 60 ? '<p class="draft-note">Search to see the other ' + (list.length - 60) + '.</p>' : '');
  }
  const SECTIONS = {
    you: () => field('Your first name (optional)', 'name', 'autocomplete="given-name"'),
    work: () => field('Job titles or keywords, separated by commas', 'titles', 'placeholder="e.g. product manager, food vc, fmcg consulting"') + '<p class="draft-note" style="margin:-6px 0 8px">A full title (&ldquo;registered nurse&rdquo;) or a short description of the field (&ldquo;fmcg consulting&rdquo;) both work.</p>' +toggle('Jobs', 'wantJobs') + toggle('Internships, placements and apprenticeships', 'wantInternships') + field('Years of full-time experience (leave blank to skip)', 'years', 'type="number" min="0" max="45" inputmode="numeric" placeholder="e.g. 6"'),
    places: () => {
      const q = S.countryQ.toLowerCase(), on = new Set(P.countries);
      const list = JC.countries().filter(c => !q || c.name.toLowerCase().includes(q)).sort((a, b) => (on.has(b.code) - on.has(a.code)) || a.name.localeCompare(b.name));
      return toggle('Remote jobs', 'remote') + '<label class="field">Search countries<input id="countryQ" type="search" value="' + esc(S.countryQ) + '"></label><div id="countryList" class="checks scroll">' + list.map(c => '<label class="check"><input type="checkbox" data-country="' + c.code + '"' + (on.has(c.code) ? ' checked' : '') + '><span>' + esc(c.name) + '</span></label>').join('') + '</div>';
    },
    cv: () => '<p class="desc">Your CV is read on this phone and never uploaded. It sets your match scores and writes your message drafts.</p>' +
      '<div class="actions" style="margin-bottom:12px"><label class="btn primary">Choose a Word (.docx) or text file<input id="cvfile" type="file" accept=".docx,.txt,.md,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden></label>' + (P.cvName ? '<span class="draft-note">Read from: ' + esc(P.cvName) + '</span>' : '') + '</div>' +
      '<label class="field">Or paste your CV text (use this for a PDF)<textarea id="cvtext" placeholder="Paste here"></textarea></label><button type="button" class="btn small" data-act="readcv">Read it</button>' +
      '<p class="sub-h">What your messages will say about you</p>' + aboutField('Your current or latest role', 'headline', 'e.g. Staff Nurse at City Hospital') + aboutField('University or college', 'university', 'optional') + aboutField('Degree or qualification', 'degree', 'optional') +
      '<label class="field">Achievements, one per line<textarea data-about="achievements" placeholder="Led a team of six on night shifts">' + esc((P.about.achievements || []).join('\n')) + '</textarea></label>' +
      '<p class="sub-h">Your skills (' + P.skills.length + ') &middot; tap to add or remove</p><div class="chips wrapped">' + JC.skills().slice().sort((a, b) => P.skills.includes(b.id) - P.skills.includes(a.id)).map(s => '<button type="button" class="chip" data-skill="' + s.id + '" aria-pressed="' + P.skills.includes(s.id) + '">' + esc(s.label) + '</button>').join('') + '</div>',
    prefs: () => field('Languages you speak besides English', 'languages', 'placeholder="e.g. hindi, french"') + field('Hide jobs containing these words', 'exclude', 'placeholder="e.g. commission only"') + toggle('Desk jobs only (hide field sales, door-to-door, driving roles)', 'deskOnly') + toggle('I need visa sponsorship (hide jobs that say they do not sponsor)', 'needSponsorship') + field('Hide adverts older than this many days', 'maxAgeDays', 'type="number" min="3" max="60" inputmode="numeric"'),
    companies: () => '<p class="desc">' + (P.backendUrl ? 'Your job server covers all its companies. Following lets you filter to them and raises their lead score.' : 'Jobs are read from the companies you follow; more companies means a slower refresh. National job services for your countries are included by themselves.') + '</p>' +
      '<div class="actions"><button type="button" class="btn small" data-act="popular">Follow a mix of 30</button><button type="button" class="btn small" data-act="unfollow">Unfollow all</button><span class="draft-note" id="followCount">' + P.followed.length + ' followed</span></div>' +
      '<label class="field" style="margin-top:12px">Search ' + SOURCES.length + ' employers<input id="companyQ" type="search" value="' + esc(S.companyQ) + '"></label><div id="companyList" class="checks scroll">' + companyRows() + '</div>' +
      '<label class="field">Add any other company: paste its careers page address<input id="newco" type="url" placeholder="Greenhouse, Lever, Ashby, Workable, SmartRecruiters or Workday"></label><button type="button" class="btn small" data-act="addco">Check and add</button>' +
      (P.custom.length ? '<ul class="plain">' + P.custom.map((s, i) => '<li><span>' + esc(s.name) + '</span><button type="button" class="btn small danger" data-delco="' + i + '">Remove</button></li>').join('') + '</ul>' : '') +
      (P.hiddenCompanies.length ? '<p class="sub-h">Never shown</p><div class="chips wrapped">' + P.hiddenCompanies.map(c => '<button type="button" class="chip" data-unhideco="' + esc(c) + '">' + esc(c) + ' &times;</button>').join('') + '</div>' : ''),
    alerts: () => (window.Native ? '' : '<p class="hint">Alerts work in the Android app.</p>') + toggle('Notify me about new matching jobs and application updates', 'notify') + toggle('Also email them to me (connect your email first)', 'emailDigest') +
      '<label class="field">How often to check<select data-field="checkHours">' + [[6, 'About every 6 hours'], [12, 'About twice a day'], [24, 'About once a day']].map(o => '<option value="' + o[0] + '"' + (+P.checkHours === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label><p class="draft-note">Android decides the exact time, and some phones stop background checks to save battery.</p>',
    mail: () => {
      const account = window.Native && window.Native.mailAccount ? window.Native.mailAccount() : '';
      if (account) return '<p class="desc">Connected: <b>' + esc(account) + '</b></p>' + toggle('Update my applications from emails', 'mailTracking') + '<div class="actions"><button type="button" class="btn primary" data-act="checkmail">Check now</button><button type="button" class="btn danger" data-act="mailforget">Disconnect</button></div><p class="draft-note">The app only reads mail, and sends only to your own address if you turn on emailed alerts.</p>';
      return '<p class="desc">Optional. Your phone signs in to your own mailbox to spot application emails. There is no JobCompass server, so nothing goes anywhere else.</p><p class="hint">Use an <b>app password</b>, not your normal password. It opens your whole mailbox, so only enter it on your own phone. For Gmail: turn on 2-Step Verification, then create one. Work and university accounts often do not allow it.</p>' +
        '<label class="field" style="margin-top:12px">Provider<select id="mailProvider"><option value="gmail">Gmail</option><option value="yahoo">Yahoo Mail</option></select></label><label class="field">Email address<input id="mailUser" type="email" autocomplete="email"></label><label class="field">App password<input id="mailPass" type="password" autocomplete="off"></label>' +
        '<div class="actions"><button type="button" class="btn primary" data-act="mailconnect">Connect</button><button type="button" class="btn small" data-url="https://myaccount.google.com/apppasswords">Make a Gmail app password</button></div>';
    },
    people: () => '<p class="desc">See who you already know at each employer. In LinkedIn: Settings &rsaquo; Data privacy &rsaquo; Get a copy of your data &rsaquo; Connections. Unzip what they send and choose Connections.csv.</p><div class="actions"><label class="btn primary">Choose Connections.csv<input id="connfile" type="file" accept=".csv,text/csv,text/comma-separated-values" hidden></label><button type="button" class="btn small" data-url="https://www.linkedin.com/mypreferences/d/download-my-data">Open LinkedIn data page</button></div>' +
      (PEOPLE.length ? '<p class="desc" style="margin-top:10px">' + PEOPLE.length + ' connections stored on this phone.</p><button type="button" class="btn small danger" data-act="forgetpeople">Remove them</button>' : ''),
    look: () => toggle('Show company logos', 'logos') + '<label class="field">Appearance<select data-field="theme">' + [['system', 'Follow phone setting'], ['light', 'Light'], ['dark', 'Dark']].map(o => '<option value="' + o[0] + '"' + (P.theme === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label><p class="sub-h">Accent colour</p><div class="swatches">' + ACCENTS.map(a => '<button type="button" class="swatch" data-accent="' + a + '" style="background:' + a + '" aria-label="Colour ' + a + '" aria-pressed="' + (P.accent === a) + '"></button>').join('') + '</div>',
    data: () => field('Job server address (optional)', 'backendUrl', 'type="url" placeholder="https://name.github.io/jobcompass"') + '<p class="draft-note">A job server collects every listed employer so refreshing is fast. Leave blank to read careers pages from your phone.</p><div class="actions" style="margin-bottom:14px"><button type="button" class="btn small" data-act="testserver">Test server</button></div>' +
      '<p class="sub-h">Adzuna (optional, many more employers)</p><p class="draft-note">Free personal keys from developer.adzuna.com. They stay on this phone and Adzuna&rsquo;s terms apply.</p>' + field('App ID', 'adzunaId', 'autocomplete="off"') + field('App key', 'adzunaKey', 'type="password" autocomplete="off"')
  };
  const SECTION_TITLES = [['work', 'What you are looking for'],['places', 'Places'], ['prefs', 'Filters'], ['companies', 'Employers'], ['alerts', 'Alerts'], ['mail', 'Email tracking'], ['people', 'LinkedIn connections'], ['you', 'About you'], ['look', 'Appearance'], ['data', 'Where jobs come from']];
  // alerts and email tracking need the Android app, so the web version does not offer them
  const WEB = !window.Native;
  function pageHtml() {
    if (S.tab === 'cv') return '<div class="card"><h2>My CV</h2>' + SECTIONS.cv() + '</div>';
    return SECTION_TITLES.filter(([id]) => !WEB || (id !== 'alerts' && id !== 'mail')).map(([id, title]) => '<details class="card" data-section="' + id + '"' + (S.section === id ? ' open' : '') + '><summary>' + title + '</summary>' + SECTIONS[id]() + '</details>').join('') +
      '<div class="card"><h2>Backup</h2><p class="desc">Move your setup and applications to another phone. It contains your CV highlights and applications, so do not share it. Passwords, keys and connections are left out.</p><div class="actions"><button type="button" class="btn" data-act="export">Save backup</button><label class="btn">Restore<input id="restorefile" type="file" accept=".json,application/json" hidden></label></div></div>' +
      '<div class="card"><h2>Privacy</h2><p class="desc">No JobCompass account. Your CV, settings, applications and connections stay on this phone. The app talks to the job sources above, to Google Fonts for its lettering, to Google&rsquo;s icon service for company logos (turn off under Appearance), and ' + (WEB ? 'nothing else' : 'to your mailbox only if you connect it') + '.</p><p class="draft-note">School jobs: Teaching Vacancies (Department for Education). Contains public sector information licensed under the Open Government Licence v3.0. Swedish jobs: Arbetsf\u00F6rmedlingen open data.</p><button type="button" class="btn small danger" data-act="reset">Erase everything</button></div>';
  }

  /* ---------- first run ---------- */
  const STEPS = [
    ['Find jobs your way', () => '<p class="desc">Tell JobCompass what you want. It collects openings from employers and national job services and ranks them for you. No account; your details stay on this phone.</p>' + SECTIONS.you() + SECTIONS.look()],
    ['What are you looking for?', SECTIONS.work],
    ['Where?', SECTIONS.places],
    ['Add your CV', SECTIONS.cv],
    ['Anything to filter out?', SECTIONS.prefs],
    ['Which employers?', SECTIONS.companies]
  ];
  function onboardingHtml() {
    const [title, body] = STEPS[S.step];
    return '<div class="onboard"><div class="brand">' + $('.bar .mark').outerHTML + '<span class="brand-name">JobCompass</span></div><p class="step">Step ' + (S.step + 1) + ' of ' + STEPS.length + '</p><h1>' + title + '</h1>' + body() +
      '<div class="onboard-nav">' + (S.step ? '<button type="button" class="btn" data-act="prev">Back</button>' : '<label class="btn">Restore a backup<input id="restorefile" type="file" accept=".json,application/json" hidden></label>') + '<button type="button" class="btn primary" data-act="next">' + (S.step === STEPS.length - 1 ? 'Show my jobs' : 'Continue') + '</button></div></div>';
  }

  /* ---------- frame ---------- */
  function render(keep) {
    const y = window.scrollY, el = document.activeElement, active = el && el.id, pos = el && el.selectionStart;
    const onboarding = !P.done;
    $('#onboard').hidden = !onboarding; $('#app').hidden = onboarding;
    document.body.classList.toggle('onboarding', onboarding);
    if (onboarding) { $('#onboard').innerHTML = onboardingHtml(); document.body.classList.remove('locked'); }
    else {
      $('#onboard').innerHTML = '';
      renderChrome(); renderToolbar();
      const page = S.tab === 'cv' || S.tab === 'settings';
      $('#workspace').hidden = page; $('#page').hidden = !page;
      if (page) { $('#page').innerHTML = pageHtml(); $('#detailPane').classList.remove('open'); document.body.classList.remove('locked'); }
      else {
        $('#page').innerHTML = '';
        renderList();
        if (wide() && !S.selected) { const first = $('#list .row'); if (first) { S.selected = first.dataset.id; first.setAttribute('aria-current', 'true'); } }
        renderDetail();
      }
    }
    if (active && document.getElementById(active) && keep) { const f = document.getElementById(active); f.focus(); try { f.setSelectionRange(pos, pos); } catch (e) { /* not a text field */ } }
    if (keep) window.scrollTo(0, y);
  }
  function go(tab, section) {
    S.tab = tab; S.section = section || S.section; S.selected = null; S.open = ''; S.chips = {}; S.limit = 40; S.adding = false; S.field = '';
    build(); render(); window.scrollTo(0, 0);
    if (section) { const d = $('[data-section="' + section + '"]'); if (d) d.scrollIntoView(); }
    if (needsRefresh && ['roles', 'internships', 'network'].includes(tab)) { needsRefresh = false; refresh(); }
  }
  function closeDetail() { S.open = ''; if (!wide()) S.selected = null; renderDetail(); renderChrome(); renderList(); }

  function useCvText(text, name) {
    if (!text || text.trim().length < 80) { toast('That text is too short to read.'); return; }
    const found = JC.skillsIn(text), facts = JC.cvFacts(text);
    P.skills = [...new Set(found)]; P.cvName = name;
    P.about = { headline: facts.headline || P.about.headline, university: facts.university || P.about.university, degree: facts.degree || P.about.degree, achievements: facts.achievements.length ? facts.achievements : P.about.achievements };
    save(); build();
    toast(found.length ? 'Found ' + found.length + ' skills. Check them below.' : 'No known skills found. Add them by tapping.');
    render(true);
  }
  function addApplication(title, company, url) {
    U.apps.push({ id: 'a' + Date.now(), title, company, url: safeUrl(url), status: 'Applied', date: today(), updated: today(), notes: '' });
    saveU();
  }
  const currentApp = () => S.selected && S.selected.startsWith('app:') ? U.apps.find(a => 'app:' + a.id === S.selected) : (BY.get(S.selected) ? appFor(BY.get(S.selected).job) : null);
  function schedule() { if (window.Native && window.Native.schedule) window.Native.schedule(P.done && (P.notify || P.emailDigest || P.mailTracking) ? (+P.checkHours || 12) : 0); }

  const actions = {
    next() {
      if (S.step === 1 && !P.titles.length) { toast('Add at least one job title or keyword.'); return; }
      if (S.step === 1 && !P.wantJobs && !P.wantInternships) { toast('Tick Jobs, Internships or both.'); return; }
      if (S.step === 2 && !P.countries.length && !P.remote) { toast('Pick a country or Remote.'); return; }
      if (S.step === 3 && !hasCv() && !S.skippedCv) { S.skippedCv = true; toast('Please add your CV: it writes your messages. Tap Continue again to skip.'); return; }
      if (S.step === STEPS.length - 1) { P.done = true; save(); S.tab = P.wantJobs ? 'roles' : 'internships'; build(); render(); window.scrollTo(0, 0); schedule(); refresh(); return; }
      S.step++;
      if (S.step === 5 && !P.followed.length && !P.backendUrl) { actions.popular(); P.autoFollowed = true; save(); }
      render(); window.scrollTo(0, 0);
    },
    prev() { S.step--; render(); window.scrollTo(0, 0); },
    popular() { P.followed = [...new Set(P.followed.concat(popularKeys()))]; P.autoFollowed = false; save(); needsRefresh = true; build(); render(true); },
    unfollow() { P.followed = []; P.autoFollowed = false; save(); needsRefresh = true; build(); render(true); },
    refresh() { needsRefresh = false; refresh(); },
    theme() { const dark = document.documentElement.getAttribute('data-theme') ? document.documentElement.getAttribute('data-theme') === 'dark' : window.matchMedia('(prefers-color-scheme:dark)').matches; P.theme = dark ? 'light' : 'dark'; save(); applyTheme(); },
    more() { S.limit += 40; renderList(); },
    clear() { S.chips = {}; S.field = ''; S.exp = ''; S.sal = ''; S.q = ''; $('#q').value = ''; renderToolbar(); renderList(); },
    back: closeDetail,
    applied() { const j = BY.get(S.selected).job; addApplication(j.t, j.c, j.u); toast('Moved to Applied.'); closeDetail(); },
    dropapp() { const a = currentApp(); U.apps = U.apps.filter(o => o !== a); saveU(); toast('Removed from Applied.'); closeDetail(); },
    hide() { U.hidden[S.selected] = 1; saveU(); toast('Hidden. The Hidden filter brings it back.'); closeDetail(); },
    unhide() { delete U.hidden[S.selected]; saveU(); toast('Restored.'); closeDetail(); },
    save() { const x = BY.get(S.selected); if (U.saved[x.id]) delete U.saved[x.id]; else U.saved[x.id] = x.job; saveU(); renderDetail(); renderList(); },
    hideco() { const c = BY.get(S.selected).job.c; if (!P.hiddenCompanies.includes(c)) P.hiddenCompanies.push(c); save(); build(); toast(c + ' is hidden. Undo it in Settings > Employers.'); closeDetail(); },
    copydraft() { copy($('#draftText').value, 'Message copied.'); },
    exporttrack() {
      const rows = [['Company', 'Role', 'Status', 'Follow up', 'Notes', 'Link']];
      Object.entries(U.track).forEach(([id, t]) => rows.push([t.company || '', t.title || '', t.status || '', t.followup || '', t.notes || '', id]));
      // a cell that starts like a formula is quoted so a spreadsheet shows it as text
      copy(rows.map(r => r.map(v => '"' + String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"').join(',')).join('\r\n'), 'Tracker copied (' + (rows.length - 1) + ' rows).');
    },
    addapp() { S.adding = true; renderList(); },
    canceladd() { S.adding = false; renderList(); },
    saveapp() {
      const title = $('#adTitle').value.trim(), company = $('#adCompany').value.trim();
      if (!title || !company) { toast('Add a title and a company.'); return; }
      addApplication(title, company, $('#adUrl').value.trim()); S.adding = false; renderChrome(); renderList();
    },
    async addco() {
      const s = JC.detectSource($('#newco').value.trim());
      if (!s) { toast('That address is not from a careers system the app can read.'); return; }
      const key = JC.sourceKey(s);
      if (SOURCES.concat(P.custom).some(x => JC.sourceKey(x) === key)) { if (!P.followed.includes(key)) P.followed.push(key); save(); toast('Already in the list, now followed.'); build(); render(true); return; }
      toast('Checking...');
      try {
        const jobs = await JC.readSource(s);
        if (!jobs.length) { toast('That page has no open jobs right now, so it was not added.'); return; }
        s.name = jobs[0].c; P.custom.push(s); save(); needsRefresh = true; toast('Added ' + s.name + ' (' + jobs.length + ' jobs).'); render(true);
      } catch (e) { toast('Could not read that page (' + e.message + ').'); }
    },
    readcv() { useCvText($('#cvtext').value, 'pasted text'); },
    checkmail() { checkMail(false); },
    async mailconnect() {
      const user = $('#mailUser').value.trim(), pass = $('#mailPass').value.replace(/\s+/g, ''), provider = $('#mailProvider').value;
      if (!window.Native || !window.Native.mailConnect) { toast('Email works in the Android app.'); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user) || pass.length < 8) { toast('Enter your address and the app password.'); return; }
      toast('Signing in...');
      try { await JC.nativeCall('mailConnect', JSON.stringify({ user, provider }), pass); P.mailTracking = true; save(); render(true); checkMail(false); }
      catch (e) { toast('Could not sign in: ' + e.message); }
    },
    mailforget() { window.Native.mailForget(); P.mailTracking = false; P.emailDigest = false; save(); schedule(); toast('Disconnected and the password erased.'); render(true); },
    async forgetpeople() { PEOPLE = []; CONN = new Map(); await JC.saveConnections([]); build(); toast('Connections removed.'); render(true); },
    async testserver() {
      if (!P.backendUrl) { toast('Enter an address first.'); return; }
      try { const m = await JC.loadManifest(P.backendUrl); toast('Works: ' + m.total + ' jobs from ' + m.companies.length + ' sources.'); needsRefresh = true; }
      catch (e) { toast('Not working: ' + e.message); }
    },
    export() { download('jobcompass-backup.json', JC.backup(P, U)); },
    reset() {
      if (!S.confirmReset) { S.confirmReset = true; toast('Tap "Erase everything" again to confirm.'); setTimeout(() => { S.confirmReset = false; }, 4000); return; }
      if (window.Native && window.Native.mailForget) { window.Native.mailForget(); window.Native.schedule(0); }
      PEOPLE = []; CONN = new Map(); JC.saveConnections([]); localStorage.clear();
      P = JC.defaultProfile(); U = JC.loadUser(); JOBS = []; FRESH = new Set(); meta = { time: 0, note: '' }; JC.saveCache({ jobs: [], meta, fresh: [] });
      Object.assign(S, { step: 0, tab: 'roles', selected: null, open: '', confirmReset: false }); applyTheme(); build(); render();
    }
  };

  document.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.url) openUrl(d.url);
    else if (d.act) actions[d.act]();
    else if (d.openSection) go('settings', d.openSection);
    else if (d.id) select(d.id);
    else if (d.tab) go(d.tab);
    else if (d.tile) { go(d.tile === 'due' ? 'network' : 'roles'); if (d.tile !== 'due') { S.scope = 'matches'; S.chips[d.tile] = true; render(); } }
    else if (d.scope) { S.scope = d.scope; S.limit = 40; renderChrome(); renderToolbar(); renderList(); }
    else if (d.chip) { S.chips[d.chip] = !S.chips[d.chip]; S.limit = 40; renderToolbar(); renderList(); }
    else if (d.draft != null) { S.draft = +d.draft; renderDetail(); }
    else if (d.appstatus) { const a = currentApp(); if (a) { a.status = d.appstatus; a.updated = today(); saveU(); renderDetail(); renderList(); } }
    else if (d.trk) { const x = BY.get(S.selected); U.track[x.id] = Object.assign({}, U.track[x.id], { status: d.trk, title: x.job.t, company: x.job.c }); saveU(); renderDetail(); renderChrome(); renderList(); }
    else if (d.skill) { const i = P.skills.indexOf(d.skill); if (i >= 0) P.skills.splice(i, 1); else P.skills.push(d.skill); save(); t.setAttribute('aria-pressed', i < 0); build(); }
    else if (d.accent) { P.accent = d.accent; P.accentChosen = true; save(); applyTheme(); $$('.swatch').forEach(b => b.setAttribute('aria-pressed', b.dataset.accent === d.accent)); }
    else if (d.delco != null) { P.custom.splice(+d.delco, 1); save(); needsRefresh = true; render(true); }
    else if (d.unhideco != null) { P.hiddenCompanies = P.hiddenCompanies.filter(c => c !== d.unhideco); save(); build(); render(true); }
  });

  document.addEventListener('input', e => {
    const t = e.target, d = t.dataset;
    if (t.id === 'q') { S.q = t.value; S.limit = 40; if (['cv', 'settings'].includes(S.tab)) go('roles'); else renderList(); }
    else if (t.id === 'companyQ') { S.companyQ = t.value; $('#companyList').innerHTML = companyRows(); }
    else if (t.id === 'countryQ') { S.countryQ = t.value; const box = document.createElement('div'); box.innerHTML = SECTIONS.places(); $('#countryList').innerHTML = box.querySelector('#countryList').innerHTML; }
    else if (t.id === 'draftText') { $('#draftCount').textContent = t.value.length + ' characters'; }
    else if (d.field) {
      const k = d.field;
      if (['titles', 'languages', 'exclude'].includes(k)) P[k] = splitList(t.value);
      else if (k === 'years' && !t.value.trim()) P[k] = '';
      else if (k === 'years' || k === 'maxAgeDays') { P[k] = Math.max(0, Math.min(k === 'years' ? 45 : 60, Math.round(+t.value || 0))); if (k === 'years') P.yearsSet = true; }
      else if (k === 'backendUrl') { P[k] = JC.cleanBackendUrl(t.value); P.serverRemoved = !P[k]; }
      else if (k === 'checkHours') { P[k] = +t.value; schedule(); }
      else P[k] = t.value.trim();
      save();
      if (['backendUrl', 'adzunaId', 'adzunaKey', 'titles'].includes(k)) needsRefresh = true;
      if (k === 'theme') applyTheme();
    }
    else if (d.about) { P.about[d.about] = d.about === 'achievements' ? t.value.split('\n').map(x => x.trim()).filter(Boolean) : t.value.trim(); save(); }
    else if (d.appnote) { const a = U.apps.find(x => x.id === d.appnote); if (a) { a.notes = t.value; saveU(); } }
    else if (d.trkfield) { const x = BY.get(S.selected); U.track[x.id] = Object.assign({}, U.track[x.id], { [d.trkfield]: t.value, title: x.job.t, company: x.job.c }); saveU(); renderChrome(); }
  });

  document.addEventListener('change', e => {
    const t = e.target, d = t.dataset;
    if (d.filter) { S[d.filter] = t.value; S.limit = 40; renderList(); }
    else if (d.toggle) {
      if (d.toggle === 'emailDigest' && t.checked && !JC.mailAvailable()) { t.checked = false; toast('Connect your email first.'); return; }
      P[d.toggle] = t.checked; save();
      if (d.toggle === 'remote') needsRefresh = true;
      if (d.toggle === 'logos') build();
      if (['notify', 'emailDigest', 'mailTracking'].includes(d.toggle)) { if (d.toggle === 'notify' && t.checked && window.Native && window.Native.askNotify) window.Native.askNotify(); schedule(); }
    }
    else if (d.country) { const i = P.countries.indexOf(d.country); if (t.checked && i < 0) P.countries.push(d.country); else if (!t.checked && i >= 0) P.countries.splice(i, 1); save(); needsRefresh = true; }
    else if (d.follow) { P.autoFollowed = false; const i = P.followed.indexOf(d.follow);if (t.checked && i < 0) P.followed.push(d.follow); else if (!t.checked && i >= 0) P.followed.splice(i, 1); save(); needsRefresh = true; const n = $('#followCount'); if (n) n.textContent = P.followed.length + ' followed'; }
    else if (t.id === 'cvfile' && t.files[0]) {
      const f = t.files[0];
      (/\.docx$/i.test(f.name) || /wordprocessingml/.test(f.type) ? f.arrayBuffer().then(JC.docxText) : f.text()).then(text => useCvText(text, f.name)).catch(err => toast('Could not read the file: ' + err.message));
    }
    else if (t.id === 'connfile' && t.files[0]) {
      t.files[0].text().then(async text => {
        const list = JC.parseConnections(text);
        if (!list.length) throw new Error('The file has no connections in it.');
        PEOPLE = list; CONN = JC.indexConnections(list);
        const stored = await JC.saveConnections(list);
        build(); toast(list.length + ' connections added' + (stored ? '.' : ' for now; the phone could not store them.')); render(true);
      }).catch(err => toast(err.message));
    }
    else if (t.id === 'restorefile' && t.files[0]) {
      t.files[0].text().then(text => { const r = JC.restore(text); P = r.profile; U = r.user; P.done = true; save(); saveU(); applyTheme(); toast('Backup restored.'); go('roles'); refresh(); }).catch(err => toast('Could not restore: ' + err.message));
    }
  });
  document.addEventListener('toggle', e => { if (e.target.dataset && e.target.dataset.section && e.target.open) S.section = e.target.dataset.section; }, true);
  window.addEventListener('resize', () => { clearTimeout(S.resize); S.resize = setTimeout(() => { if (P.done && !['cv', 'settings'].includes(S.tab)) renderDetail(); }, 200); });

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !P.done || S.busy) return;
    U = JC.loadUser();   // the background check may have added jobs or application updates
    const cache = await JC.loadCache();
    if (cache && cache.meta && cache.meta.time > meta.time) { JOBS = cache.jobs || []; meta = cache.meta; FRESH = new Set(cache.fresh || []); }
    build(); if (!S.open) render(true);
    if (Date.now() - meta.time > 6 * 3600000) refresh();
  });

  /* the Android back button: returns true when the app handled it */
  window.__back = function () {
    if (S.open && !wide()) { closeDetail(); return true; }
    if (!P.done && S.step) { actions.prev(); return true; }
    if (P.done && S.tab !== 'roles') { go('roles'); return true; }
    return false;
  };

  /* ---------- start ---------- */
  async function start() {
    const get = f => fetch('data/' + f).then(r => r.json());
    let adopted = false;
    try {
      const [countries, skills, sources, config, sectors] = await Promise.all([get('countries.json'), get('skills.json'), get('sources.json'), get('config.json').catch(() => ({})), get('sectors.json').catch(() => ({}))]);
      JC.init(countries, skills);
      JC.setSectors(sectors, sources.sources);
      SOURCES = sources.sources;
      DOMAINS = new Map(SOURCES.filter(s => s.domain).map(s => [s.name, s.domain]));
      // the built-in job server also reaches setups made before there was one, unless the person removed it
      if (!P.backendUrl && config.backendUrl && !P.serverRemoved) { P.backendUrl = config.backendUrl; adopted = P.done; save(); }
    } catch (e) { $('#onboard').hidden = false; $('#onboard').innerHTML = '<div class="onboard"><h1>The app could not start</h1><p class="desc">' + esc(e.message) + '</p></div>'; return; }
    applyTheme();
    // setups made before this was recorded: exactly the starter mix means the app chose it
    if (P.autoFollowed == null) { const starter = popularKeys(); P.autoFollowed = P.followed.length === starter.length && starter.every(k => P.followed.includes(k)); save(); }
    PEOPLE = await JC.loadConnections();CONN = JC.indexConnections(PEOPLE);
    const cache = await JC.loadCache();
    if (cache) { JOBS = cache.jobs || []; meta = cache.meta || meta; FRESH = new Set(cache.fresh || []); }
    build(); render(); schedule();
    if (P.done && (adopted || Date.now() - meta.time > 6 * 3600000)) refresh();
  }
  start();
})();
