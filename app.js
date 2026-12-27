'use strict';
var idx = ISEngine.buildIndex(window.IS_DATA);
var LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
var optionsBox = document.getElementById('options');
function renderOptions(values) {
  optionsBox.innerHTML = '';
  (values && values.length ? values : ['', '', '', '']).forEach(function (v, i) {
    var div = document.createElement('div'); div.className = 'opt';
    div.innerHTML = '<span>' + LETTERS[i] + '</span>';
    var input = document.createElement('input');
    input.type = 'text'; input.dir = 'ltr'; input.value = v; input.className = 'optInput';
    input.placeholder = 'Option ' + LETTERS[i];
    div.appendChild(input); optionsBox.appendChild(div);
  });
}
renderOptions([]);
var photoInput = document.getElementById('photo');
var preview = document.getElementById('preview');
var ocrBtn = document.getElementById('ocrBtn');
var statusEl = document.getElementById('status');
var currentFile = null;
// ---------- Crop step: OCR reads ONLY the question + options inside the frame ----------
// Crop is stored as fractions of the displayed image, so it survives rotation/resize.
var cropWrap = document.getElementById('cropWrap');
var cropStage = document.getElementById('cropStage');
var cropRectEl = document.getElementById('cropRect');
var cropToggleBtn = document.getElementById('cropToggleBtn');
var cropResetBtn = document.getElementById('cropResetBtn');
var crop = { x: 0, y: 0, w: 1, h: 1 };
var cropEnabled = true;
function clampCrop(c) {
  c.w = Math.min(1, Math.max(0.08, c.w));
  c.h = Math.min(1, Math.max(0.05, c.h));
  c.x = Math.min(1 - c.w, Math.max(0, c.x));
  c.y = Math.min(1 - c.h, Math.max(0, c.y));
  return c;
}
function renderCrop() {
  if (!cropRectEl) return;
  cropRectEl.style.display = cropEnabled ? 'block' : 'none';
  cropRectEl.style.left = (crop.x * 100) + '%';
  cropRectEl.style.top = (crop.y * 100) + '%';
  cropRectEl.style.width = (crop.w * 100) + '%';
  cropRectEl.style.height = (crop.h * 100) + '%';
  if (cropToggleBtn) cropToggleBtn.textContent = cropEnabled
    ? 'بدون قص — الصورة كاملة' : 'قصّ الصورة حوالين السؤال';
}
function activeCrop() {
  if (!cropEnabled) return null;
  if (crop.x <= 0.001 && crop.y <= 0.001 && crop.w >= 0.999 && crop.h >= 0.999) return null;
  return { x: crop.x, y: crop.y, w: crop.w, h: crop.h };
}
if (cropStage && window.PointerEvent) {
  var drag = null;
  function stagePoint(e) {
    var r = cropStage.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width))),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / Math.max(1, r.height)))
    };
  }
  cropStage.addEventListener('pointerdown', function (e) {
    if (!currentFile) return;
    e.preventDefault();
    try { cropStage.setPointerCapture(e.pointerId); } catch (err) {}
    var p = stagePoint(e);
    var handle = e.target && e.target.dataset ? e.target.dataset.handle : null;
    if (!cropEnabled) {
      cropEnabled = true;
      crop = { x: p.x, y: p.y, w: 0.01, h: 0.01 };
      drag = { mode: 'new', start: p };
    } else if (handle) {
      drag = { mode: handle, start: p, orig: { x: crop.x, y: crop.y, w: crop.w, h: crop.h } };
    } else if (p.x >= crop.x && p.x <= crop.x + crop.w && p.y >= crop.y && p.y <= crop.y + crop.h) {
      drag = { mode: 'move', start: p, orig: { x: crop.x, y: crop.y, w: crop.w, h: crop.h } };
    } else {
      crop = { x: p.x, y: p.y, w: 0.01, h: 0.01 };
      drag = { mode: 'new', start: p };
    }
    renderCrop();
  });
  cropStage.addEventListener('pointermove', function (e) {
    if (!drag) return;
    e.preventDefault();
    var p = stagePoint(e), dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    if (drag.mode === 'move') {
      crop.x = drag.orig.x + dx; crop.y = drag.orig.y + dy;
      crop.w = drag.orig.w; crop.h = drag.orig.h;
    } else if (drag.mode === 'new') {
      crop.x = Math.min(drag.start.x, p.x); crop.y = Math.min(drag.start.y, p.y);
      crop.w = Math.abs(dx); crop.h = Math.abs(dy);
      // Keep the raw rect while dragging; minimum size is enforced on release.
      cropRectEl.style.left = (crop.x * 100) + '%';
      cropRectEl.style.top = (crop.y * 100) + '%';
      cropRectEl.style.width = (crop.w * 100) + '%';
      cropRectEl.style.height = (crop.h * 100) + '%';
      return;
    } else {
      var l = drag.orig.x, t = drag.orig.y;
      var r = drag.orig.x + drag.orig.w, b = drag.orig.y + drag.orig.h;
      if (drag.mode.indexOf('e') !== -1) r += dx;
      if (drag.mode.indexOf('w') !== -1) l += dx;
      if (drag.mode.indexOf('s') !== -1) b += dy;
      if (drag.mode.indexOf('n') !== -1) t += dy;
      // Enforce minimum size without flipping the rectangle.
      if (r - l < 0.08) { if (drag.mode.indexOf('w') !== -1) l = r - 0.08; else r = l + 0.08; }
      if (b - t < 0.05) { if (drag.mode.indexOf('n') !== -1) t = b - 0.05; else b = t + 0.05; }
      crop = { x: l, y: t, w: r - l, h: b - t };
    }
    clampCrop(crop);
    renderCrop();
  });
  function endDrag() {
    if (!drag) return;
    drag = null;
    clampCrop(crop);
    renderCrop();
    statusEl.textContent = 'الإطار جاهز حوالين السؤال والاختيارات. دوس «اقرأ السؤال من الصورة».';
  }
  cropStage.addEventListener('pointerup', endDrag);
  cropStage.addEventListener('pointercancel', endDrag);
}
if (cropToggleBtn) cropToggleBtn.addEventListener('click', function () {
  cropEnabled = !cropEnabled;
  renderCrop();
  statusEl.textContent = cropEnabled
    ? 'حرّك الإطار حوالين السؤال والاختيارات بس.'
    : 'تمام، هنقرأ الصورة كاملة من غير قص — وهنطلع السؤال والاختيارات بس برضه.';
});
if (cropResetBtn) cropResetBtn.addEventListener('click', function () {
  crop = { x: 0, y: 0, w: 1, h: 1 };
  cropEnabled = true;
  renderCrop();
  statusEl.textContent = 'الإطار رجع على الصورة كلها. حرّكه حوالين السؤال والاختيارات بس.';
});
photoInput.addEventListener('change', function () {
  currentFile = photoInput.files[0] || null;
  if (currentFile) {
    preview.src = URL.createObjectURL(currentFile);
    if (cropWrap) cropWrap.style.display = 'block';
    crop = { x: 0, y: 0, w: 1, h: 1 };
    cropEnabled = true;
    renderCrop();
    ocrBtn.disabled = false;
    statusEl.textContent = 'حرّك الإطار حوالين السؤال والاختيارات بس، وبعدين دوس «اقرأ السؤال من الصورة».';
  }
});
var workerPromise = null;
var passLabel = '';
function getWorker() {
  if (!workerPromise) {
    workerPromise = Tesseract.createWorker('eng', 1, {
      workerPath: 'vendor/worker.min.js',
      corePath: 'vendor/',
      langPath: 'vendor/',
      cacheMethod: 'none',
      logger: function (m) {
        if (m.status === 'recognizing text') {
          statusEl.textContent = passLabel + 'بقرأ الصورة… ' + Math.round(m.progress * 100) + '%';
        }
      }
    });
  }
  return workerPromise;
}

