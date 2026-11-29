/* People: the person's own LinkedIn connections file, search links, and message drafts written from their CV. */
(function (global) {
  'use strict';
  const JC = global.JC = global.JC || {};

  /* ---------- LinkedIn connections export (Connections.csv) ---------- */
  JC.parseCsv = function (text) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    const s = String(text || '').replace(/^﻿/, '');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quoted) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
      else if (c === '"' && cell === '') quoted = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  };
  /* keeps name, company, position and profile link; email addresses are deliberately not kept */
  JC.parseConnections = function (text) {
    const rows = JC.parseCsv(text);
    const h = rows.findIndex(r => r.some(c => c.trim() === 'First Name') && r.some(c => c.trim() === 'Company'));
    if (h < 0) throw new Error('That is not a LinkedIn Connections.csv file.');
    const col = name => rows[h].findIndex(c => c.trim() === name);
    const f = col('First Name'), l = col('Last Name'), u = col('URL'), c = col('Company'), p = col('Position');
    return rows.slice(h + 1).map(r => ({
      n: ((r[f] || '') + ' ' + (r[l] || '')).trim(), c: (r[c] || '').trim(), p: (r[p] || '').trim(),
      u: /^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(r[u] || '') ? r[u].trim() : ''
    })).filter(x => x.n && x.c);
  };
  JC.indexConnections = function (list) {
    const map = new Map();
    for (const person of list) { const k = JC.companyKey(person.c); if (!k) continue; if (!map.has(k)) map.set(k, []); map.get(k).push(person); }
    return map;
  };
  const atCache = new WeakMap();
  JC.connectionsAt = function (map, company) {
    const key = JC.companyKey(company);
    if (!key || !map || !map.size) return [];
    let cache = atCache.get(map); if (!cache) atCache.set(map, cache = new Map());
    if (!cache.has(key)) {
      const out = [];
      // "Amazon" also finds people at "Amazon Web Services", but "Meta" does not find "Metals Ltd"
      for (const [k, people] of map) if (k === key || k.startsWith(key + ' ')) out.push(...people);
      cache.set(key, out);
    }
    return cache.get(key);
  };

  /* ---------- search links ---------- */
  const FAMILIES = [
    [/data|analyst|analytics|scientist|\bbi\b/i, 'data', ['Head of Data', 'Analytics Manager'], ['data analyst', 'data scientist']],
    [/engineer|developer|software|devops|\bsre\b|programmer/i, 'engineering', ['Engineering Manager', 'Head of Engineering'], ['software engineer', 'developer']],
    [/product (manager|owner|lead|analyst|marketing)?\b|\bapm\b/i, 'product', ['Head of Product', 'Product Director'], ['product manager']],
    [/design|\bux\b|\bui\b/i, 'design', ['Design Manager', 'Head of Design'], ['product designer']],
    [/market|growth|brand|content|seo|crm|communications/i, 'marketing', ['Head of Marketing', 'Marketing Director'], ['marketing manager']],
    [/sales|account (executive|manager)|business development|partnership|commercial|category/i, 'sales and commercial', ['Head of Sales', 'Commercial Director'], ['account manager', 'business development']],
    [/financ|account(ant|ing)|audit|tax|treasury|risk|invest/i, 'finance', ['Finance Manager', 'Finance Director'], ['financial analyst', 'accountant']],
    [/\bhr\b|people|talent|recruit/i, 'people', ['Head of People', 'HR Director'], ['HR business partner']],
    [/nurs|clinical|health|care|medical|pharma|therap/i, 'clinical', ['Ward Manager', 'Clinical Lead'], ['registered nurse', 'healthcare']],
    [/chef|cook|kitchen|hotel|restaurant|barista|hospitality|housekeep/i, 'hospitality', ['General Manager', 'Head Chef'], ['supervisor', 'team member']],
    [/store|retail|cashier|shop/i, 'retail', ['Store Manager', 'Area Manager'], ['sales assistant', 'supervisor']],
    [/driver|warehouse|forklift|picker|courier/i, 'transport and warehouse', ['Operations Manager', 'Depot Manager'], ['driver', 'warehouse operative']],
    [/electrician|plumb|carpent|welder|mechanic|technician/i, 'the trades team', ['Site Manager', 'Service Manager'], ['technician', 'engineer']],
    [/teach|education|lecturer|tutor/i, 'education', ['Head Teacher', 'Head of Department'], ['teacher']],
    [/legal|counsel|solicitor|lawyer|compliance/i, 'legal', ['General Counsel', 'Head of Legal'], ['legal counsel']],
    [/support|customer|success|service/i, 'customer', ['Head of Customer Success', 'Support Manager'], ['customer success']],
    [/operation|supply|logistic|project|programme|program|strategy|consult/i, 'operations and strategy', ['Head of Operations', 'Operations Director'], ['operations manager', 'strategy']]
  ];
  JC.roleFamily = function (title) {
    const human = FAMILIES.filter(f => ['clinical', 'education', 'hospitality', 'retail', 'transport and warehouse', 'the trades team'].includes(f[1]));
    for (const [rx, name, leaders, peers] of human.concat(FAMILIES)) if (rx.test(title || '')) return { name, leaders, peers };
    return { name: 'this team', leaders: ['Manager', 'Director'], peers: ['team lead'] };
  };
  const li = (words, network) => 'https://www.linkedin.com/search/results/people/?keywords=' + encodeURIComponent(words) + '&origin=GLOBAL_SEARCH_HEADER' + (network ? '&network=' + encodeURIComponent(JSON.stringify([network])) : '');
  JC.peopleSearches = function (job, profile) {
    const co = String(job.c || '').replace(/&/g, ' ').replace(/\s+/g, ' ').trim(), fam = JC.roleFamily(job.t), intern = JC.isInternship(job.t);
    const uni = (profile.about && profile.about.university) || '';
    const groups = [
      { title: 'Recruiters', why: intern ? 'Early-careers recruiters usually run internship hiring.' : 'Talent teams decide who is shortlisted.', links: [['Recruiter', li(co + ' recruiter')], ['Talent acquisition', li(co + ' talent acquisition')], [intern ? 'Early careers' : 'Talent partner', li(co + (intern ? ' early careers' : ' talent partner'))]] },
      { title: 'Likely hiring managers', why: 'Leaders in ' + fam.name + ', who probably own this hire.', links: fam.leaders.map(t => [t, li(co + ' "' + t + '"')]) },
      { title: 'Future teammates', why: 'Peers often reply more than executives.', links: fam.peers.map(t => [t, li(co + ' "' + t + '"')]) }
    ];
    if (uni) groups.push({ title: 'From your university', why: 'A shared school is the easiest opening.', links: [['Alumni there', li(co + ' "' + uni + '"')]] });
    groups.push({ title: 'Your network', why: 'People you know, or who know someone you know.', links: [['My connections', li(co, 'F')], ['Friends of friends', li(co, 'S')]] });
    if (intern) groups.push({ title: 'Joined as interns or graduates', why: 'They know how to get through the programme.', links: [['Graduates', li(co + ' graduate')], ['Former interns', li(co + ' intern')]] });
    groups.push({ title: 'Without a LinkedIn login', why: 'The same search on Google.', links: [['On Google', 'https://www.google.com/search?q=' + encodeURIComponent('site:linkedin.com/in "' + co + '" ' + fam.peers[0])]] });
    return groups;
  };

  /* ---------- what the CV says ---------- */
  const ROLE_WORD = /\b(manager|engineer|developer|analyst|designer|consultant|nurse|teacher|lecturer|accountant|officer|specialist|coordinator|assistant|associate|lead|head|director|intern|researcher|scientist|technician|executive|administrator|advisor|solicitor|chef|driver|electrician|student|graduate)\b/i;
  const ACTION = /^(achieved|built|created|cut|delivered|designed|developed|doubled|drove|grew|improved|increased|launched|led|managed|negotiated|owned|raised|ran|reduced|saved|scaled|set|shipped|trained|tripled|won|wrote|automated|analysed|analyzed|introduced|lifted|oversaw|organised|organized|mentored|supported|handled|implemented|coordinated|taught|produced|streamlined|boosted|generated|secured|spearheaded)\b/i;
  JC.cvFacts = function (text) {
    const lines = String(text || '').split(/[\r\n]+/).map(l => l.replace(/^[\s•▪●*\-–>]+/, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const sentences = lines.flatMap(l => l.length > 220 ? l.split(/(?<=[.;])\s+/) : [l]);
    const scored = sentences.filter(l => l.length >= 30 && l.length <= 220 && !/@|https?:|linkedin\.com/i.test(l))
      .map((l, i) => ({ l: l.replace(/[.;]+$/, ''), i, s: (ACTION.test(l) ? 3 : 0) + (/\d+\s?%|[$£€]\s?\d|\b\d{2,}\b|\b\d+x\b/.test(l) ? 3 : 0) }))
      .filter(x => x.s >= 3).sort((a, b) => b.s - a.s || a.i - b.i);
    const university = (lines.join('\n').match(/((?:[A-Z][A-Za-z&'.]+ )*(?:University|College|Institute|Business School|School of [A-Z][a-z]+)(?: (?:of|for|College)(?: [A-Z][A-Za-z&'.]+){1,3})?(?: Business School)?)/) || [])[1] || '';
    const degree = (String(text).match(/\b(MBA|MSc|M\.Sc|BSc|B\.Sc|MEng|BEng|B\.Tech|M\.Tech|PhD|LLB|LLM|BBA|MA|BA)\b/) || [])[1] || '';
    const headline = lines.slice(0, 25).find(l => l.length <= 90 && ROLE_WORD.test(l) && !/@|university|college|school/i.test(l) && !/[.]$/.test(l)) || '';
    return { headline: headline.replace(/\s*\(?(19|20)\d\d\b.*$/, '').replace(/[,|–-]\s*$/, '').trim(), university: university.trim(), degree, achievements: scored.slice(0, 6).map(x => x.l) };
  };

  /* the achievement that best fits this job: shares the most skills with it */
  JC.bestAchievement = function (job, achievements) {
    const want = new Set(job.sk || []);
    let best = '', score = -1;
    (achievements || []).forEach((a, i) => {
      const s = JC.skillsIn(a).filter(x => want.has(x)).length * 10 - i;
      if (s > score) { score = s; best = a; }
    });
    return best;
  };
  const asSentence = a => {
    if (!a) return '';
    const t = a.replace(/[.;\s]+$/, '');
    if (/^i\b/i.test(t)) return t + '. ';
    return ACTION.test(t) ? 'I ' + t[0].toLowerCase() + t.slice(1) + '. ' : 'One example from my background: ' + t + '. ';
  };

  // mid-sentence casing: "data analysis" but still "Python", "SQL", "Google Cloud"
  const PLAIN = /^(Marketing|Growth|Sales|Strategy|Operations|Consulting|Accounting|Recruiting|Procurement|Events|Negotiation|Leadership|Communication|Administration|Teaching|Legal|Tax|Payroll|Sustainability|Statistics|Security|Testing|Research)$/;
  const casual = l => PLAIN.test(l) || (/^[A-Z][a-z]/.test(l) && / [a-z]/.test(l)) ? l[0].toLowerCase() + l.slice(1) : l;

  /* Drafts for one job. Nothing is sent: the person copies, edits and sends it themselves. */
  JC.drafts = function (job, profile, connection) {
    const about = profile.about || {}, name = profile.name || '', bye = name ? '\n\nThank you,\n' + name : '\n\nThank you';
    const proof = asSentence(JC.bestAchievement(job, about.achievements));
    const skills = (job.sk || []).filter(s => (profile.skills || []).includes(s)).slice(0, 3).map(s => casual(JC.skillLabel(s)));
    const strengths = skills.length ? 'My skills include ' + skills.join(', ').replace(/, ([^,]*)$/, ' and $1') + '. ' : '';
    const me = about.headline ? about.headline : '';
    const intro = me ? 'Most recently: ' + me + '. ' : '';
    const school = about.university ? [about.degree, about.university].filter(Boolean).join(' at ') : '';
    const short = (text, max) => text.length <= max ? text : text.slice(0, max - 3).replace(/\s+\S*$/, '') + '...';
    const list = [];
    if (connection) list.push({ id: 'known', label: 'Ask ' + connection.n.split(' ')[0], text: 'Hi ' + connection.n.split(' ')[0] + ', hope you are well. I saw that ' + job.c + ' is hiring a ' + job.t + ' and I would like to apply. ' + strengths + 'Would you be comfortable telling me about the team, or referring me if you think I fit?' + bye });
    list.push(
      { id: 'note', label: 'Connection note', limit: 300, text: short('Hi [Name], I am interested in the ' + job.t + ' role at ' + job.c + '. ' + (me ? 'My background: ' + me + '. ' : strengths) + 'I would value connecting.', 300) },
      { id: 'recruiter', label: 'To a recruiter', text: 'Hi [Name], I am applying for the ' + job.t + ' role at ' + job.c + '. ' + intro + proof + strengths + 'Could you tell me whether my profile fits what you are looking for?' + bye },
      { id: 'manager', label: 'To the hiring manager', text: 'Hi [Name], I am applying for the ' + job.t + ' role in your team. ' + proof + strengths + 'I would welcome ten minutes to hear what you need most from this hire.' + bye },
      { id: 'referral', label: 'Ask for a referral', text: 'Hi [Name], ' + job.c + ' has a ' + job.t + ' opening (' + job.u + ') and I think I am a good fit. ' + proof + 'Would you be comfortable referring me, or pointing me to the hiring manager? I can send my CV.' + bye });
    if (school) list.push({ id: 'alumni', label: 'Fellow student or graduate', text: 'Hi [Name], we share a school (' + school + '). I saw that ' + job.c + ' is hiring a ' + job.t + ' and would love to hear about your experience there. Would you have 15 minutes for a chat?' + bye });
    list.push({ id: 'followup', label: 'Follow up', text: 'Hi [Name], a quick follow-up on my message about the ' + job.t + ' role. I know you are busy, so even a short reply or a pointer to the right person would help.' + bye });
    return list;
  };

})(typeof window !== 'undefined' ? window : globalThis);
