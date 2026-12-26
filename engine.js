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

  function parseMCQ(text) {
    var clean = String(text || '').replace(/\r/g, '')
      .replace(/[|]/g, 'I')
      .replace(/[©¢]/g, 'C')
      .replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
    // Split inline options: "... A) x B) y C) z D) w" possibly all on one line.
    clean = clean.replace(/\s+([A-Fa-f])\s*[).:\]]\s+/g, function (m, L, off, s) {
      // only treat as option marker if a previous marker or ? exists before it
      var before = s.slice(0, off);
      return (/\?/.test(before) || /(^|\n)\s*\(?[A-Fa-f]\s*[).:\]]/.test(before) || /\s[A-Fa-f]\s*[).:\]]\s/.test(before))
        ? '\n' + L.toUpperCase() + ') ' : m;
    });
    var lines = clean.split('\n').map(function (l) {
      return l.replace(/\s+/g, ' ').trim();
    }).filter(function (l) {
      return l && !/^[-_=~.·•\s]+$/.test(l) && !/^page\s*\d+$/i.test(l);
    });
    // Marker patterns, incl. common OCR confusions at line start.
    function markerOf(l, expectedIdx) {
      var m = l.match(/^[\(\[\{]?\s*([A-Fa-f])\s*[).:\]\-]\s*(.+)$/);
      if (m) return { idx: m[1].toUpperCase().charCodeAt(0) - 65, text: m[2].trim() };
      m = l.match(/^[\(\[\{]?\s*([1-6])\s*[).:\]\-]\s*(.+)$/);
      if (m) return { idx: parseInt(m[1], 10) - 1, text: m[2].trim() };
      // OCR confusions: 8) -> B, 6) handled above as number, @) -> A, © handled, D read as 0) etc.
      m = l.match(/^8\s*[).:\]]\s*(.+)$/);
      if (m && expectedIdx === 1) return { idx: 1, text: m[1].trim() };
      m = l.match(/^[@]\s*[).:\]]?\s*(.+)$/);
      if (m && expectedIdx === 0) return { idx: 0, text: m[1].trim() };
      m = l.match(/^[•·\-–—*]\s+(.+)$/);
      if (m && expectedIdx > 0) return { idx: expectedIdx, text: m[1].trim() };
      return null;
    }
    var byIdx = {}, order = [], qLines = [], seenOpt = false, lastIdx = -1, rest = [];
    lines.forEach(function (l) {
      var mk = markerOf(l, lastIdx + 1);
      // A marker is trusted if it's the next expected, or any letter once options started,
      // or A/1 starting options after some question text.
      var trusted = mk && mk.text.length > 0 && (
        mk.idx === lastIdx + 1 ||
        (seenOpt && mk.idx >= 0 && mk.idx <= 5) ||
        (!seenOpt && mk.idx === 0 && qLines.length > 0));
      if (trusted) {
        seenOpt = true; lastIdx = Math.max(lastIdx, mk.idx);
        if (!byIdx[mk.idx] || mk.text.length > byIdx[mk.idx].length) byIdx[mk.idx] = mk.text;
        if (order.indexOf(mk.idx) === -1) order.push(mk.idx);
      } else if (seenOpt) {
        rest.push({ idx: lastIdx, line: l });
      } else {
        qLines.push(l);
      }
    });
    var options = [];
    if (order.length) {
      var maxIdx = Math.max.apply(null, order);
      for (var i = 0; i <= maxIdx; i++) options.push(byIdx[i] || '');
      // continuation lines belong to the last option unless they look like a new question
      rest.forEach(function (r) {
        if (/\?$/.test(r.line) && r.line.length > 40) return;
        if (options[r.idx] !== undefined) options[r.idx] = (options[r.idx] + ' ' + r.line).trim();
      });
      options = options.map(function (o) { return o.replace(/\s+/g, ' ').trim(); });
      while (options.length && !options[options.length - 1]) options.pop();
    } else {
      // No markers at all: question = lines up to first '?' (inclusive);
      // remaining short lines are treated as unmarked options.
      var qEnd = -1;
      for (var j = 0; j < qLines.length; j++) if (/\?/.test(qLines[j])) { qEnd = j; break; }
      if (qEnd >= 0 && qLines.length - qEnd - 1 >= 3) {
        options = qLines.slice(qEnd + 1).slice(0, 6);
        qLines = qLines.slice(0, qEnd + 1);
      } else if (qLines.length >= 5) {
        // assume last 4 short lines are options
        var tail = qLines.slice(-4);
        if (tail.every(function (l) { return l.length < 90; })) {
          options = tail; qLines = qLines.slice(0, -4);
        }
      }
    }
    var question = qLines.join(' ')
      .replace(/^(question|q)\s*\d*\s*[).:\-]\s*/i, '')
      .replace(/^\d+\s*[).:\-]\s*/, '')
      .replace(/\s+/g, ' ').trim();
    return { question: question, options: options.slice(0, 6) };
  }
  var api = { buildIndex: buildIndex, answer: answer, parseMCQ: parseMCQ, tokens: tokens };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ISEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