// ---------- Image preprocessing (all on-device) ----------
async function loadBitmap(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { /* fall through */ }
  }
  return new Promise(function (resolve, reject) {
    var img = new Image();
    img.onload = function () { resolve(img); };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}
function drawScaled(bmp) {
  var w = bmp.width, h = bmp.height;
  var target = 2400;
  var scale = w < target ? Math.min(target / w, 3) : (w > 2600 ? 2600 / w : 1);
  if (h * scale > 3600) scale = 3600 / h;
  var cw = Math.round(w * scale), ch = Math.round(h * scale);
  var pad = 28;
  var canvas = document.createElement('canvas');
  canvas.width = cw + pad * 2; canvas.height = ch + pad * 2;
  var ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, pad, pad, cw, ch);
  return canvas;
}
function toGray(canvas) {
  var ctx = canvas.getContext('2d', { willReadFrequently: true });
  var img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  var d = img.data, gray = new Uint8ClampedArray(canvas.width * canvas.height);
  var hist = new Array(256).fill(0), sum = 0;
  for (var i = 0, j = 0; i < d.length; i += 4, j++) {
    var g = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
    gray[j] = g; hist[g]++; sum += g;
  }
  return { gray: gray, hist: hist, mean: sum / gray.length, w: canvas.width, h: canvas.height };
}
function grayToCanvas(gray, w, h) {
  var canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  var ctx = canvas.getContext('2d');
  var img = ctx.createImageData(w, h), d = img.data;
  for (var i = 0, j = 0; j < gray.length; i += 4, j++) {
    d[i] = d[i + 1] = d[i + 2] = gray[j]; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
function variantContrast(info) {
  // Invert dark-mode screenshots, stretch contrast (1%-99% percentile), mild sharpen.
  var gray = info.gray, hist = info.hist, total = gray.length;
  var invert = info.mean < 110;
  var lo = 0, hi = 255, acc = 0;
  for (var i = 0; i < 256; i++) { acc += hist[i]; if (acc >= total * 0.01) { lo = i; break; } }
  acc = 0;
  for (var k = 255; k >= 0; k--) { acc += hist[k]; if (acc >= total * 0.01) { hi = k; break; } }
  if (hi - lo < 40) { lo = Math.max(0, lo - 20); hi = Math.min(255, hi + 20); }
  var out = new Uint8ClampedArray(total);
  for (var j = 0; j < total; j++) {
    var v = invert ? 255 - gray[j] : gray[j];
    var s = invert ? (255 - hi) : lo, e = invert ? (255 - lo) : hi;
    out[j] = Math.max(0, Math.min(255, (v - s) * 255 / Math.max(1, e - s)));
  }
  // unsharp-ish sharpen
  var w = info.w, h = info.h, sharp = new Uint8ClampedArray(out);
  for (var y = 1; y < h - 1; y++) {
    for (var x = 1; x < w - 1; x++) {
      var p = y * w + x;
      var blur = (out[p - 1] + out[p + 1] + out[p - w] + out[p + w]) / 4;
      sharp[p] = Math.max(0, Math.min(255, out[p] + (out[p] - blur) * 0.6));
    }
  }
  return grayToCanvas(sharp, w, h);
}
function variantBinarized(info) {
  // Adaptive threshold using an integral image (handles shadows/glare gradients).
  var gray = info.gray, w = info.w, h = info.h;
  var invert = info.mean < 110;
  var integral = new Float64Array((w + 1) * (h + 1));
  for (var y = 0; y < h; y++) {
    var rowSum = 0;
    for (var x = 0; x < w; x++) {
      var v = invert ? 255 - gray[y * w + x] : gray[y * w + x];
      rowSum += v;
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + rowSum;
    }
  }
  var out = new Uint8ClampedArray(w * h);
  var win = Math.max(25, Math.round(w / 40)) | 1, half = win >> 1, offset = 14;
  for (var yy = 0; yy < h; yy++) {
    var y0 = Math.max(0, yy - half), y1 = Math.min(h, yy + half + 1);
    for (var xx = 0; xx < w; xx++) {
      var x0 = Math.max(0, xx - half), x1 = Math.min(w, xx + half + 1);
      var s = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] -
              integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      var mean = s / ((x1 - x0) * (y1 - y0));
      var val = invert ? 255 - gray[yy * w + xx] : gray[yy * w + xx];
      out[yy * w + xx] = val < mean - offset ? 0 : 255;
    }
  }
  return grayToCanvas(out, w, h);
}
function canvasToBlob(canvas) {
  return new Promise(function (resolve) { canvas.toBlob(resolve, 'image/png'); });
}

// ---------- Multi-pass OCR with scoring + merge ----------
function scorePass(text, confidence) {
  var parsed = ISEngine.parseMCQ(text);
  var words = (text.match(/[A-Za-z]{2,}/g) || []).length;
  var garbage = (text.match(/[^A-Za-z0-9\s?.,:;()\-/'"%]/g) || []).length;
  var score = (confidence || 0)
    + Math.min(parsed.options.filter(Boolean).length, 4) * 22
    + Math.min(parsed.question.split(/\s+/).filter(Boolean).length, 25) * 1.2
    + Math.min(words, 120) * 0.25
    - garbage * 1.5;
  return { parsed: parsed, score: score };
}
function mergePasses(passes) {
  passes.sort(function (a, b) { return b.score - a.score; });
  var best = passes[0];
  var question = best.parsed.question;
  var options = best.parsed.options.slice();
  passes.slice(1).forEach(function (p) {
    // Only take a longer stem from another pass if it is clearly the same
    // question, so surrounding clutter can never creep back in.
    var qNorm = question.toLowerCase(), pNorm = p.parsed.question.toLowerCase();
    var sameQuestion = pNorm.indexOf(qNorm.slice(0, 25)) !== -1 ||
      qNorm.indexOf(pNorm.slice(0, 25)) !== -1;
    if (sameQuestion && p.parsed.question.length > question.length + 15) question = p.parsed.question;
    p.parsed.options.forEach(function (opt, i) {
      if (!options[i] && opt) options[i] = opt;
      else if (opt && options[i] && opt.length > options[i].length + 12 &&
               opt.toLowerCase().indexOf(options[i].toLowerCase().slice(0, 12)) !== -1) options[i] = opt;
    });
  });
  options = options.map(function (o) { return o || ''; });
  while (options.length && !options[options.length - 1]) options.pop();
  // Raw text: best pass first, then any lines other passes found that it dropped.
  var seen = {};
  var rawLines = [];
  passes.forEach(function (p) {
    p.text.split('\n').forEach(function (line) {
      var t = line.trim();
      if (!t) return;
      var key = t.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (key.length < 3 || seen[key]) return;
      seen[key] = true; rawLines.push(t);
    });
  });
  return { question: question, options: options, rawText: rawLines.join('\n'),
           confidence: best.confidence, passes: passes.length,
           ignoredExtra: !!(best.parsed.meta && best.parsed.meta.ignoredExtra) };
}
async function recognizeBest(file, onStatus, cropRect) {
  var bmp = await loadBitmap(file);
  var source = bmp;
  if (cropRect) {
    // OCR only the framed region (question + options). Any crop failure
    // falls back to the full image instead of failing the read.
    try {
      var sx = Math.max(0, Math.round(cropRect.x * bmp.width));
      var sy = Math.max(0, Math.round(cropRect.y * bmp.height));
      var sw = Math.min(bmp.width - sx, Math.max(10, Math.round(cropRect.w * bmp.width)));
      var sh = Math.min(bmp.height - sy, Math.max(10, Math.round(cropRect.h * bmp.height)));
      if (sw < 10 || sh < 10) throw new Error('crop too small');
      var cropped = document.createElement('canvas');
      cropped.width = sw; cropped.height = sh;
      cropped.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, sw, sh);
      source = cropped;
    } catch (e) { source = bmp; }
  }
  var scaled = drawScaled(source);
  var info = toGray(scaled);
  var variants = [
    { name: 'محسّنة', canvas: variantContrast(info), psm: '6' },
    { name: 'أبيض وأسود', canvas: variantBinarized(info), psm: '6' },
    { name: 'محسّنة (تخطيط تاني)', canvas: null, psm: '4' }
  ];
  variants[2].canvas = variants[0].canvas;
  var worker = await getWorker();
  var passes = [];
  for (var i = 0; i < variants.length; i++) {
    var v = variants[i];
    passLabel = 'مرحلة ' + (i + 1) + ' من ' + variants.length + ' (' + v.name + '): ';
    if (onStatus) onStatus(passLabel + 'بجهّز…');
    try {
      await worker.setParameters({
        tessedit_pageseg_mode: v.psm,
        preserve_interword_spaces: '1',
        user_defined_dpi: '300'
      });
      var blob = await canvasToBlob(v.canvas);
      var res = await worker.recognize(blob);
      var sc = scorePass(res.data.text, res.data.confidence);
      passes.push({ text: res.data.text, confidence: res.data.confidence,
                    parsed: sc.parsed, score: sc.score });
      // Early exit: clean parse with high confidence — no need for more passes.
      var got = sc.parsed.options.filter(Boolean).length;
      if (i === 0 && got >= 4 && sc.parsed.question.length >= 15 && res.data.confidence >= 88) break;
      if (i === 1 && got >= 4 && passes[0].parsed.options.filter(Boolean).length >= 4 &&
          Math.max(passes[0].confidence, res.data.confidence) >= 85) break;
    } catch (e) { /* try next variant */ }
  }
  passLabel = '';
  if (!passes.length) throw new Error('ocr failed');
  return mergePasses(passes);
}
window.ISOCR = { recognizeBest: recognizeBest, scorePass: scorePass, mergePasses: mergePasses };

ocrBtn.addEventListener('click', async function () {
  if (!currentFile) return;
  ocrBtn.disabled = true;
  statusEl.textContent = 'بجهّز الصورة وقارئ الصور (أول مرة بياخد ثواني)…';
  try {
    var cropRect = activeCrop();
    var merged;
    try {
      merged = await recognizeBest(currentFile, function (s) { statusEl.textContent = s; }, cropRect);
    } catch (cropErr) {
      if (!cropRect) throw cropErr;
      // Cropped read failed entirely: retry once on the full image.
      statusEl.textContent = 'قراءة الجزء المقصوص ما نفعتش، هجرّب الصورة كاملة…';
      merged = await recognizeBest(currentFile, function (s) { statusEl.textContent = s; }, null);
    }
    document.getElementById('question').value = merged.question;
    renderOptions(merged.options.length >= 2 ? merged.options : ['', '', '', '']);
    var rawEl = document.getElementById('rawText');
    if (rawEl) rawEl.value = merged.rawText;
    var rawDetails = document.getElementById('rawDetails');
    if (rawDetails) rawDetails.open = false; // raw text stays collapsed
    var n = merged.options.filter(Boolean).length;
    statusEl.textContent = n >= 2
      ? 'اتقرأ السؤال و' + n + ' اختيارات بس (' + merged.passes + ' مرحلة قراءة).' +
        (merged.ignoredExtra ? ' تجاهلت أي كلام زيادة حوالين السؤال والاختيارات.' : '') +
        ' راجعهم وعدّل أي غلطة، وبعدين دوس «جاوب».'
      : 'القراءة ما طلعتش اختيارات واضحة. جرّب تقصّ الإطار حوالين السؤال والاختيارات بس، أو صوّر صورة أوضح.';
  } catch (e) {
    statusEl.textContent = 'حصلت مشكلة في قراءة الصورة. جرّب صورة أوضح أو اكتب السؤال يدويًا.';
  }
  ocrBtn.disabled = false;
});
var reparseBtn = document.getElementById('reparseBtn');
if (reparseBtn) reparseBtn.addEventListener('click', function () {
  var parsed = ISEngine.parseMCQ(document.getElementById('rawText').value);
  document.getElementById('question').value = parsed.question;
  renderOptions(parsed.options.length >= 2 ? parsed.options : ['', '', '', '']);
  statusEl.textContent = 'اتحدّث السؤال والاختيارات بس من النص المعدّل.' +
    (parsed.meta && parsed.meta.ignoredExtra ? ' تجاهلت أي كلام زيادة حوالين السؤال والاختيارات.' : '');
});
document.getElementById('answerBtn').addEventListener('click', function () {
  var q = document.getElementById('question').value.trim();
  var opts = Array.from(document.querySelectorAll('.optInput')).map(function (i) { return i.value.trim(); }).filter(Boolean);
  if (!q || opts.length < 2) { alert('اكتب السؤال واختيارين على الأقل.'); return; }
  var r = ISEngine.answer(idx, q, opts);
  var box = document.getElementById('result');
  box.style.display = 'block';
  document.getElementById('answerText').textContent = LETTERS[r.answerIndex] + ') ' + opts[r.answerIndex];
  var pct = Math.round(r.confidence * 100);
  document.getElementById('confBar').style.width = pct + '%';
  document.getElementById('confText').textContent = 'درجة الثقة: ' + pct + '%' +
    (pct >= 70 ? ' — ثقة عالية' : pct >= 50 ? ' — ثقة متوسطة، راجع المصدر' : ' — ثقة قليلة، راجع المصدر كويس') +
    (r.negated ? ' (السؤال فيه نفي NOT/EXCEPT، وخدته في الاعتبار)' : '');
  document.getElementById('explanation').textContent = r.explanation;
  document.getElementById('sourceText').textContent = r.source
    ? 'المصدر: ' + r.source.lecture + ' — سلايد ' + r.source.slide : '';
  document.getElementById('excerpt').textContent = r.excerpt || '';
  box.scrollIntoView({ behavior: 'smooth' });
});
// browse/search
var lecList = document.getElementById('lecList');
function renderLectures(filter) {
  var q = (filter || '').toLowerCase();
  var html = '', shown = 0;
  window.IS_DATA.corpus.forEach(function (c) {
    if (shown >= 40) return;
    if (q && (c.title + ' ' + c.text).toLowerCase().indexOf(q) === -1) return;
    shown++;
    html += '<div class="lec"><b>' + c.lecture + ' · سلايد ' + c.slide + '</b><div dir="ltr" style="text-align:left">' +
      escapeHtml(c.title) + '</div><div class="small" dir="ltr" style="text-align:left">' +
      escapeHtml(c.text.slice(0, 220)) + '…</div></div>';
  });
  lecList.innerHTML = html || '<p class="small">مفيش نتائج.</p>';
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
renderLectures('');
document.getElementById('search').addEventListener('input', function (e) { renderLectures(e.target.value); });
var askView = document.getElementById('askView'), browseView = document.getElementById('browseView');
document.getElementById('tabAsk').addEventListener('click', function () {
  askView.classList.remove('hidden'); browseView.classList.add('hidden');
  this.classList.add('active'); document.getElementById('tabBrowse').classList.remove('active');
});
document.getElementById('tabBrowse').addEventListener('click', function () {
  browseView.classList.remove('hidden'); askView.classList.add('hidden');
  this.classList.add('active'); document.getElementById('tabAsk').classList.remove('active');
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(function () {});
}
