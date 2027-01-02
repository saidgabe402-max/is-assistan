// Answer engine: bank similarity + BM25 corpus retrieval + glossary concept expansion + negation handling.
// Works in browser (window.IS_DATA) and Node (module.exports) for testing.
(function (global) {
  'use strict';
  var STOP = new Set(('the a an and or of to in is are was were be been being which what who whom whose when where why how ' +
    'that this these those it its as at by for with from on into about between through during each other more most ' +
    'can could should would may might must shall will do does did done have has had having not no nor but if then than so such ' +
    'following below above all any both few many much own same only very just also ' +
    'define explain discuss describe compare differentiate distinguish list enumerate mention state outline identify illustrate analyse analyze evaluate justify elaborate clarify summarise summarize write give show using used use based following question questions answer answers example examples ' +
    'advantages disadvantages benefits drawbacks merits demerits').split(' '));
  var SYN = {
    db:['database'], database:['db'], oltp:['transaction','processing'], olap:['analytical','analysis'],
    er:['entity','relationship'], erd:['entity','relationship','diagram'], sdlc:['system','development','life','cycle'],
    ai:['artificial','intelligence'], lan:['local','area','network'], wan:['wide','area','network'],
    man:['metropolitan','area','network'], pan:['personal','area','network'], osi:['open','systems','interconnection'],
    tcp:['transmission','control','protocol'], ip:['internet','protocol'], sql:['structured','query','language'],
    pk:['primary','key'], fk:['foreign','key'], os:['operating','system'], it:['information','technology'],
    pc:['computer'], app:['application'], apps:['applications'], info:['information'],
    down:['failure','fail'], fails:['failure'], failure:['fail','down'], whole:['all','entire','complete'],
    several:['multiple','many'], multiple:['several','many'], raw:['unprocessed'], live:['operation','running'],
    bug:['error','defect'], bugs:['errors'], fix:['correct','repair'], store:['storage','save'],
    purpose:['goal','objective','aim'], main:['primary','major'], several2:['multiple'],
    worthwhile:['feasible','feasibility'], worthwhile2:['feasible'], specialist:['expert'],
    several3:['multiple'], short:['brief'], daily:['routine','everyday'], historical:['history','past'],
    trend:['trends','pattern'], trends:['trend'], duplicate:['duplicated','redundancy'],
    conflicting:['inconsistency','inconsistent'], split:['divided','parts'], several4:['multiple'],
    dss:['decision','support','system'], mis:['management','information','system'],
    eis:['executive','information','system'], ess:['executive','support','system'],
    tps:['transaction','processing','system'], erp:['enterprise','resource','planning'],
    crm:['customer','relationship','management'], scm:['supply','chain','management'],
    bi:['business','intelligence'], etl:['extract','transform','load'],
    kpi:['key','performance','indicator'], gdss:['group','decision','support'],
    cdss:['clinical','decision','support'], iis:['intelligent','information','system'],
    es:['expert','system'], kms:['knowledge','management'], oss:['operations','support'],
    mss:['management','support'], pcs:['process','control'], ecs:['enterprise','collaboration'],
    dbms:['database','management','system'], nic:['network','interface','card'],
    nat:['network','address','translation'], mac:['media','access','control'],
    vpn:['virtual','private','network'], udp:['user','datagram','protocol'],
    ml:['machine','learning'], nlp:['natural','language','processing'],
    advantages:['benefits','pros','merits'], disadvantages:['drawbacks','cons','limitations','demerits'],
    benefits:['advantages'], drawbacks:['disadvantages','limitations'],
    phases:['stages','steps'], stages:['phases','steps'], steps:['phases','stages'],
    types:['kinds','categories','classification'], kinds:['types','categories'],
    components:['parts','elements','structure'], elements:['components','parts'],
    characteristics:['features','properties','traits'], features:['characteristics'],
    functions:['roles','activities','tasks'], role:['function','importance'],
    importance:['role','significance','value'], objectives:['goals','aims'],
    organisation:['organization'], organization:['organisation'],
    manager:['management','decision','maker'], managers:['management'],
    company:['organization','business','firm'], business:['organization','company'],
    employee:['worker','staff','user'], customer:['client'],
    hospital:['clinic','healthcare','patient'], patient:['hospital','clinic'],
    bank:['banking','financial'], university:['college','education'],
    shop:['store','retail','supermarket'], store:['shop','retail']
  };
  function stem(w) {
    if (w.length > 5 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
    else if (w.length > 4 && w.endsWith('es') && !w.endsWith('ss')) w = w.slice(0, -2);
    else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
    if (w.length > 5 && w.endsWith('ly')) w = w.slice(0, -2);
    if (w.length > 6 && w.endsWith('ing')) w = w.slice(0, -3);
    else if (w.length > 5 && w.endsWith('ed')) w = w.slice(0, -2);
    if (w.length > 6 && w.endsWith('tion')) w = w.slice(0, -3);
    return w;
  }
  function tokens(text) {
    var raw = String(text || '').toLowerCase().replace(/[^a-z0-9+#/ ]+/g, ' ').split(/\s+/);
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var w = raw[i].replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
      if (!w || STOP.has(w)) continue;
      out.push(stem(w));
      if (SYN[w]) SYN[w].forEach(function (s) { out.push(stem(s)); });
    }
    return out;
  }
  function tfMap(toks) { var m = new Map(); toks.forEach(function (t) { m.set(t, (m.get(t) || 0) + 1); }); return m; }

  function buildIndex(data) {
    var docs = [];
    data.corpus.forEach(function (c, i) {
      docs.push({ kind: 'slide', ref: i, lecture: c.lecture, slide: c.slide, title: c.title,
        text: c.text, toks: tokens(c.title + ' ' + c.text) });
    });
    data.bank.forEach(function (q, i) {
      var all = [q.q].concat(q.paraphrases || []).join(' ');
      docs.push({ kind: 'bank', ref: i, lecture: q.lecture, slide: q.slide, title: q.q,
        text: q.q + ' ' + q.options.join(' ') + ' ' + q.explanation, toks: tokens(all) });
    });
    (data.essays || []).forEach(function (q, i) {
      var all = [q.q].concat(q.paraphrases || [], q.keywords || []).join(' ');
      docs.push({ kind: 'essay', ref: i, lecture: q.lecture, slide: q.slide, title: q.q,
        text: q.q + ' ' + (q.opening || ''), toks: tokens(all) });
    });
    (data.cards || []).forEach(function (c, i) {
      var all = c.term + ' ' + (c.related || []).join(' ');
      docs.push({ kind: 'card', ref: i, lecture: c.lecture, slide: c.slide, title: c.term,
        text: c.term + ' ' + c.definition, toks: tokens(all) });
    });
    // glossary concept expansion map: term tokens <-> definition tokens
    var concept = new Map();
    (data.glossary || []).forEach(function (g) {
      var tt = tokens(g.term), dt = tokens(g.definition);
      tt.forEach(function (t) {
        if (!concept.has(t)) concept.set(t, new Set());
        dt.forEach(function (d) { concept.get(t).add(d); });
        tt.forEach(function (o) { if (o !== t) concept.get(t).add(o); });
      });
    });
    var df = new Map(), totalLen = 0;
    docs.forEach(function (d) {
      d.tf = tfMap(d.toks); d.len = d.toks.length; totalLen += d.len;
      d.tf.forEach(function (_, t) { df.set(t, (df.get(t) || 0) + 1); });
    });
    var N = docs.length, avgLen = totalLen / N, idf = new Map();
    df.forEach(function (v, t) { idf.set(t, Math.log(1 + (N - v + 0.5) / (v + 0.5))); });
    (data.cards || []).forEach(function (c) {
      var tt = tokens(c.term), dt = tokens(c.definition + ' ' + (c.points || []).join(' '));
      tt.forEach(function (t) {
        if (!concept.has(t)) concept.set(t, new Set());
        dt.forEach(function (d) { concept.get(t).add(d); });
        tt.forEach(function (o) { if (o !== t) concept.get(t).add(o); });
      });
    });
    var gloss = (data.glossary || []).map(function (g) {
      return { term: g.term, termToks: new Set(tokens(g.term)), defToks: new Set(tokens(g.definition)) };
    }).concat((data.cards || []).map(function (c) {
      return { term: c.term, termToks: new Set(tokens(c.term)),
               defToks: new Set(tokens(c.definition + ' ' + (c.points || []).join(' '))) };
    }));
    return { docs: docs, idf: idf, avgLen: avgLen, concept: concept, data: data, gloss: gloss };
  }

  function expand(toks, idx, weight) {
    var m = new Map();
    toks.forEach(function (t) { m.set(t, (m.get(t) || 0) + 1); });
    toks.forEach(function (t) {
      var rel = idx.concept.get(t);
      if (rel) rel.forEach(function (r) { if (!m.has(r)) m.set(r, weight); });
    });
    return m;
  }
  function bm25(qmap, doc, idx) {
    var k1 = 1.4, b = 0.65, s = 0;
    qmap.forEach(function (qw, t) {
      var f = doc.tf.get(t); if (!f) return;
      var idf = idx.idf.get(t) || 0;
      s += qw * idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * doc.len / idx.avgLen));
    });
    return s;
  }
  function overlapScore(aToks, bSet, idx) {
    var s = 0, seen = new Set();
    aToks.forEach(function (t) {
      if (seen.has(t)) return; seen.add(t);
      if (bSet.has(t)) s += (idx.idf.get(t) || 1);
    });
    return s;
  }

  function answer(idx, question, options) {
    var negated = /\b(not|except|incorrect|false|least)\b/i.test(question);
    var qToks = tokens(question);
    var qMap = expand(qToks, idx, 0.35);
    // retrieve docs
    var scored = idx.docs.map(function (d) { return { doc: d, s: bm25(qMap, d, idx) }; })
      .filter(function (x) { return x.s > 0; }).sort(function (a, b) { return b.s - a.s; });
    var topSlides = scored.filter(function (x) { return x.doc.kind === 'slide'; }).slice(0, 6);
    var topBank = scored.filter(function (x) { return x.doc.kind === 'bank'; }).slice(0, 5);
    // evidence token pool from top slides (weighted) + bank explanations
    var evidence = new Map();
    topSlides.forEach(function (x, rank) {
      var w = x.s / (rank + 1);
      x.doc.tf.forEach(function (f, t) { evidence.set(t, (evidence.get(t) || 0) + w * Math.min(f, 3)); });
    });
    var maxEv = Math.max.apply(null, Array.from(evidence.values()).concat([1]));
    // bank vote: similar bank questions vote for the option matching their correct answer text
    var bankVote = options.map(function () { return 0; });
    var bestBank = null;
    topBank.forEach(function (x) {
      var bq = idx.data.bank[x.doc.ref];
      var correctToks = new Set(tokens(bq.options[bq.answer]));
      var bqSet = new Set(x.doc.toks);
      var qOv = 0; qToks.forEach(function (t) { if (bqSet.has(t)) qOv++; });
      var qRatio = qOv / Math.max(qToks.length, 1);
      var sim = x.s * (qRatio > 0.55 ? 1 : qRatio > 0.4 ? 0.45 : 0.12);
      options.forEach(function (opt, oi) {
        var oToks = tokens(opt);
        var ov = overlapScore(oToks, correctToks, idx);
        var denom = Math.sqrt(Math.max(oToks.length, 1) * Math.max(correctToks.size, 1));
        bankVote[oi] += sim * (ov / Math.max(denom, 1));
      });
      if (!bestBank || sim > bestBank.s) bestBank = { q: bq, s: sim };
    });
    var maxBank = Math.max.apply(null, bankVote.concat([0.0001]));
    // option support from evidence + question-option coherence
    var results = options.map(function (opt, oi) {
      var oToks = tokens(opt);
      var oMap = expand(oToks, idx, 0.3);
      var ev = 0; oMap.forEach(function (w, t) { ev += w * (evidence.get(t) || 0) / maxEv * (idx.idf.get(t) || 0.5); });
      ev = ev / Math.sqrt(Math.max(oToks.length, 1));
      var bank = bankVote[oi] / maxBank;
      var total = 0.55 * ev + 1.6 * bank;
      return { index: oi, option: opt, evidence: ev, bank: bank, total: total };
    });
    var maxEvOpt = Math.max.apply(null, results.map(function (r) { return r.evidence; }).concat([0.0001]));
    var qSet = new Set(qToks);
    results.forEach(function (r) {
      var evN = r.evidence / maxEvOpt;
      // glossary definition match: option is a term, question describes its definition
      var oSet = new Set(tokens(r.option));
      var glossScore = 0;
      idx.gloss.forEach(function (g) {
        var termOverlap = 0;
        g.termToks.forEach(function (t) { if (oSet.has(t)) termOverlap++; });
        if (termOverlap === 0) return;
        var termRatio = termOverlap / Math.max(g.termToks.size, 1);
        if (termRatio < 0.5) return;
        var defOv = overlapScore(qToks, g.defToks, idx);
        var defNorm = defOv / Math.sqrt(Math.max(qToks.length, 1));
        glossScore = Math.max(glossScore, termRatio * defNorm);
      });
      r.gloss = glossScore;
      // combined retrieval: docs matching question+option together
      var qoMap = expand(qToks.concat(tokens(r.option)), idx, 0.25);
      var comb = 0;
      topSlides.forEach(function (x) { comb = Math.max(comb, bm25(qoMap, x.doc, idx)); });
      r.comb = comb;
    });
    var maxGloss = Math.max.apply(null, results.map(function (r) { return r.gloss; }).concat([0.0001]));
    var maxComb = Math.max.apply(null, results.map(function (r) { return r.comb; }).concat([0.0001]));
    results.forEach(function (r) {
      var evN = r.evidence / maxEvOpt;
      var support = 0.9 * r.bank + 0.8 * (r.gloss / maxGloss) + 0.7 * (r.comb / maxComb) + 0.45 * evN;
      r.score = negated ? (0.9 * r.bank + 0.8 * (1 - r.gloss / maxGloss) + 0.45 * (1 - evN)) : support;
    });
    var ranked = results.slice().sort(function (a, b) { return b.score - a.score; });
    var best = ranked[0], second = ranked[1] || { score: 0 };
    var margin = best.score - second.score;
    var confidence = Math.max(0.05, Math.min(0.97, 0.35 + margin * 0.45 + (bestBank ? Math.min(bestBank.s / 40, 0.25) : 0)));
    // explanation: prefer matching bank question explanation if its correct option matches chosen
    var explanation = '', source = null;
    if (bestBank && best.bank > 0.3) {
      explanation = bestBank.q.explanation;
      source = { lecture: bestBank.q.lecture, slide: bestBank.q.slide };
    }
    var excerpt = '';
    if (topSlides.length) {
      var d0 = topSlides[0].doc;
      if (!source) source = { lecture: d0.lecture, slide: d0.slide };
      var lines = d0.text.split('\n').filter(function (l) { return l.trim().length > 15; });
      var qSet = new Set(qToks.concat(tokens(best.option)));
      lines.sort(function (a, b) {
        return overlapScore(tokens(b), qSet, idx) - overlapScore(tokens(a), qSet, idx);
      });
      excerpt = lines.slice(0, 2).join(' — ').slice(0, 320);
    }
    if (!explanation) explanation = 'الإجابة دي هي الأقرب لمحتوى المحاضرة في المصدر اللي تحت.';
    return { answerIndex: best.index, confidence: confidence, negated: negated,
      explanation: explanation, source: source, excerpt: excerpt,
      ranked: ranked.map(function (r) { return { index: r.index, score: Math.round(r.score * 100) / 100 }; }),
      matchedBank: bestBank ? bestBank.q.q : null };
  }

  // Extract exactly ONE MCQ (the first complete question: stem + >=3 options)
  // from OCR text, discarding everything around it: exam headers/footers,
  // university/course titles, instructions, question numbers, marks, other
  // questions, surrounding paragraphs, page numbers, URLs and UI chrome.
  // Returns {question, options, meta:{ignoredExtra, complete}}.
  function parseMCQ(text) {
    var clean = String(text || '').replace(/\r/g, '').replace(/ /g, ' ')
      .replace(/[©¢]\s*(?=[).:\]])/g, 'C')
      .replace(/\|\s*(?=[).:\]])/g, 'I')
      .replace(/[“”]/g, '"').replace(/[‘’]/g, "'");

    // Split inline options: "Which...? A) x B) y C) z D) w" on one line,
    // or a line that is only "B) y C) z D) w" continuing from the line above.
    var splitLines = [];
    clean.split('\n').forEach(function (line) {
      var re = /(^|\s)([A-Fa-f])\s*[).:\]]\s+/g, hits = [], m;
      while ((m = re.exec(line)) !== null) {
        hits.push({ idx: m[2].toUpperCase().charCodeAt(0) - 65,
                    start: m.index + m[1].length });
      }
      var seq = hits.length >= 2 && hits[0].idx <= 1 &&
        hits.every(function (h, i) { return i === 0 || h.idx === hits[i - 1].idx + 1; });
      if (!seq && hits.length === 1 && hits[0].idx === 0 && hits[0].start > 10 &&
          /\?/.test(line.slice(0, hits[0].start))) seq = true;
      if (seq) {
        var head = line.slice(0, hits[0].start).trim();
        if (head) splitLines.push(head);
        hits.forEach(function (h, i) {
          var seg = line.slice(h.start, i + 1 < hits.length ? hits[i + 1].start : line.length).trim();
          if (seg) splitLines.push(seg);
        });
      } else {
        splitLines.push(line);
      }
    });

    var lines = splitLines.map(function (l) {
      var t = l.replace(/\s+/g, ' ').trim();
      return { text: t, blank: !t };
    });

    function stripQNumber(l) {
      return l.replace(/^(?:question|q|mcq|item)\s*(?:no\.?|number|#)?\s*\d*\s*[).:\-–—]?\s+/i, '')
              .replace(/^\(?\d{1,3}\)?\s*[).:\-–—]\s+/, '')
              .replace(/^[•·\-–—*]\s+/, '').trim();
    }
    function startsQuestion(l) {
      var s = stripQNumber(l).toLowerCase();
      return /^(which|what|who|whom|whose|when|where|why|how|in which|to which|from which|by which|according to which)\b/.test(s) ||
        /^(is|are|was|were|do|does|did|can|could|should|would|will|has|have)\b[^.]*\?\s*$/.test(s);
    }
    function isTrivial(l) {
      return !l || /^[-_=~.·•\s]+$/.test(l) ||
        /^page\s*\d+(\s*(of|\/)\s*\d+)?$/i.test(l) ||
        /^\d+\s*\/\s*\d+$/.test(l) || /^[-–—]\s*\d+\s*[-–—]$/.test(l) ||
        /^\d{1,3}$/.test(l);
    }
    function isTitleLine(l) {
      var words = l.split(/\s+/).filter(Boolean);
      if (words.length < 2 || words.length > 9 || /[?.:;,]$/.test(l)) return false;
      var eligible = words.filter(function (w) { return /[A-Za-z]{3,}/.test(w); });
      if (eligible.length < 2) return false;
      var cap = eligible.filter(function (w) { return /^[A-Z]/.test(w); }).length;
      return cap >= Math.ceil(eligible.length * 0.7);
    }
    function isJunk(l) {
      var s = l.trim(), low = s.toLowerCase(), words = s.split(/\s+/).filter(Boolean);
      if (isTrivial(s)) return true;
      if ((s.match(/[A-Za-z]/g) || []).length < 2) return true;
      if (!/\?/.test(s) && /(https?:\/\/|www\.|\b[\w.+-]+@[\w-]+\.[\w.]+|\b[\w-]+\.(com|edu|org|net|io)\b)/i.test(s)) return true;
      if (/^(question|q|mcq)\s*(no\.?|number|#)?\s*\d*\s*([).:\-–—]|of\s*\d+|\/\s*\d+)?$/i.test(s)) return true;
      if (/^\(?\d+(?:\.\d+)?\s*(marks?|points?|pts?|degrees?)\)?\.?$/i.test(s)) return true;
      if (/^(total\s+)?(marks?|points?|score|grade|full mark)\s*[:\-]?\s*\d+/i.test(s)) return true;
      // Instructions (standalone; a topical stem like "Choose the correct
      // statement about..." is NOT matched and stays as the stem).
      if (/^(instructions?|directions?)\s*[:\-]?\s*$/i.test(s)) return true;
      if (/^(please\s+)?(choose|select|pick|mark|circle|tick)\s+(the\s+)?(correct|best|right|most appropriate)?\s*(answer|option|choice|one)\b(\s+(from|of|below|following|the following|the options below|the choices below))*\s*[:.]?$/i.test(s)) return true;
      if (/^(answer|attempt)\s+(all|the following|each|every)\b/i.test(s) && !/\?/.test(s)) return true;
      if (/^multiple[-\s]choice(\s+questions?)?\s*[:.]?$/i.test(s)) return true;
      if (/^true\s*(or|\/)\s*false(\s+questions?)?\s*[:.]?$/i.test(s)) return true;
      if (/^read\s+(the\s+)?(following|instructions?|questions?)\b/i.test(s) && !/\?/.test(s) && words.length <= 12) return true;
      if (/^note\s*[:\-]\s*(choose|select|answer|each|all|time|marks?|only)/i.test(s)) return true;
      if (/^(section|part)\s+([a-z]|\d+|one|two|three|four|five)\b[^?]*$/i.test(s) && words.length <= 8) return true;
      // Exam header / metadata lines.
      if (/^(time allowed|duration|exam time|date|day|semester|academic year|level|section|group|name|student name|student id|seat no\.?|code|course code|course|subject|instructor|examiner|signature|total time)\s*[:\-]/i.test(s)) return true;
      if (/\b(university|faculty|college|institute|academy|ministry of education)\b/i.test(s) &&
          !startsQuestion(s) && !/\?\s*$/.test(s) && words.length <= 9 &&
          (isTitleLine(s) || /^(faculty|department|college|school|institute)\b/i.test(s) ||
           /\b(university|college|institute|academy)\s*$/i.test(s))) return true;
      if (/^(department|school) of\b/i.test(s) && words.length <= 9 && !/\?/.test(s)) return true;
      if (/\b(mid-?term|final exam|final examination|quiz|exam paper|examination paper)\b/i.test(s) &&
          !startsQuestion(s) && !/\?/.test(s) && words.length <= 10) return true;
      if (/^[A-Za-z& ]+\(?[A-Z]{2,4}\s?\d{3}\)?\s*$/.test(s) && words.length <= 8 && !/\?/.test(s)) return true;
      if (/^[A-Z]{2,4}\s?\d{3}\s*$/.test(s)) return true;
      // Screenshot / UI chrome.
      if (/^(submit|next|previous|prev|back|save|finish( attempt)?|continue|cancel|home|dashboard|menu|search|log ?in|log ?out|sign in|profile|settings|notifications?|my courses?|grades?|calendar|help|close|moodle|google forms|microsoft forms|blackboard|canvas|good luck|best wishes|end of (the )?(exam|questions|test|quiz))\.?$/i.test(s)) return true;
      if (/^(submit|next|previous|finish attempt|save answers?|time left|time remaining|attempt|started on|completed on|state|status)\b/i.test(s) && words.length <= 6 && !/\?/.test(s)) return true;
      if (/^\d{1,2}:\d{2}\s*(am|pm)?$/i.test(s) || /^\d{1,3}%$/.test(s)) return true;
      if (/^(copyright|\(c\)\s*\d{4}|powered by|all rights reserved)/i.test(s)) return true;
      if (/\bpage\s*\d+\b/i.test(s) && words.length <= 8 && !/\?/.test(s)) return true;
      if (/^(answer saved|saved|draft saved|not yet answered|answered|flag question|clear my choice)\.?$/i.test(s)) return true;
      if (/[›»]/.test(s) && words.length <= 8 && !/\?/.test(s)) return true;
      return false;
    }
    function markerOf(l, expectedIdx) {
      var m = l.match(/^[\(\[\{]?\s*([A-Fa-f])\s*[).:\]\|]\s*(.+)$/);
      if (m) {
        var txt = m[2].trim();
        if (txt && !(startsQuestion(txt) && /\?\s*$/.test(txt) && txt.length > 40)) {
          return { idx: m[1].toUpperCase().charCodeAt(0) - 65, text: txt, kind: 'letter' };
        }
        return null;
      }
      m = l.match(/^[\(\[\{]?\s*([1-6])\s*[).:\]\-]\s*(.+)$/);
      if (m && !startsQuestion(m[2]) && !/\?\s*$/.test(m[2].trim())) {
        return { idx: parseInt(m[1], 10) - 1, text: m[2].trim(), kind: 'number' };
      }
      // OCR confusions, only where that letter is the expected next option.
      if (expectedIdx === 1 && (m = l.match(/^8\s*[).:\]]\s*(.+)$/))) return { idx: 1, text: m[1].trim(), kind: 'letter' };
      if (expectedIdx === 0 && (m = l.match(/^@\s*[).:\]]?\s*(.+)$/))) return { idx: 0, text: m[1].trim(), kind: 'letter' };
      if (expectedIdx === 3 && (m = l.match(/^0\s*[).:\]]\s*(.+)$/))) return { idx: 3, text: m[1].trim(), kind: 'letter' };
      // Bare marker with the punctuation lost by OCR: "B RAM" (never for A,
      // where "A database is..." would be a false positive).
      if (expectedIdx > 0 && (m = l.match(/^([A-F])\s+([A-Z0-9].{0,70})$/)) &&
          m[1].charCodeAt(0) - 65 === expectedIdx) {
        return { idx: expectedIdx, text: m[2].trim(), kind: 'letter' };
      }
      m = l.match(/^[•·\-–—*▪◦]\s+(.+)$/);
      if (m && !startsQuestion(m[1])) return { idx: expectedIdx, text: m[1].trim(), kind: 'bullet' };
      return null;
    }
    function cleanMarks(s) {
      return s.replace(/\s*[\(\[]\s*\d+(?:\.\d+)?\s*(marks?|points?|pts?)\s*[\)\]]/gi, '')
              .replace(/\s*[-–—]\s*\d+(?:\.\d+)?\s*(marks?|points?|pts?)\s*$/i, '')
              .replace(/\s+/g, ' ').trim();
    }
    function cleanOption(s) {
      var o = cleanMarks(s);
      o = o.replace(/(\s+(submit|next|previous|finish attempt))+$/i, '').trim();
      return o;
    }
    function cleanQuestion(q) {
      q = stripQNumber(q.replace(/\s+/g, ' ').trim());
      q = q.replace(/^(please\s+)?(choose|select|pick|mark|circle)\s+(the\s+)?(correct|best|right|most appropriate)?\s*(answer|option|choice|one)\b[^:?.]*[:.\-]\s*/i, '');
      q = q.replace(/^multiple[-\s]choice\s*[:.\-]\s*/i, '');
      q = cleanMarks(q);
      // Drop a trailing instruction after the actual question mark.
      var qm = q.lastIndexOf('?');
      if (qm > 0 && qm < q.length - 1 &&
          /\b(choose|select|pick|answer)\b/i.test(q.slice(qm + 1))) q = q.slice(0, qm + 1);
      q = q.replace(/\s*[-–—:]?\s*(choose|select|pick)\s+(the\s+)?(correct|best)?\s*(answer|option|choice|one)\s*[:.]?$/i, '').trim();
      // Long joined text: keep only the final question sentence.
      if (q.length > 260) {
        var re = /(?:^|[.!:]\s+)(which|what|who|whom|whose|when|where|why|how)\b/gi, mm, last = -1;
        while ((mm = re.exec(q)) !== null) last = mm.index + (mm[0].length - mm[1].length);
        if (last > 0) q = q.slice(last).trim();
      }
      return q;
    }
    function isNewQuestionLine(l) {
      if (/^(question|q|mcq)\s*(no\.?|#)?\s*\d+\b/i.test(l) &&
          (startsQuestion(l) || l.length > 25)) return true;
      if (/^\d{1,3}\s*[).:\-]\s+/.test(l) && (startsQuestion(l) || /\?\s*$/.test(l))) return true;
      return /^[A-Z]/.test(stripQNumber(l)) && startsQuestion(l) && /\?/.test(l) && l.length >= 25;
    }
    function nextMarkerWithin(from, expected, window) {
      for (var k = from; k < Math.min(lines.length, from + window); k++) {
        if (lines[k].blank || isJunk(lines[k].text)) continue;
        var mk = markerOf(lines[k].text, expected);
        if (mk && mk.idx === expected) return true;
        if (mk && mk.idx === 0) return false;
        if (isNewQuestionLine(lines[k].text)) return false;
      }
      return false;
    }
    // Collect the option block starting at line `start` (an "A" marker).
    // Junk lines between options are skipped so later options still land;
    // a new question / restarted A ends the block.
    function collectBlock(start) {
      var first = markerOf(lines[start].text, 0);
      if (!first || first.idx !== 0) return null;
      var options = [cleanOption(first.text)], used = [start], expected = 1;
      var contCount = 0;
      for (var j = start + 1; j < lines.length && expected <= 5; j++) {
        var l = lines[j].text;
        if (lines[j].blank || isJunk(l)) {
          if (!nextMarkerWithin(j + 1, expected, 6)) break;
          continue;
        }
        var mk = markerOf(l, expected);
        if (mk && mk.idx === expected) {
          options.push(cleanOption(mk.text)); used.push(j); expected++; contCount = 0; continue;
        }
        if (mk && mk.idx === expected + 1 && mk.kind !== 'bullet') {
          options.push(''); options.push(cleanOption(mk.text)); used.push(j);
          expected = mk.idx + 1; contCount = 0; continue;
        }
        if (mk) break; // restarted A or out-of-sequence: another question
        if (isNewQuestionLine(l)) break;
        var prev = options[options.length - 1];
        var hasNext = nextMarkerWithin(j + 1, expected, 6);
        var paragraphLike = l.length > 90 && /\.\s*$/.test(l) && !/[,;:\-–—]\s*$/.test(prev);
        var wrapLike = /^[a-z0-9]/.test(l) || /[,;:\-–—]\s*$/.test(prev) ||
          /\b(and|or|of|to|the|a|an|with|for|in|on|by|is|are)\s*$/i.test(prev) ||
          (l.split(/\s+/).length <= 7 && !/\.\s*$/.test(l));
        if (contCount < 3 && !paragraphLike && (hasNext || wrapLike)) {
          options[options.length - 1] = cleanOption(prev + ' ' + l);
          used.push(j); contCount++; continue;
        }
        if (hasNext) continue; // intervening paragraph/junk: drop it, keep hunting options
        break;
      }
      while (options.length && !options[options.length - 1]) options.pop();
      return { options: options, used: used };
    }
    // Stem = the lines immediately above the options, cut at any header,
    // instruction, title, blank line or preceding paragraph sentence.
    function extractStem(start) {
      var stemLines = [], used = [], i = start - 1, skipped = 0;
      while (i >= 0 && skipped < 3 && (lines[i].blank || isJunk(lines[i].text))) { i--; skipped++; }
      while (i >= 0 && stemLines.length < 4) {
        var l = lines[i].text;
        if (lines[i].blank || isJunk(l)) break;
        if (markerOf(l, 0)) break; // previous question's options
        var joined = stemLines.join(' ');
        // A question line above a *complete* stem is another question; above
        // a fragment ("each record in a table?") it is this stem's first line.
        if (stemLines.length && isNewQuestionLine(l) &&
            (startsQuestion(stemLines[0]) || !/\?/.test(joined))) break;
        if (stemLines.length && /[?:]\s*$/.test(joined) && /\.\s*$/.test(l) && !startsQuestion(l)) break;
        if (stemLines.length && isTitleLine(l)) break;
        // Paragraph + question on one line: keep only the question sentence.
        var piece = l, truncated = false;
        if (/\?/.test(l)) {
          var re = /(?:^|[.!:]\s+)(which|what|who|whom|whose|when|where|why|how)\b/gi, mm, last = -1;
          while ((mm = re.exec(l)) !== null) last = mm.index + (mm[0].length - mm[1].length);
          if (last > 20) { piece = l.slice(last); truncated = true; }
        }
        stemLines.unshift(piece); used.unshift(i);
        if (truncated || startsQuestion(l)) break;
        if (/^(consider|given|suppose|assume|read the following|the following)\b/i.test(stripQNumber(l))) break;
        if (/^(question|q|mcq)\s*(no\.?|#)?\s*\d+\b/i.test(l) || /^\d{1,3}\s*[).:\-]\s+/.test(l)) break;
        i--;
      }
      return { question: cleanQuestion(stemLines.join(' ')), used: used };
    }
    function stemLooksValid(q) {
      return q.length >= 12 && q.split(/\s+/).filter(Boolean).length >= 3 && !isTitleLine(q);
    }
    function finish(question, options, used) {
      var usedSet = {};
      used.forEach(function (i) { usedSet[i] = true; });
      var ignoredExtra = lines.some(function (ln, i) {
        return !usedSet[i] && !ln.blank && !isTrivial(ln.text);
      });
      return { question: question, options: options.slice(0, 6),
               meta: { ignoredExtra: ignoredExtra,
                       complete: options.filter(Boolean).length >= 3 } };
    }

    // First complete question wins; remember the first partial as fallback.
    var fallback = null;
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].blank || isJunk(lines[i].text)) continue;
      var mk = markerOf(lines[i].text, 0);
      if (!mk || mk.idx !== 0) continue;
      var block = collectBlock(i);
      if (!block || block.options.filter(Boolean).length < 2) continue;
      var stem = extractStem(i);
      if (!stemLooksValid(stem.question)) continue;
      var result = finish(stem.question, block.options, stem.used.concat(block.used));
      if (block.options.filter(Boolean).length >= 3) return result;
      if (!fallback) fallback = result;
    }
    if (fallback) return fallback;

    // No option markers at all: first question line + the short lines after it.
    var qIdx = -1;
    for (var a = 0; a < lines.length; a++) {
      if (lines[a].blank || isJunk(lines[a].text)) continue;
      if (startsQuestion(lines[a].text) && (/\?/.test(lines[a].text) || /:\s*$/.test(lines[a].text))) { qIdx = a; break; }
    }
    if (qIdx >= 0) {
      var opts = [], usedIdx = [qIdx];
      for (var b = qIdx + 1; b < lines.length && opts.length < 6; b++) {
        var lt = lines[b].text;
        if (lines[b].blank) { if (opts.length >= 3) break; continue; }
        if (isJunk(lt)) { if (opts.length >= 3) break; continue; }
        if (isNewQuestionLine(lt) || lt.length > 110) break;
        opts.push(cleanOption(lt)); usedIdx.push(b);
      }
      if (opts.length >= 3) return finish(cleanQuestion(lines[qIdx].text), opts, usedIdx);
      return finish(cleanQuestion(lines[qIdx].text), opts, usedIdx);
    }
    // Last resort: first non-junk lines only (never headers/instructions).
    var rest = [], restUsed = [];
    lines.forEach(function (ln, ix) {
      if (!ln.blank && !isJunk(ln.text) && rest.length < 4) { rest.push(ln.text); restUsed.push(ix); }
    });
    return finish(cleanQuestion(rest.join(' ')), [], restUsed);
  }
  // ================= Essay / whole-page mode =================
  // Read the WHOLE image: extract every question on the page (MCQ or essay),
  // classify each, and compose a structured exam answer from stored data.
  var ESSAY_VERBS = /^(define|explain|discuss|describe|compare|differentiate|distinguish|list|enumerate|mention|state|outline|identify|illustrate|analyse|analyze|evaluate|justify|elaborate|write|give|show|clarify|summarise|summarize|comment|critically|briefly|in detail)\b/i;
  function classifyType(q) {
    var s = String(q || '').toLowerCase();
    if (/\b(compare|differentiate|distinguish|contrast|difference(s)? between|versus|vs\.?)\b/.test(s)) return 'compare';
    if (/\b(advantages?|disadvantages?|benefits?|drawbacks?|pros and cons|merits|demerits|limitations? of)\b/.test(s) &&
        !/\b(compare|differentiate)\b/.test(s)) return 'advdis';
    if (/\b(phases?|stages?|steps?|process of|life ?cycle|procedure)\b/.test(s) &&
        /\b(list|explain|describe|discuss|mention|outline|what are|state)\b/.test(s)) return 'steps';
    if (/^(define|what is meant by|what do you mean by|give (a |the )?definition)/.test(s.trim())) return 'define';
    if (/^(list|enumerate|mention|state|name|identify)\b/.test(s.trim()) ||
        /\b(list|enumerate|mention)\b[^?]*\b(types?|kinds?|components?|elements?|characteristics?|features?|functions?|examples?|advantages?|disadvantages?|phases?|stages?|steps?|levels?|categories|objectives?|benefits?|drawbacks?|applications?|uses?)\b/.test(s)) return 'list';
    if (/\b(scenario|case|suppose|consider the following|a company|a hospital|a bank|a university|an organization|a manager|the manager|in the following situation)\b/.test(s) &&
        s.length > 160) return 'scenario';
    return 'explain';
  }
  function pageJunk(l) {
    var s = l.trim(), words = s.split(/\s+/).filter(Boolean);
    if (!s || /^[-_=~.·•\s]+$/.test(s)) return true;
    if ((s.match(/[A-Za-z]/g) || []).length < 2) return true;
    if (/^page\s*\d+/i.test(s) || /^\d{1,3}$/.test(s) || /^\d+\s*\/\s*\d+$/.test(s)) return true;
    if (/^(time allowed|duration|exam time|date|day|semester|academic year|level|group|name|student name|student id|seat no\.?|code|course code|course|subject|instructor|examiner|signature|total time|total marks?|full mark)\s*[:\-]/i.test(s)) return true;
    if (/^\(?\d+(?:\.\d+)?\s*(marks?|points?|pts?|degrees?)\)?\.?$/i.test(s)) return true;
    if (/^(instructions?|directions?)\s*[:\-]?\s*$/i.test(s)) return true;
    if (/^(answer|attempt)\s+(all|the following|each|every|any|two|three|four|five|\d+)\b/i.test(s) && !/\?/.test(s)) return true;
    if (/^(please\s+)?(choose|select|pick|mark|circle|tick)\s+(the\s+)?(correct|best|right|most appropriate)?\s*(answer|option|choice|one)\b/i.test(s) && !/\?/.test(s) && words.length <= 12) return true;
    if (/^(section|part)\s+([a-z]|\d+|one|two|three|four|five)\b/i.test(s) && words.length <= 9 && !/\?/.test(s)) return true;
    if (/\b(university|faculty|college|institute|academy)\b/i.test(s) && !/\?/.test(s) && words.length <= 9) return true;
    if (/^(department|school) of\b/i.test(s) && words.length <= 9 && !/\?/.test(s)) return true;
    if (/\b(mid-?term|final exam|final examination|quiz|exam paper|examination paper)\b/i.test(s) && !/\?/.test(s) && words.length <= 10) return true;
    if (/^[A-Z]{2,4}\s?\d{3}\s*$/.test(s)) return true;
    if (/^(submit|next|previous|prev|back|save|finish( attempt)?|continue|cancel|home|dashboard|menu|search|log ?in|log ?out|sign in|profile|settings|good luck|best wishes|end of (the )?(exam|questions|test|quiz))\.?$/i.test(s)) return true;
    if (/^(true\s*(or|\/)\s*false|multiple[-\s]choice|essay questions?|short answer( questions?)?)\s*[:.]?$/i.test(s)) return true;
    if (/^(question|q)\s*(no\.?|number|#)?\s*\d*\s*([).:\-–—]|of\s*\d+)?$/i.test(s)) return true;
    return false;
  }
  function questionStart(l) {
    var s = l.trim();
    // "Question 2: ..." / "Q3. ..." / "2) ..." / "2. ..."
    var m = s.match(/^(?:question|q|mcq|item)\s*(?:no\.?|number|#)?\s*(\d{1,2})\s*[).:\-–—]?\s*(.*)$/i);
    if (m && m[2] && m[2].length >= 8) return { num: +m[1], rest: m[2] };
    m = s.match(/^\(?(\d{1,2})\)?\s*[).:\-–—]\s+(.+)$/);
    if (m && m[2].length >= 12 && (ESSAY_VERBS.test(m[2]) || /^(which|what|who|when|where|why|how|in which)\b/i.test(m[2]) || /\?/.test(m[2]) || /^[A-Z]/.test(m[2]))) {
      return { num: +m[1], rest: m[2] };
    }
    if (ESSAY_VERBS.test(s) && s.length >= 15) return { num: null, rest: s };
    if (/^(which|what|who|whom|whose|when|where|why|how|in which|to which|according to)\b/i.test(s) && s.length >= 20) return { num: null, rest: s };
    return null;
  }
  // Extract ALL questions from a page of OCR text, in order.
  // Returns [{kind:'mcq'|'essay', question, options?, type}]
  function extractQuestions(text) {
    var clean = String(text || '').replace(/\r/g, '').replace(/ /g, ' ')
      .replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
    var rawLines = clean.split('\n').map(function (l) { return l.replace(/\s+/g, ' ').trim(); });
    // Segment by question starts; lines before the first start are preamble.
    var segments = [], cur = null;
    rawLines.forEach(function (l) {
      if (!l) { if (cur) cur.lines.push(''); return; }
      if (pageJunk(l)) return;
      var qs = questionStart(l);
      // A numbered start always opens a new question; an unnumbered verb/wh
      // start opens one only if current segment already looks complete
      // (has options, or ends with ? / a full stem) — avoids splitting a
      // wrapped stem whose second line begins with e.g. "how ...".
      var opens = false;
      if (qs) {
        if (!cur) opens = true;
        else if (qs.num != null) opens = true;
        else {
          var curText = cur.lines.join(' ');
          var hasOptions = /(^|\s)[A-D]\s*[).:\]]\s+\S/.test(curText) &&
                           /(^|\s)[B-D]\s*[).:\]]\s+\S/.test(curText);
          opens = hasOptions || /\?\s*$/.test(curText.trim()) ||
                  (cur.lines.filter(Boolean).length >= 2 && /[.:]\s*$/.test(curText.trim()));
        }
      }
      if (opens) {
        cur = { lines: [qs.rest] };
        segments.push(cur);
      } else if (cur) {
        cur.lines.push(l);
      }
      // else: preamble/header text before first question — dropped
    });
    // No detectable starts: fall back to single-question handling.
    if (!segments.length) {
      var p = parseMCQ(text);
      if (p.options.filter(Boolean).length >= 2 && p.question.length >= 10) {
        return [{ kind: 'mcq', question: p.question, options: p.options, type: 'mcq' }];
      }
      var body = rawLines.filter(function (l) { return l && !pageJunk(l); }).join(' ').trim();
      if (body.length >= 15) return [{ kind: 'essay', question: body, type: classifyType(body) }];
      return [];
    }
    var out = [];
    segments.forEach(function (seg) {
      var segText = seg.lines.join('\n');
      var parsed = parseMCQ(segText);
      var nOpts = parsed.options.filter(Boolean).length;
      // MCQ only if real option markers exist in the segment (parseMCQ's
      // no-marker fallback must not turn essay lines into fake options).
      var hasMarkers = /(^|\n)\s*[\(\[]?[A]\s*[).:\]]\s+\S/.test(segText) &&
                       /(^|\n)\s*[\(\[]?[B]\s*[).:\]]\s+\S/.test(segText);
      var inlineMarkers = /\bA\s*[).:\]]\s+\S+.*\bB\s*[).:\]]\s+\S+.*\bC\s*[).:\]]\s+\S+/.test(segText.replace(/\n/g, ' '));
      if ((hasMarkers || inlineMarkers) && nOpts >= 2 && parsed.question.length >= 10) {
        out.push({ kind: 'mcq', question: parsed.question, options: parsed.options, type: 'mcq' });
      } else {
        // Essay stem: join lines, cut trailing marks/instructions.
        var stem = seg.lines.filter(Boolean).join(' ')
          .replace(/\s*[\(\[]\s*\d+(?:\.\d+)?\s*(marks?|points?|pts?)\s*[\)\]]/gi, '')
          .replace(/\s+/g, ' ').trim();
        if (stem.length >= 12) out.push({ kind: 'essay', question: stem, type: classifyType(stem) });
      }
    });
    return out;
  }
  function detectMode(text) {
    var qs = extractQuestions(text);
    var mcq = qs.filter(function (q) { return q.kind === 'mcq'; }).length;
    var essay = qs.length - mcq;
    return { questions: qs, mcq: mcq, essay: essay,
             mode: qs.length === 0 ? 'none' : (mcq && essay ? 'mixed' : (mcq ? 'mcq' : 'essay')) };
  }

  function retrieve(idx, question, kinds, limit) {
    var qToks = tokens(question);
    var qMap = expand(qToks, idx, 0.3);
    var qSet = new Set(qToks);
    var qWeight = 0;
    qSet.forEach(function (t) { qWeight += (idx.idf.get(t) || 1); });
    return idx.docs.filter(function (d) { return kinds.indexOf(d.kind) !== -1; })
      .map(function (d) {
        var dSet = new Set(d.toks);
        var ov = 0; qSet.forEach(function (t) { if (dSet.has(t)) ov += (idx.idf.get(t) || 1); });
        return { doc: d, s: bm25(qMap, d, idx), ratio: ov / Math.max(qWeight, 1) };
      })
      .filter(function (x) { return x.s > 0; })
      .sort(function (a, b) { return (b.s * (0.4 + b.ratio)) - (a.s * (0.4 + a.ratio)); })
      .slice(0, limit || 5);
  }
  var ABBR = { DSS: 'Decision Support System (DSS)', MIS: 'Management Information System (MIS)',
    EIS: 'Executive Information System (EIS)', TPS: 'Transaction Processing System (TPS)',
    ERP: 'Enterprise Resource Planning (ERP)', CRM: 'Customer Relationship Management (CRM)',
    SCM: 'Supply Chain Management (SCM)', DBMS: 'Database Management System (DBMS)',
    SDLC: 'Systems Development Life Cycle (SDLC)', GDSS: 'Group Decision Support System (GDSS)',
    OLTP: 'Online Transaction Processing (OLTP)', OLAP: 'Online Analytical Processing (OLAP)' };
  function expandAbbreviations(s) {
    return String(s).replace(/\b(DSS|MIS|EIS|TPS|ERP|CRM|SCM|DBMS|SDLC|GDSS|OLTP|OLAP)\b/, function (m) {
      return ABBR[m] || m;
    });
  }
  function cleanSentence(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }
  // Compose a structured essay answer from stored data.
  // opts: {length:'short'|'full'}
  function answerEssay(idx, question, opts) {
    opts = opts || {};
    var full = opts.length !== 'short';
    var type = classifyType(question);
    var essayHits = retrieve(idx, question, ['essay'], 4);
    var cardHits = retrieve(idx, question, ['card'], 4);
    var slideHits = retrieve(idx, question, ['slide'], 5);
    var bankHits = retrieve(idx, question, ['bank'], 3);
    var best = essayHits[0] || null;
    var bestEssay = best ? idx.data.essays[best.doc.ref] : null;
    var strong = best && (best.ratio >= 0.45 || (best.ratio >= 0.32 && best.s >= 14));
    var result = { type: type, opening: '', points: [], table: null, example: '',
                   conclusion: '', ar: '', source: null, excerpt: '',
                   confidence: 0.3, matched: null };
    if (strong && bestEssay) {
      result.opening = expandAbbreviations(bestEssay.opening || '');
      result.points = (bestEssay.points || []).map(function (p) { return { h: p.h, t: p.t }; });
      result.example = bestEssay.example || '';
      result.conclusion = bestEssay.conclusion || '';
      result.ar = bestEssay.ar || '';
      result.source = { lecture: bestEssay.lecture, slide: bestEssay.slide };
      result.matched = bestEssay.q;
      result.confidence = Math.max(0.45, Math.min(0.95, 0.4 + best.ratio * 0.6));
    } else {
      // Compose from concept cards + corpus.
      var cards = cardHits.map(function (x) { return idx.data.cards[x.doc.ref]; });
      var main = cards[0] || null;
      if (main) {
        result.opening = main.definition;
        result.points = (main.points || []).map(function (p) {
          var m = String(p).match(/^([^:—-]{2,45})[:—-]\s*(.+)$/);
          return m ? { h: m[1].trim(), t: m[2].trim() } : { h: '', t: String(p) };
        });
        result.example = main.example || '';
        result.ar = main.ar || '';
        result.source = { lecture: main.lecture, slide: main.slide };
        result.matched = main.term;
      }
      // Add corpus lines that add new information.
      var seen = {};
      result.points.forEach(function (p) { seen[(p.h + p.t).toLowerCase().slice(0, 40)] = true; });
      var qSet = new Set(tokens(question));
      slideHits.forEach(function (x) {
        if (result.points.length >= (full ? 7 : 4)) return;
        var lines = x.doc.text.split('\n').map(cleanSentence)
          .filter(function (l) { return l.length >= 35 && l.length <= 220 && /[a-z]/.test(l); });
        lines.sort(function (a, b) {
          return overlapScore(tokens(b), qSet, idx) - overlapScore(tokens(a), qSet, idx);
        });
        if (lines.length && overlapScore(tokens(lines[0]), qSet, idx) > 2) {
          var key = lines[0].toLowerCase().slice(0, 40);
          if (!seen[key]) {
            seen[key] = true;
            result.points.push({ h: x.doc.title && x.doc.title.length <= 45 ? x.doc.title : '', t: lines[0] });
            if (!result.source) result.source = { lecture: x.doc.lecture, slide: x.doc.slide };
          }
        }
      });
      if (!result.opening && slideHits.length) {
        var d0 = slideHits[0].doc;
        var ls = d0.text.split('\n').map(cleanSentence).filter(function (l) { return l.length >= 40; });
        result.opening = ls[0] || '';
        if (!result.source) result.source = { lecture: d0.lecture, slide: d0.slide };
      }
      // MCQ-bank knowledge as extra supporting points.
      bankHits.forEach(function (x) {
        if (result.points.length >= (full ? 8 : 5)) return;
        var bq = idx.data.bank[x.doc.ref];
        if (x.ratio >= 0.35 && bq.explanation) {
          var key = bq.explanation.toLowerCase().slice(0, 40);
          if (!seen[key]) { seen[key] = true; result.points.push({ h: '', t: bq.explanation }); }
        }
      });
      var topRatio = Math.max(best ? best.ratio : 0, cardHits.length ? cardHits[0].ratio : 0);
      result.confidence = Math.max(0.2, Math.min(0.8, 0.3 + topRatio * 0.55));
      if (!result.conclusion) {
        result.conclusion = 'In short, this is a core idea in the course, and the points above cover what the examiner expects.';
      }
      if (!result.ar && main) result.ar = main.ar || '';
    }
    // Compare: build a two-column table when points carry "X: ... | Y: ..."
    // or when two concept cards match the two sides.
    if (type === 'compare') {
      var rows = [];
      result.points.forEach(function (p) {
        var parts = String(p.t).split('|').map(function (x) { return x.trim(); });
        if (parts.length === 2) rows.push({ aspect: p.h || '', a: parts[0], b: parts[1] });
      });
      if (rows.length >= 2) {
        var cols = ['الجانب', '', ''];
        var mA = rows[0].a.match(/^([^:]{2,40}):/), mB = rows[0].b.match(/^([^:]{2,40}):/);
        if (mA) cols[1] = mA[1].trim();
        if (mB) cols[2] = mB[1].trim();
        result.table = { cols: cols, rows: rows };
        result.points = result.points.filter(function (p) { return String(p.t).indexOf('|') === -1; });
      } else if (cardHits.length >= 2 && !strong) {
        var c1 = idx.data.cards[cardHits[0].doc.ref], c2 = idx.data.cards[cardHits[1].doc.ref];
        var trows = [{ aspect: 'Definition', a: c1.definition, b: c2.definition }];
        var n = Math.max((c1.points || []).length, (c2.points || []).length);
        for (var i = 0; i < Math.min(n, 5); i++) {
          trows.push({ aspect: 'Point ' + (i + 1), a: (c1.points || [])[i] || '—', b: (c2.points || [])[i] || '—' });
        }
        result.table = { cols: ['الجانب', c1.term, c2.term], rows: trows };
      }
    }
    if (!full) {
      result.points = result.points.slice(0, 3);
      if (result.table) result.table.rows = result.table.rows.slice(0, 4);
    }
    if (slideHits.length) {
      var sd = slideHits[0].doc;
      var qSet2 = new Set(tokens(question));
      var exLines = sd.text.split('\n').map(cleanSentence).filter(function (l) { return l.length > 20; });
      exLines.sort(function (a, b) {
        return overlapScore(tokens(b), qSet2, idx) - overlapScore(tokens(a), qSet2, idx);
      });
      result.excerpt = exLines.slice(0, 2).join(' — ').slice(0, 320);
      if (!result.source) result.source = { lecture: sd.lecture, slide: sd.slide };
    }
    return result;
  }

  var api = { buildIndex: buildIndex, answer: answer, parseMCQ: parseMCQ, tokens: tokens,
    extractQuestions: extractQuestions, detectMode: detectMode,
    classifyType: classifyType, answerEssay: answerEssay };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ISEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
