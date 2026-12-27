// Answer engine: bank similarity + BM25 corpus retrieval + glossary concept expansion + negation handling.
// Works in browser (window.IS_DATA) and Node (module.exports) for testing.
(function (global) {
  'use strict';
  var STOP = new Set(('the a an and or of to in is are was were be been being which what who whom whose when where why how ' +
    'that this these those it its as at by for with from on into about between through during each other more most ' +
    'can could should would may might must shall will do does did done have has had having not no nor but if then than so such ' +
    'following below above all any both few many much own same only very just also').split(' '));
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
    conflicting:['inconsistency','inconsistent'], split:['divided','parts'], several4:['multiple']
  };
  function stem(w) {
    if (w.length > 5 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
    else if (w.length > 4 && w.endsWith('es') && !w.endsWith('ss')) w = w.slice(0, -2);
    else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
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
    var gloss = (data.glossary || []).map(function (g) {
      return { term: g.term, termToks: new Set(tokens(g.term)), defToks: new Set(tokens(g.definition)) };
    });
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
  var api = { buildIndex: buildIndex, answer: answer, parseMCQ: parseMCQ, tokens: tokens };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ISEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
