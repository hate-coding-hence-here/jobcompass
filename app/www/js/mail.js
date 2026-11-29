/* Reading application emails: decoding a raw message, working out what it says, and updating the applications list.
   Everything runs on the phone. */
(function (global) {
  'use strict';
  const JC = global.JC = global.JC || {};

  /* ---------- decoding (the phone hands over the raw message, one character per byte) ---------- */
  const toBytes = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
  function decodeText(binary, charset) {
    try { return new TextDecoder((charset || 'utf-8').toLowerCase()).decode(toBytes(binary)); }
    catch (e) { return new TextDecoder('utf-8').decode(toBytes(binary)); }
  }
  const unQp = s => s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)));
  function unB64(s) { try { return atob(s.replace(/[^A-Za-z0-9+/]/g, '').replace(/^((?:.{4})*).{1}$/, '$1')); } catch (e) { return ''; } }
  function decodeWords(value) {
    return String(value || '').replace(/(=\?[^?]+\?[BbQq]\?[^?]*\?=)\s+(?==\?)/g, '$1')
      .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (m, charset, kind, data) =>
        decodeText(kind.toUpperCase() === 'B' ? unB64(data) : unQp(data.replace(/_/g, ' ')), charset));
  }
  function split(raw) {
    const m = /\r?\n\r?\n/.exec(raw);
    const head = m ? raw.slice(0, m.index) : raw, body = m ? raw.slice(m.index + m[0].length) : '';
    const headers = {};
    for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
      const i = line.indexOf(':');
      if (i > 0) { const k = line.slice(0, i).toLowerCase(); if (!(k in headers)) headers[k] = line.slice(i + 1).trim(); }
    }
    return { headers, body };
  }
  function walk(raw, out, depth) {
    if (depth > 6) return;
    const { headers, body } = split(raw);
    const type = headers['content-type'] || 'text/plain';
    const boundary = /boundary="?([^";]+)"?/i.exec(type);
    if (/^multipart\//i.test(type) && boundary) {
      for (const part of body.split('--' + boundary[1]).slice(1)) { if (part.startsWith('--')) break; walk(part.replace(/^\r?\n/, ''), out, depth + 1); }
      return;
    }
    if (!/^text\//i.test(type)) return;
    const enc = (headers['content-transfer-encoding'] || '').toLowerCase();
    const data = enc === 'base64' ? unB64(body) : enc === 'quoted-printable' ? unQp(body) : body;
    const charset = /charset="?([^";\s]+)"?/i.exec(type);
    out[/^text\/html/i.test(type) ? 'html' : 'plain'] += decodeText(data, charset && charset[1]) + ' ';
  }
  JC.parseMail = function (raw) {
    const { headers } = split(raw);
    const out = { plain: '', html: '' };
    walk(raw, out, 0);
    let text = out.plain.replace(/\s+/g, ' ').trim();
    if (text.length < 600 && out.html) text = (text + ' ' + JC.plainText(out.html)).trim();
    const when = new Date(headers.date || '');
    return {
      from: decodeWords(headers.from), subject: decodeWords(headers.subject).replace(/[​-‍﻿]/g, '').replace(/\s+/g, ' ').trim(),
      date: isNaN(when) ? '' : when.toISOString().slice(0, 10),
      text: text.replace(/[​-‍﻿]/g, ' ').replace(/\s+/g, ' ').slice(0, 4000)
    };
  };

  /* ---------- what does the email say? ---------- */
  const REJECT = /regret to inform|not (be )?(moving|progressing|proceeding) forward|will not be (moving|progressing|proceeding)|(won.?t|are not|aren.?t|not going to) be (moving|progressing|proceeding)|(won.?t|will not|not to|to not) (be )?(move|proceed|progress)(ing)? (forward )?with (your|this) (candidacy|application)|decision (to not|not to) (move|proceed|progress)( forward)?|(will not|won.?t|are not|aren.?t) (be )?(able|in a position) to (process|progress|take|consider) your (application|candidacy)|your [^.]{0,30}(results?|scores?|application|profile) (do|does|did) not meet [^.]{0,90}(criteria|requirements?|benchmark)|decided (not )?to (proceed|move forward|progress|continue) with (other|another|different)|pursue other candidates|other candidates (whose|who|that)|not (been )?successful on this occasion|unsuccessful|not been selected|position has been filled|no longer (being )?considered|unfortunately[^.]{0,90}(not (be )?(moving|progressing|proceeding|successful|selected)|unable to (offer|progress|proceed|move forward|take)|decided|other candidates|not able to (offer|progress|take))/i;
  const OFFER = /\b(pleased|delighted|happy|thrilled) to (offer|extend)|offer of employment|we would like to offer you|offer letter|formal offer/i;
  const TEST_DONE = /assessment (completion|completed|complete|received|submitted)|(completed|finished|submitted) (the |your |our )?(online )?(assessment|test)|thank you for completing|test (completed|submitted)/i;
  const TEST_GIVEN = /invit(e|ation)[^.]{0,60}(assessment|test|case study|hirevue|game|challenge)|(online|video|numerical|verbal|situational|psychometric) (assessment|test|reasoning|judg(e)?ment)|(complete|take|attempt) (the |your |an |our )?(online )?(assessment|test)|assessment (invitation|link)|\bhirevue\b|pymetrics/i;
  const INTERVIEW = /\binterview\b|invite you to (a |an )?(call|chat|conversation|screen|discussion|meeting)|schedule (a |an |your )?(call|chat|conversation)|phone screen|video (call|interview)|assessment (centre|center)|next (steps|stage|round) in (the|our) (process|recruitment|hiring|selection)/i;
  const APPLIED = /thank(s| you) for (your )?(applying|application|your interest)|we('ve| have) received your application|application (has been |was )?(received|submitted|sent)|your application (to|for|with|at|was|has been|is)|successfully (applied|submitted)|applied (to|for)/i;

  JC.mailStatus = function (subject, body) {
    const b = (body || '').slice(0, 1800), early = subject + '. ' + b.slice(0, 900);
    const subjApplied = /thank(s| you) for (your )?(applying|application)|received your (job )?application|application (confirmation|received|submitted|sent)|your application (to|for|with|at|was|has been)|applied (to|for)/i.test(subject);
    if (OFFER.test(subject + '. ' + b) || /\b(job )?offer\b/i.test(subject) && !REJECT.test(early)) return 'Offer';
    if (REJECT.test(early)) return 'Rejected';
    if (!/interview/i.test(subject)) {
      if (TEST_DONE.test(subject)) return 'Assessment completed';
      if (TEST_GIVEN.test(subject)) return 'Assessment given';
      if (!subjApplied && TEST_DONE.test(b.slice(0, 800))) return 'Assessment completed';
      if (!subjApplied && TEST_GIVEN.test(b.slice(0, 800))) return 'Assessment given';
    }
    if (/interview|next (steps|stage|round)/i.test(subject) || (!subjApplied && INTERVIEW.test(b.slice(0, 900)))) return 'Interviewing';
    if (subjApplied || APPLIED.test(early)) return 'Applied';
    return null;
  };

  /* ---------- which employer and role? ---------- */
  const ATS = /(greenhouse|greenhouse-mail|lever|ashbyhq|myworkday|workday|smartrecruiters|successfactors|icims|workablemail|workable|taleo|avature|jobvite|teamtailor|pinpointhq|oraclecloud)\./i;
  const VENDOR = /(hirevue|pymetrics|hackerrank|codility|testgorilla|shl|aon|modernhire|criteriacorp|harver|arctic-?shores|suited)\./i;
  const GENERIC = /^(careers?|recruit(ing|ment|ers?)?|talent|acquisition|jobs?|hiring|team|people|notifications?|applications?|no-?reply|donotreply|hr|system|via|at|the)$/i;
  const NOT_APPLICATION = /job alert|new jobs?|jobs? (for|in) you|recommended|newsletter|webinar|invitation to apply|apply now|password|verify your email|security code|receipt|invoice|order/i;

  function sender(from) {
    const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>/.exec(from || '');
    const addr = (m ? m[2] : (/[^\s<>]+@[^\s<>]+/.exec(from || '') || [''])[0]).toLowerCase();
    let name = m ? m[1].trim() : '';
    const domain = addr.replace(/^.*@/, '');
    const labels = domain.split('.').filter(Boolean);
    const n = labels.length >= 3 && /^(co|com|ac|org|gov|net)$/.test(labels[labels.length - 2]) ? 3 : 2;
    const base = labels.slice(-n).join('.');
    const local = addr.replace(/@.*$/, '');
    const words = name.toLowerCase().split(/[^\p{L}]+/u).filter(w => w.length >= 3 && !GENERIC.test(w));
    // a person's name ("Doe, Jane", or "Jane Doe" writing from jane.doe@) is never the employer
    const person = /^[^,]+,\s*[^,]+$/.test(name) || (words.length >= 2 && /^\p{Lu}[\p{L}'-]+(\s+\p{Lu}[\p{L}'-]+){1,2}$/u.test(name) && words.some(w => local.includes(w)));
    name = person ? '' : name.split(/\s+/).filter(w => !GENERIC.test(w.replace(/[^\p{L}-]/gu, ''))).join(' ').replace(/[|,.-]+$/, '').trim();
    return { name, addr, domain, base, person };
  }

  JC.companyKey = function (name) {
    return String(name || '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ')
      .replace(/\b(ltd|limited|inc|incorporated|llc|llp|plc|gmbh|ag|sa|bv|pvt|private|group|holdings|corporation|corp|company|co|technologies|uk|the)\b/g, ' ')
      .replace(/\s+/g, ' ').trim();
  };
  const titleKey = t => String(t || '').toLowerCase().replace(/\(id:?\s*\d+\)|\b(r|req|jr)[-_]?\d{4,}\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, '');
  JC.sameTitle = function (a, b) {
    const x = titleKey(a), y = titleKey(b);
    return !!x && !!y && (x === y || (x.length > 12 && y.length > 12 && (x.includes(y) || y.includes(x))));
  };

  function cleanTitle(t) {
    t = String(t || '').replace(/\s+/g, ' ').replace(/^(of|the)\s+/i, '').replace(/^\d{4,}\s*[-:|]\s*/, '')
      .replace(/\s*\(ID:?\s*\d+\)\s*$/i, '').replace(/\s*[-(]\s*\d{5,}\)?\s*$/, '').replace(/\s+(role|position)(\s+at\s+.{2,40})?$/i, '').replace(/^["'\s]+|["'.\s]+$/g, '');
    return t.length > 120 || /^\W*\d+\W*$/.test(t) || /^\d{1,2}[.)]\s/.test(t) ? '' : t;
  }

  /* Returns {company, title, status, date, subject} for an application email, otherwise null. */
  JC.applicationFrom = function (mail, knownCompanies) {
    const s = sender(mail.from), subject = mail.subject, body = mail.text;
    if (/jobalert|job-?alerts?@|jobalerts-noreply|noreply@indeed/i.test(mail.from) || NOT_APPLICATION.test(subject)) return null;
    if (/linkedin\.com$/.test(s.domain) && !/application/i.test(subject)) return null;
    const status = JC.mailStatus(subject, body);
    if (!status) return null;
    const jobish = /application|applying|applied|interview|candidacy|candidate|position|role|recruit|hiring|assessment|vacancy|internship|careers/i.test(subject + ' ' + body.slice(0, 600));
    const fromAts = ATS.test(s.domain + '.') || ATS.test(s.domain), fromVendor = VENDOR.test(s.domain);
    if (!jobish && !fromAts && !fromVendor) return null;

    // employer: a company the person knows about (followed, or already applied to), else the wording, else the sender
    const hay = ' ' + JC.companyKey(subject + ' ' + s.name + ' ' + s.base.split('.')[0]) + ' ';
    const head = ' ' + JC.companyKey(subject + ' ' + body.slice(0, 600)) + ' ';
    const known = (knownCompanies || []).map(c => ({ c, k: JC.companyKey(c) })).filter(x => x.k.length >= 3).sort((a, b) => b.k.length - a.k.length);
    let company = (known.find(x => hay.includes(' ' + x.k + ' ')) || known.find(x => x.k.length >= 5 && head.includes(' ' + x.k + ' ')) || {}).c || '';
    let m;
    if (!company && (m = /(?:applying|application|applied|interest)(?: in| to| for| at| with)(?: the)? ([A-Z][^.,:;!?|-]{1,40}?)(?: (?:role|position|job|team))?\s*[!.]?$/.exec(subject))) company = m[1];
    if (!company && (m = /^interview with (.{2,40}?)\s*$/i.exec(subject))) company = m[1];
    if (!company && !fromVendor && !fromAts) company = s.name;
    if (!company && fromAts) company = s.name || (s.addr.split('@')[0].match(/^(?!no-?reply|donotreply|careers|jobs|talent|recruit)[a-z]{3,}$/) || [''])[0];
    if (!company && s.person && !/(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|proton|aol)\./i.test(s.domain)) company = s.base.split('.')[0];
    if (!company && fromVendor && (m = /(?:submission to|interview with|assessment for) ([A-Z][^.!,]{1,40}?)[.!,]/.exec(body))) company = m[1];
    company = company.replace(/^the\s+/i, '').trim();
    if (!company || company.length < 2) return null;
    if (company === company.toLowerCase()) company = company.replace(/\b\p{L}/gu, c => c.toUpperCase());

    const patterns = [
      [body, /reaching out (?:to you )?(?:about|regarding|to|for) (?:the |our )([^!?]{6,100}?) (?:position|role)\b/i],
      [body, /received your application for the ([^!?]{6,100}?) (?:position|role)\b/i],
      [body, /interest in (?:our|the) ([^.!?]{6,100}?) (?:role|position)\b/i],
      [body, /thank you for applying (?:for|to) (?:the )?([^!]{6,100}?)(?: role| position| at [A-Z]|\.\s|$)/i],
      [body, /application (?:to|for) the (?:position(?: of)? )?([^!.]{6,100}?) (?:position|role|at )/i],
      [subject, /application (?:for|to)(?: the)? (?:\d{4,}\s*-\s*)?(.{6,100}?) (?:at|with|-|\|)\s/i],
      [body, /(?:job title|position|role|vacancy)\s*:\s*(.{5,80}?)(?=\s+(?:location|job id|requisition|reference|company|date)\b|[.|]|$)/i],
      [body, /(?:for|to) the ([^.;]{5,100}?) (?:role|position|vacancy)\b/i]
    ];
    let title = '';
    for (const [text, rx] of patterns) { const hit = rx.exec(text); if (hit) { title = cleanTitle(hit[1]); if (title && JC.companyKey(title) !== JC.companyKey(company)) break; title = ''; } }
    return { company, title, status, date: mail.date, subject: subject.slice(0, 120) };
  };

  /* ---------- updating the list ---------- */
  const RANK = { Applied: 1, 'Assessment given': 2, 'Assessment completed': 3, Interviewing: 4, Offer: 5, Rejected: 6, Withdrawn: 7 };
  /* events oldest first; changes apps in place and returns a short description of what changed */
  JC.mergeApplications = function (apps, events) {
    const changes = [];
    for (const ev of events) {
      const key = JC.companyKey(ev.company);
      const same = apps.filter(a => JC.companyKey(a.company) === key);
      let hit = ev.title ? same.find(a => JC.sameTitle(a.title, ev.title)) : null;
      if (!hit && ev.title) hit = same.find(a => !a.title);
      if (!hit && !ev.title) hit = same.filter(a => !/Rejected|Withdrawn/.test(a.status)).sort((a, b) => String(b.updated || b.date).localeCompare(String(a.updated || a.date)))[0] || same[0];
      if (!hit) {
        apps.push({ id: 'm' + Date.now() + Math.floor(Math.random() * 1e6), title: ev.title, company: ev.company, url: '', status: ev.status, date: ev.date, updated: ev.date, notes: '', source: 'email', evidence: ev.subject });
        changes.push(ev.company + ': ' + ev.status);
        continue;
      }
      if (!hit.title && ev.title) hit.title = ev.title;
      const newer = ev.date >= (hit.updated || hit.date || '');
      // a later, further-on or final message moves the status; an old or repeated confirmation never moves it back
      if (newer && RANK[ev.status] > RANK[hit.status]) { hit.status = ev.status; hit.updated = ev.date; hit.evidence = ev.subject; changes.push(hit.company + ': ' + ev.status); }
    }
    return changes;
  };

  /* Reads new application emails through the phone's mail connection. Returns what changed. */
  JC.syncMail = async function (user, knownCompanies, sinceDays) {
    if (!JC.mailAvailable()) throw new Error('Email is not connected.');
    const seen = new Set(user.mailSeen || []);
    const answer = JSON.parse(await JC.nativeCall('mailFetch', sinceDays || 60, [...seen].join(',')));
    const events = [];
    for (const m of answer.messages || []) {
      seen.add(m.uid);
      try { const ev = JC.applicationFrom(JC.parseMail(m.raw), knownCompanies.concat((user.apps || []).map(a => a.company))); if (ev) events.push(ev); } catch (e) { /* a message that cannot be read is skipped */ }
    }
    events.sort((a, b) => a.date.localeCompare(b.date));
    const changes = JC.mergeApplications(user.apps, events);
    user.mailSeen = [...seen].slice(-3000);
    return { changes, read: (answer.messages || []).length };
  };

  JC.mailAvailable = () => !!(global.Native && global.Native.mailAccount && global.Native.mailAccount());

})(typeof window !== 'undefined' ? window : globalThis);
