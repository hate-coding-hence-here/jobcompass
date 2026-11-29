/* JobCompass core: tagging, matching, filtering and CV reading. No network, no DOM. Runs on the phone only. */
(function (global) {
  'use strict';
  const JC = global.JC = global.JC || {};

  /* ---------- shared dictionaries (same files the backend uses) ---------- */
  let GEO = null, SKILLS = [], nameTerms = [], cityTerms = [];
  const geoCache = new Map();
  const escRx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  JC.init = function (countries, skills) {
    GEO = countries;
    const terms = kind => countries.countries
      .flatMap(c => c[kind].map(t => ({ t, code: c.code, rx: new RegExp('(?<![\\p{L}])' + escRx(t) + '(?![\\p{L}])', 'giu') })))
      .sort((a, b) => b.t.length - a.t.length);
    nameTerms = terms('names'); cityTerms = terms('cities');
    SKILLS = skills.skills.map(s => ({ id: s[0], label: s[1], rx: new RegExp(s[2], 'i') }));
    geoCache.clear();
  };
  JC.countries = () => GEO.countries.map(c => ({ code: c.code, name: c.name }));
  JC.countryName = code => code === 'REMOTE' ? 'Remote' : ((GEO.countries.find(c => c.code === code) || {}).name || code);
  JC.skills = () => SKILLS.map(s => ({ id: s.id, label: s.label }));
  JC.skillLabel = id => (SKILLS.find(s => s.id === id) || {}).label || id;

  function findTerms(text, list) {
    const found = [];
    for (const t of list) { t.rx.lastIndex = 0; if (t.rx.test(text)) { found.push(t.code); text = text.replace(t.rx, ' '); } }
    return found;
  }
  JC.countryCodes = function (location) {
    if (!location) return [];
    if (geoCache.has(location)) return geoCache.get(location);
    const codes = [];
    for (const place of location.split(/\s*[;|/+]\s*|\s+or\s+| - or /)) {
      if (!place.trim()) continue;
      let hit = findTerms(place, nameTerms);
      const m = !hit.length && place.match(/,\s*([A-Za-z]{2})\b/);
      if (m) { const a = m[1].toLowerCase(); if (GEO.caProvinces.includes(a)) hit = ['CA']; else if (GEO.usStates.includes(a)) hit = ['US']; }
      if (!hit.length) hit = findTerms(place, cityTerms);
      codes.push(...hit);
    }
    const out = [...new Set(codes)];
    geoCache.set(location, out);
    return out;
  };

  /* ---------- text ---------- */
  JC.plainText = function (html) {
    if (!html) return '';
    const decode = s => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' '; }
      return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '-', mdash: '-', bull: ' ', hellip: '...' })[e.toLowerCase()] || ' ';
    });
    let t = decode(String(html));
    t = t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<\/(p|li|h\d|div)>|<br\s*\/?>/gi, '. ').replace(/<[^>]+>/g, ' ');
    return decode(t).replace(/\s+/g, ' ').replace(/(\.\s*){2,}/g, '. ').trim();
  };

  const FIELD = /field[- ](based|sales|role|marketing)|door[- ]to[- ]door|on the road|territory (sales|manager)|driving licen[cs]e (is )?(required|essential)|travel (of )?([5-9]0|100)\s?%/i;
  const YEARS = /(?<!\d)(\d{1,2})\s*(\+|plus)?\s*(?:-|to|–)?\s*(\d{1,2})?\s*\+?\s*years?(?:\s+of)?[^.]{0,60}?experience/i;
  const LANG = /(?:fluent|fluency|native|proficien(?:t|cy)|business[- ]level)\s+(?:in\s+|level\s+)?(french|german|spanish|italian|dutch|portuguese|arabic|mandarin|chinese|japanese|korean|polish|swedish|hebrew|turkish)|\b(french|german|spanish|italian|dutch|portuguese|arabic|mandarin|japanese|korean|polish|swedish|hebrew|turkish)[- ]speak(?:ing|er)/gi;
  const VISA_NO = /(unable|not able|cannot|can.t|do not|does not|will not|won.t)\s+(to\s+)?(offer|provide|support)\s+[^.]{0,30}(visa|sponsorship)|without (the need for )?(visa )?sponsorship|no visa sponsorship/i;
  const VISA_YES = /visa sponsorship (is )?(available|offered|provided)|we (offer|provide|support)\s+[^.]{0,20}visa sponsorship|relocation and visa/i;

  JC.skillsIn = text => SKILLS.filter(s => s.rx.test(text || '')).map(s => s.id);

  /* Builds a job record from raw fields (used when the app reads a careers feed itself). */
  JC.makeJob = function (o) {
    if (!o.title || !o.url || !/^https?:\/\//i.test(o.url)) return null;
    const location = String(o.location || '').replace(/\s+/g, ' ').trim();
    const desc = o.description || '';
    const job = {
      t: String(o.title).replace(/\s+/g, ' ').trim(), c: o.company, l: location,
      cc: o.countries && o.countries.filter(Boolean).length ? o.countries.filter(Boolean) : JC.countryCodes(location),
      r: o.remote || /\bremote\b|work from home|\banywhere\b|distributed/i.test(location) ? 1 : 0,
      u: o.url, d: o.date || '', sk: JC.skillsIn(o.title + '. ' + desc)
    };
    if (o.salary) job.s = o.salary;
    if (desc) {
      const m = desc.match(YEARS); if (m && +m[1] <= 20) job.y = +m[1];
      if (FIELD.test(desc)) job.f = 1;
      const langs = [...new Set([...desc.matchAll(LANG)].map(x => (x[1] || x[2]).toLowerCase()))];
      if (langs.length) job.lg = langs;
      if (VISA_NO.test(desc)) job.v = 0; else if (VISA_YES.test(desc)) job.v = 1;
      job.sn = desc.length > 420 ? desc.slice(0, 420).trim() + '...' : desc;
    }
    if (FIELD.test(job.t)) job.f = 1;
    return job;
  };

  /* ---------- matching ---------- */
  const SENIORITY = new Set(['senior', 'sr', 'junior', 'jr', 'lead', 'principal', 'staff', 'head', 'chief', 'vp', 'director', 'associate', 'graduate', 'entry', 'level', 'intern', 'internship', 'trainee', 'i', 'ii', 'iii', 'of', 'the', 'and', 'for', 'in', 'a']);
  const SYN = { mgr: 'manager', dev: 'developer', swe: 'software engineer', eng: 'engineer', hr: 'human resources', sde: 'software developer', developer: 'engineer', programmer: 'engineer', rn: 'registered nurse', gp: 'doctor', physician: 'doctor', 'e-commerce': 'ecommerce' };
  function stem(w) {
    if (w === 'marketing') return w;   // "market owner" and "stock market" are not marketing jobs
    let x = w;
    for (;;) { const y = x.length > 4 ? x.replace(/(ments?|ings?|ers?|ors?|s|e)$/, '') : x; if (y === x || y.length < 3) return x; x = y; }
  }
  JC.tokens = function (title) {
    // "nursery nurse" is childcare, not nursing, so it is kept as its own word
    return String(title || '').toLowerCase().replace(/e-commerce/g, 'ecommerce').replace(/nursery nurse/g, 'nurseryworker').split(/[^a-z0-9+#]+/).filter(Boolean)
      .flatMap(w => (SYN[w] || w).split(' ')).filter(w => !SENIORITY.has(w)).map(w => stem(SYN[w] || w));
  };
  // "head of product" is a leadership job in product, not any job with "product" in it
  const LEADERSHIP_WANTED = /\b(head|director|vp|vice president|chief)\b/i;
  const LEADERSHIP_JOB = /\b(head|director|vp|vice president|chief|lead|cpo|cmo|cto|cfo|coo)\b/i;
  // "product marketing", "product design" and the like are other professions than product management
  const OTHER_AFTER_PRODUCT = new Set(['marketing', 'design', 'designer', 'support', 'engineer', 'engineering', 'analyst', 'specialist', 'counsel', 'security', 'compliance', 'hiring'].map(stem));

  /* Related: the same subject in a comparable kind of role ("product owner" for "product manager"), never just a shared
     word. For a profession ("nurse", "driver", "teacher") the profession itself is the subject. */
  const ROLE_KINDS = [
    [/^(manager|owner)$/, /\b(managers?|management|owner|lead|head|director|vp|vice president|chief|cpo|strategy|strategist)\b/i],
    [/^(engineer|developer|architect)$/, /\b(engineers?|engineering|developers?|architect|programmer|swe|sde)\b/i],
    [/^(analyst|scientist)$/, /\b(analysts?|analytics|analysis|scientist)\b/i],
    // consulting is its own kind of work: a "strategy manager" is not a "strategy consultant"
    [/^(consultant|consulting)$/, /\b(consultants?|consulting|advis[oe]r|advisory)\b/i],
    [/^(assistant|officer|specialist|executive|coordinator|advisor|adviser|representative|administrator)$/, /\b(assistant|officer|specialist|executive|coordinator|consultant|advis[oe]r|representative|administrator|managers?)\b/i]
  ];
  const NOT_PRODUCT_WORK = new Set(['design', 'designer', 'support', 'engineer', 'engineering', 'analyst', 'specialist', 'counsel', 'security', 'compliance', 'hiring'].map(stem));
  // "engineering manager, ads product" is a manager of something else who works on a product
  const OTHER_MANAGER = /\b(business development|engineering|account|sales|program|programme|project|relationship)\s+(manager|lead|director)\b/i;

  function isRelated(jobTitle, job, intern, wanted) {
    const words = String(wanted || '').toLowerCase().split(/[^a-z0-9+#]+/).filter(Boolean).flatMap(w => (SYN[w] || w).split(' ')).filter(w => !SENIORITY.has(w));
    if (!words.length) return false;
    const last = words[words.length - 1], kind = ROLE_KINDS.find(k => k[0].test(last));
    let subject = last, roleWords = null;
    if (kind) {
      if (words.length < 2) return false;
      subject = words[words.length - 2]; roleWords = kind[1];
    } else if (LEADERSHIP_WANTED.test(wanted)) roleWords = ROLE_KINDS[0][1];
    const at = job.indexOf(stem(subject));
    if (at < 0 || (subject === 'product' && NOT_PRODUCT_WORK.has(job[at + 1]))) return false;
    return intern || !roleWords || roleWords.test(jobTitle);
  }

  /* 0..1: how well a job title fits the titles the person wants: 0.6 and up is a match, 0.5 is related */
  JC.titleScore = function (jobTitle, wanted) {
    if (!wanted || !wanted.length) return 0.5;
    const job = JC.tokens(jobTitle), joined = ' ' + job.join(' ') + ' ';
    const intern = JC.isInternship(jobTitle);
    let best = 0;
    for (const w of wanted) {
      let t = JC.tokens(w);
      // interns are not managers: "marketing manager" also finds "marketing intern"
      if (intern && t.length > 1) t = t.filter(x => x !== stem('manager'));
      if (!t.length) continue;
      if (t.includes('product') && OTHER_MANAGER.test(jobTitle) && !OTHER_MANAGER.test(w) && !(t.length > 1 && joined.includes(' ' + t.join(' ') + ' '))) continue;
      const hits = t.filter(x => job.includes(x)).length;
      let s = 0;
      if (joined.includes(' ' + t.join(' ') + ' ')) s = 1;
      else if (hits === t.length) s = 0.9;
      else if (t.length > 1 && job.includes(t[t.length - 1]) && hits >= Math.ceil(t.length / 2) && t.length > 2) s = 0.65;
      else s = 0.4 * hits / t.length;
      const at = job.indexOf('product');
      if (t.includes('product') && at >= 0 && OTHER_AFTER_PRODUCT.has(job[at + 1]) && !t.includes(job[at + 1])) s = Math.min(s, 0.4);
      if (!intern && LEADERSHIP_WANTED.test(w) && !LEADERSHIP_JOB.test(jobTitle)) s = Math.min(s, 0.4);
      if (s < 0.6) s = isRelated(jobTitle, job, intern, w) ? 0.5 : Math.min(s, 0.4);
      best = Math.max(best, s);
    }
    return best;
  };

  /* Keywords such as "food vc" or "fmcg consulting": every idea in the entry has to be found.
     [what the person types, what to look for, 'industry' (title, employer or advert) or 'work' (title or employer only),
      split: the word names an industry only, so "fmcg marketing manager" means that title in that industry] */
  const IDEAS = [
    [/\b(fmcg|cpg|consumer goods|consumer products)\b/i, /\bfmcg\b|\bcpg\b|consumer goods|consumer products|packaged goods/i, 'industry', true],
    [/\b(food ?tech)\b/i, /food ?tech|\bfood\b|agri-?tech/i, 'industry', true],
    [/\b(food|f&b|beverages?|drinks?)\b/i, /\bfoods?\b|\bbeverages?\b|\bdrinks\b|grocery|nutrition|food ?tech|agri-?tech/i, 'industry'],
    [/\bfin ?tech\b/i, /fin ?tech|payments|neobank|financial technology/i, 'industry', true],
    [/\b(health ?tech|med ?tech)\b/i, /health ?tech|med ?tech|digital health/i, 'industry', true],
    [/\b(health|healthcare)\b/i, /\bhealth(care| ?tech)?\b|medical|clinical/i, 'industry'],
    [/\b(pharma|biotech|life sciences)\b/i, /pharma|biotech|life sciences/i, 'industry', true],
    [/\b(climate|clean ?tech|sustainability)\b/i, /climate|sustainab|clean ?tech|renewable|net zero|carbon/i, 'industry'],
    [/\benergy\b/i, /\benergy\b|renewables?|utilities/i, 'industry'],
    [/\b(crypto|web3|blockchain)\b/i, /crypto|web3|blockchain/i, 'industry', true],
    [/\b(ed ?tech)\b/i, /ed-?tech|\beducation\b/i, 'industry', true],
    [/\bsaas\b/i, /\bsaas\b|software/i, 'industry', true],
    [/\b(e-?commerce)\b/i, /e-?commerce|marketplace/i, 'industry'],
    [/\b(beauty|cosmetics)\b/i, /beauty|cosmetic|skincare/i, 'industry', true],
    [/\b(fashion|luxury|apparel)\b/i, /fashion|apparel|luxury/i, 'industry', true],
    [/\b(gaming|games)\b/i, /\bgam(es|ing)\b/i, 'industry', true],
    [/\b(media|entertainment|music)\b/i, /\bmedia\b|entertainment|streaming|\bmusic\b/i, 'industry'],
    [/\bretail\b/i, /\bretail/i, 'industry'],
    [/\b(ai|artificial intelligence)\b/i, /\bai\b|artificial intelligence|machine learning/i, 'industry'],
    [/\b(vc|venture capital|venture)\b/i, /venture capital|\bvc\b(?![- ]backed)|\bventure (partner|builder|investor|fund|capital)/i, 'work'],
    [/\b(private equity|pe)\b/i, /private equity/i, 'work'],
    [/\b(consulting|consultancy)\b/i, /consult|advisory/i, 'work'],
    [/\b(investing|investments?)\b/i, /invest/i, 'work']
  ];
  const ROLE_NOUN = /\b(manager|management|engineer|developer|officer|analyst|assistant|nurse|teacher|head|director|owner|lead|specialist|executive|intern|internship|designer|consultant|associate|coordinator|advisor|adviser|scientist|driver|chef|accountant|electrician|technician|technologist|worker|representative|administrator|partner|strategist|researcher|writer|editor|recruiter|buyer|planner|architect)s?\b/i;
  let SECTORS = {};
  JC.setSectors = (map, sources) => {
    SECTORS = Object.assign({}, map);
    for (const s of sources || []) if (s.field) SECTORS[s.name] = (SECTORS[s.name] ? SECTORS[s.name] + ', ' : '') + s.field;
  };

  function keywordScore(job, entry, ideas) {
    const strongText = job.t + ' | ' + (SECTORS[job.c] || '');
    let text = entry, weak = false;
    for (const [typed, find, kind] of ideas) {
      text = text.replace(typed, ' ');
      // a school called "... VC Primary" is not venture capital: the employer's name only counts for industries
      if (find.test(strongText) || (kind === 'industry' && find.test(job.c))) continue;
      if (kind === 'industry' && ideas.length > 1 && find.test(job.sn || '')) { weak = true; continue; }
      return 0;
    }
    const rest = text.toLowerCase().split(/[^a-z0-9+#]+/).filter(w => w.length > 1 && !['and', 'in', 'of', 'the', 'for', 'jobs', 'roles'].includes(w));
    if (!rest.every(w => (strongText + ' ' + (job.sn || '')).toLowerCase().includes(w))) return 0;
    return weak ? 0.5 : 1;
  }

  /* 0..1: how well a job fits everything the person typed, whether job titles or keywords */
  JC.fit = function (job, wanted) {
    if (!wanted || !wanted.length) return 0.5;
    let best = 0;
    for (const entry of wanted) {
      const ideas = IDEAS.filter(i => i[0].test(entry));
      // "food tech" also contains "food": the narrower idea is enough
      const used = ideas.filter(i => !(ideas.length > 1 && /\(food\|f&b/.test(i[0].source) && /food ?tech/i.test(entry)));
      let s;
      if (!used.length) s = JC.titleScore(job.t, [entry]);
      else if (!ROLE_NOUN.test(entry)) s = keywordScore(job, entry, used);
      else {
        const industry = used.filter(i => i[3]);
        if (!industry.length) s = JC.titleScore(job.t, [entry]);
        else {
          const role = industry.reduce((text, i) => text.replace(i[0], ' '), entry).trim();
          s = keywordScore(job, industry.map(i => entry.match(i[0])[0]).join(' '), industry) ? JC.titleScore(job.t, [role]) : 0;
        }
      }
      best = Math.max(best, s);
    }
    return best;
  };

  /* the field of work, read from the job title (the order matters: the first match wins) */
  const FIELDS = [
    ['Education', /\bteach|\blecturer|\bprofessor|\btutor|early years|nursery|\bschool\b|\bsen\b|curriculum|academic|headteacher|\bfaculty\b/i],
    ['Health and care', /\bnurs|\brn\b|\blpn\b|clinical|\bdoctor|physician|therap|pharmac|medical|patient|health|dental|care (assistant|worker|giver|coordinator)|caregiver|support worker|radiograph|paramedic|midwi|surg|phlebot|\bcna\b/i],
    ['Science and research', /scientist|research(er)?\b|laboratory|\blab\b|chemist|biolog|physicist|r&d/i],
    ['Technology', /software|developer|\bdevops\b|\bit\b|cyber|data engineer|machine learning|\bsre\b|cloud|network engineer|programmer|front[- ]?end|back[- ]?end|full[- ]?stack/i],
    ['Data and analytics', /\bdata\b|analytics|\bbi\b|statistic/i],
    ['Trades and engineering', /electrician|plumb|carpent|welder|mechanic|technician|hvac|engineer|construction|site manager|surveyor|installer|fitter|machinist|maintenance|snickare|betong/i],
    ['Transport and warehouse', /driver|courier|forklift|warehouse|picker|packer|logistic|supply chain|delivery|\bhgv\b|\bcdl\b|pilot|dispatch/i],
    ['Hospitality and food', /\bchef\b|\bcook|kitchen|barista|bartend|waiter|waitress|server\b|hotel|housekeep|restaurant|hospitality|catering|front desk|concierge/i],
    ['Retail', /store|retail|cashier|sales (assistant|associate)|shop |merchandiser|stock/i],
    ['Sales', /sales|account (executive|manager)|business development|partnership/i],
    ['Marketing and creative', /market|brand|content|\bseo\b|social media|design|creative|writer|editor|video|communications|growth/i],
    ['Finance and accounting', /financ|accountant|accounting|audit|\btax\b|payroll|treasury|underwrit|actuar|bank|invest|claims/i],
    ['People and HR', /\bhr\b|people|talent|recruit|human resources/i],
    ['Legal', /legal|counsel|solicitor|lawyer|attorney|paralegal|compliance/i],
    ['Customer service', /customer|support|call cent|help ?desk|reception/i],
    ['Security and public safety', /security (officer|guard)|police|firefighter|safety|loss prevention/i],
    ['Management and operations', /operations|project|program(me)?|manager|director|head of|strategy|consult|product/i],
    ['Administration', /admin|assistant|clerk|secretary|coordinator|data entry/i]
  ];
  JC.fieldNames = () => FIELDS.map(f => f[0]).concat('Other');
  const fieldCache = new Map();
  JC.fieldOf = function (title) {
    let f = fieldCache.get(title);
    if (!f) { f = (FIELDS.find(x => x[1].test(title || '')) || ['Other'])[0]; fieldCache.set(title, f); }
    return f;
  };

  /* What is known about visa sponsorship. sp = the employer is (1) or is not found (0) on the UK sponsor register;
     v = the advert says it does (1) or does not (0) sponsor. The advert's refusal wins. */
  JC.visa = function (job) {
    if (job.v === 0) return 'refused';
    if (job.sp === 1) return 'licensed';
    if (job.v === 1) return 'mentioned';
    return job.sp === 0 ? 'notfound' : 'unknown';
  };

  /* Lead score, out of 100: how good a lead this is, beyond how well the CV fits. */
  JC.leadScore = function (job, p, m, known, followed) {
    const why = [];
    const rel = known ? Math.min(40, 15 + 5 * Math.min(known, 5)) : 0;
    if (known) why.push('You know ' + known + (known > 1 ? ' people' : ' person') + ' there');
    const emp = followed ? 20 : 0;
    if (emp) why.push('A company you follow');
    let fit = 0, pen = 0;
    if (m.exp === 'Fits your experience') { fit = 15; why.push('Experience requirement matches yours'); }
    else if (m.exp === 'A stretch') { fit = 7; }
    else if (m.exp === 'Asks for more experience') { pen = 15; why.push('May be too senior'); }
    else if (m.exp) { pen = 10; why.push('May be too junior'); }   // no label: experience was not given
    const vs = JC.visa(job);
    const visa = vs === 'licensed' || vs === 'mentioned' ? 10 : vs === 'unknown' ? 5 : 0;
    if (vs === 'licensed') why.push('Holds a UK sponsor licence');
    if (vs === 'mentioned') why.push('Mentions visa sponsorship');
    const age = JC.daysOld(job.d);
    const rec = age == null ? 0 : age <= 7 ? 10 : age <= 14 ? 5 : 0;
    if (rec === 10) why.push('Posted in the last week');
    const place = (job.cc || []).some(c => (p.countries || []).includes(c)) || (p.remote && job.r) ? 5 : 0;
    const score = Math.max(0, Math.min(100, rel + emp + fit + visa + rec + place - pen));
    return { score, why, parts: [['Who you know', rel, 40], ['Followed company', emp, 20], ['Experience fit', fit, 15], ['Visa', visa, 10], ['Recency', rec, 10], ['Your places', place, 5]].filter(x => m.exp || x[0] !== 'Experience fit') };
  };

  JC.isInternship = title => /\bintern(ship)?s?\b|\bplacement\b|\btrainee\b|\bapprentice(ship)?\b|working student|\bco-?op\b|werkstudent|\bstage\b/i.test(title || '');

  JC.levelYears = function (title) {
    const t = String(title || '').toLowerCase();
    if (JC.isInternship(t)) return 0;
    if (/\b(vp|vice president|chief|c[etofm]o)\b/.test(t)) return 12;
    if (/\b(director|head of)\b/.test(t)) return 9;
    if (/\b(principal|staff|lead)\b/.test(t)) return 7;
    if (/\b(senior|sr\.?)\b/.test(t)) return 5;
    if (/\b(junior|jr\.?|graduate|entry[- ]level|assistant)\b/.test(t)) return 0;
    if (/\bmanager\b/.test(t)) return 4;
    return 2;
  };

  function experienceFit(job, years) {
    const need = job.y != null ? job.y : JC.levelYears(job.t);
    if (need > years + 3) return { score: 0.15, label: 'Asks for more experience', need };
    if (need > years + 1) return { score: 0.55, label: 'A stretch', need };
    if (years > need + 6) return { score: 0.5, label: 'You may be over-qualified', need };
    return { score: 1, label: 'Fits your experience', need };
  }

  // nothing is assumed: experience counts only once the person has entered it
  JC.hasYears = p => p.years !== '' && p.years != null && !isNaN(p.years);

  JC.score = function (job, p) {
    const title = JC.fit(job, p.titles);
    const mine = new Set(p.skills || []);
    const shared = (job.sk || []).filter(s => mine.has(s));
    const skill = !(job.sk || []).length ? 0.4 : Math.min(1, shared.length / Math.min(job.sk.length, 5));
    const exp = JC.hasYears(p) ? experienceFit(job, +p.years) : { score: 1, label: '', need: null };
    // a role far above the person's experience drops well down, however good the title looks
    const reach = exp.score < 0.3 ? 0.68 : exp.score < 0.6 ? 0.9 : 1;
    // only what the person has given is weighed: title, then CV skills, then experience
    const parts = [[0.6, title]].concat(mine.size ? [[0.25, skill]] : [], exp.label ? [[0.15, exp.score]] : []);
    const total = Math.round(100 * parts.reduce((sum, x) => sum + x[0] * x[1], 0) / parts.reduce((sum, x) => sum + x[0], 0) * reach);
    return { total, title, shared, missing: (job.sk || []).filter(s => !mine.has(s)), exp: exp.label, need: exp.need };
  };

  const daysOld = d => d ? Math.floor((Date.now() - new Date(d + 'T00:00:00').getTime()) / 86400000) : null;
  JC.daysOld = daysOld;

  // "Remote - TX", "Remote SC": remote, but only from that US state, which the country tagging does not see
  const US_REMOTE = /\b(?:[Rr]emote|REMOTE)\s*[-:(,]?\s*(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b/;

  /* Why a job is not shown, or '' when it passes the person's settings. */
  JC.rejectReason = function (job, p) {
    const where = new Set(p.countries || []);
    const state = !(job.cc || []).length && US_REMOTE.exec(job.l || '');
    if (state && where.size && !where.has('US') && !where.has(state[1])) return 'outside your places';
    // "Remote Nationwide" with no country is how US employers write remote within the US
    if (!(job.cc || []).length && where.size && !where.has('US') && /remote\W*nationwide/i.test(job.l || '')) return 'outside your places';
    const inCountry = (job.cc || []).some(c => where.has(c));
    const remoteOk = p.remote && job.r && (!(job.cc || []).length || inCountry || !where.size);
    if (where.size && !inCountry && !remoteOk) return 'outside your places';
    if (!where.size && !p.remote && job.r) return 'remote';
    const intern = JC.isInternship(job.t);
    if (intern && !p.wantInternships) return 'internship';
    if (!intern && !p.wantJobs) return 'not an internship';
    const hay = (job.t + ' ' + job.c + ' ' + (job.sn || '')).toLowerCase();
    for (const w of (p.exclude || [])) if (w && hay.includes(String(w).toLowerCase())) return 'excluded word: ' + w;
    if ((p.hiddenCompanies || []).includes(job.c)) return 'hidden company';
    if (p.deskOnly && job.f) return 'field role';
    const known = new Set(['english'].concat((p.languages || []).map(x => String(x).toLowerCase().trim())));
    if (known.has('chinese')) known.add('mandarin');
    if (known.has('mandarin')) known.add('chinese');
    const need = (job.lg || []).filter(l => !known.has(l));
    if (need.length) return 'needs ' + need.join(', ');
    if (p.needSponsorship && job.v === 0) return 'no visa sponsorship';
    const age = daysOld(job.d);
    if (age != null && age > (p.maxAgeDays || 45)) return 'old posting';
    return '';
  };

  /* all jobs that pass the filters, scored; isMatch marks the ones whose title fits */
  JC.rank = function (jobs, p) {
    const seen = new Set(), out = [];
    for (const job of jobs) {
      if (!job || seen.has(job.u)) continue;
      seen.add(job.u);
      if (JC.rejectReason(job, p)) continue;
      const m = JC.score(job, p);
      out.push({ job, m, isMatch: !(p.titles || []).length || m.title >= 0.6 });
    }
    return out.sort((a, b) => b.m.total - a.m.total || String(b.job.d).localeCompare(String(a.job.d)));
  };

  /* keeps one company from filling the whole first screen */
  JC.spread = function (list) {
    const count = new Map();
    return list.map((x, i) => { const n = count.get(x.job.c) || 0; count.set(x.job.c, n + 1); return { x, key: x.m.total - n * 6, i }; })
      .sort((a, b) => b.key - a.key || a.i - b.i).map(o => o.x);
  };

  /* ---------- CV reading ---------- */
  async function inflateRaw(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  /* a .docx is a zip file; this pulls the text out of word/document.xml */
  JC.docxText = async function (buffer) {
    const b = new Uint8Array(buffer), v = new DataView(buffer);
    let end = -1;
    for (let i = b.length - 22; i >= 0 && i > b.length - 70000; i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error('That does not look like a Word file.');
    let off = v.getUint32(end + 16, true);
    const count = v.getUint16(end + 10, true);
    for (let n = 0; n < count; n++) {
      const method = v.getUint16(off + 10, true), size = v.getUint32(off + 20, true);
      const nameLen = v.getUint16(off + 28, true), extra = v.getUint16(off + 30, true), comment = v.getUint16(off + 32, true), local = v.getUint32(off + 42, true);
      const name = new TextDecoder().decode(b.subarray(off + 46, off + 46 + nameLen));
      if (name === 'word/document.xml') {
        const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
        const data = b.subarray(start, start + size);
        const xml = new TextDecoder().decode(method === 8 ? await inflateRaw(data) : data);
        return xml.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '')
          .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
      }
      off += 46 + nameLen + extra + comment;
    }
    throw new Error('No text found in that Word file.');
  };

})(typeof window !== 'undefined' ? window : globalThis);
