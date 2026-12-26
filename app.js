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
photoInput.addEventListener('change', function () {
  currentFile = photoInput.files[0] || null;
  if (currentFile) {
    preview.src = URL.createObjectURL(currentFile);
    preview.style.display = 'block';
    ocrBtn.disabled = false;
    statusEl.textContent = 'الصورة جاهزة. دوس «اقرأ السؤال من الصورة».';
  }
});
var workerPromise = null;
function getWorker() {
  if (!workerPromise) {
    workerPromise = Tesseract.createWorker('eng', 1, {
      workerPath: 'vendor/worker.min.js',
      corePath: 'vendor/',
      langPath: 'vendor/',
      cacheMethod: 'none',
      logger: function (m) {
        if (m.status === 'recognizing text') statusEl.textContent = 'بقرأ الصورة… ' + Math.round(m.progress * 100) + '%';
      }
    });
  }
  return workerPromise;
}
ocrBtn.addEventListener('click', async function () {
  if (!currentFile) return;
  ocrBtn.disabled = true;
  statusEl.textContent = 'بجهّز قارئ الصور (أول مرة بياخد ثواني)…';
  try {
    var worker = await getWorker();
    var res = await worker.recognize(currentFile);
    var parsed = ISEngine.parseMCQ(res.data.text);
    document.getElementById('question').value = parsed.question;
    renderOptions(parsed.options.length >= 2 ? parsed.options : ['', '', '', '']);
    statusEl.textContent = parsed.options.length >= 2
      ? 'اتقرأ السؤال و' + parsed.options.length + ' اختيارات. راجعهم وعدّل أي غلطة، وبعدين دوس «جاوب».'
      : 'القراءة ما طلعتش اختيارات واضحة. اكتب السؤال والاختيارات يدويًا تحت.';
  } catch (e) {
    statusEl.textContent = 'حصلت مشكلة في قراءة الصورة. جرّب صورة أوضح أو اكتب السؤال يدويًا.';
  }
  ocrBtn.disabled = false;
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
