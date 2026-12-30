/* Schaffe marketing site: MCP conversation replay, screenshot tabs, copy buttons. */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Conversation data: real tool results from the demo company.         */
  /* ------------------------------------------------------------------ */
  function j(o) { return JSON.stringify(o, null, 2); }
  function total(args, n) {
    return { name: 'list_people', args: args, summary: 'total ' + n, result: j({ total: n, offset: 0, limit: 1 }) };
  }
  var NOW = ['active', 'leaving'];

  var STEPS = [
    {
      q: 'How many people work here?',
      tools: [
        total({ status: NOW, worker_type: 'employee', limit: 1 }, 100),
        total({ status: NOW, worker_type: 'contractor', limit: 1 }, 12),
        total({ status: NOW, worker_type: ['intern', 'working_student'], limit: 1 }, 3),
        total({ status: 'preboarding', limit: 1 }, 5)
      ],
      a:
        '<p><strong>115 people</strong> work at Black Forest Sensors:</p>' +
        '<table><thead><tr><th>Type</th><th>Count</th></tr></thead><tbody>' +
        '<tr><td>Employees</td><td class="num">100</td></tr>' +
        '<tr><td>Contractors</td><td class="num">12</td></tr>' +
        '<tr><td>Interns and working students</td><td class="num">3</td></tr></tbody></table>' +
        '<p>Another <strong>5</strong> have signed and start soon.</p>'
    },
    {
      q: 'Who is above Mia Schulz?',
      tools: [
        {
          name: 'get_management_chain',
          args: { email: 'employee@blackforest-sensors.example' },
          summary: '3 levels to top',
          result: j({
            levels_to_top: 3,
            chain: [
              { depth: 0, display_name: 'Mia Schulz', job_title: 'Senior Frontend Engineer' },
              { depth: 1, display_name: 'Jonas Becker', job_title: 'Team Lead' },
              { depth: 2, display_name: 'Marten Braun', job_title: 'Chief Technology Officer' },
              { depth: 3, display_name: 'Katharina Brandt', job_title: 'Chief Executive Officer' }
            ]
          })
        }
      ],
      a:
        '<p>Mia Schulz → <strong>Jonas Becker</strong> (Team Lead) → <strong>Marten Braun</strong> (CTO) → <strong>Katharina Brandt</strong> (CEO).</p>'
    },
    {
      q: 'Which company goals are at risk?',
      tools: [
        {
          name: 'list_okrs',
          args: { period: 'year' },
          summary: '3 OKRs',
          result: j({
            total: 3,
            okrs: [
              { key: '2026-BFS-3', title: 'Build sensors for less money', progress: 0.7433, confidence: 'at_risk' },
              { key: '2026-BFS-2', title: 'Build the LiDAR with the longest range in its class', progress: 0.8574, confidence: 'at_risk' },
              { key: '2026-BFS-1', title: 'Increase our footprint in the market', progress: 0.9333, confidence: 'on_track' }
            ]
          })
        },
        {
          name: 'get_okr',
          args: { okr_id: '1bb5ea7d-…' },
          summary: '2 key results',
          result: j({
            okr: { key: '2026-BFS-3', title: 'Build sensors for less money' },
            key_results: [
              { title: 'Material cost per sensor', start_value: 210, target_value: 160, current_value: 174, unit: 'EUR' },
              { title: 'Parts made in our own workshop', start_value: 40, target_value: 70, current_value: 63, unit: '%' }
            ]
          })
        }
      ],
      a:
        '<p>Two of the three company OKRs for 2026 are rated <strong>at risk</strong>:</p>' +
        '<ul><li><strong>Build sensors for less money</strong>, 74 %. Material cost is down from 210 to 174 EUR per sensor, the target is 160. The workshop makes 63 % of the parts, the target is 70 %.</li>' +
        '<li><strong>Build the LiDAR with the longest range in its class</strong>, 86 %.</li></ul>' +
        '<p>“Increase our footprint in the market” is on track with 93 %.</p>'
    },
    {
      q: 'Are growth talks happening?',
      tools: [
        {
          name: 'growth_talk_coverage',
          args: { overdue_only: true, limit: 3 },
          summary: '12 overdue',
          result: j({
            summary: { people: 103, with_series: 87, without_series: 16, coverage_percent: 84.5, overdue: 12 },
            rows: [
              { display_name: 'Tanja Mai', host_name: 'Jonas Becker', days_since_last: 153 },
              { display_name: 'Emmy Hohnheiser', host_name: 'Clara Neumann', days_since_last: 138 },
              { display_name: 'Mario Meyer', host_name: 'Jonas Becker', days_since_last: 134 }
            ]
          })
        }
      ],
      a:
        '<p>Mostly. <strong>87 of 103</strong> people have regular talks, and <strong>12</strong> talks are overdue. Tanja Mai, for example, had her last one 153 days ago.</p>' +
        '<p>What was said in a talk is only shown to those who may read it: the two people in it, the line manager and HR.</p>'
    }
  ];

  /* ------------------------------------------------------------------ */
  /* Replay engine                                                       */
  /* ------------------------------------------------------------------ */
  var body = document.getElementById('chatBody');
  var stepsEl = document.getElementById('demoSteps');
  if (!body || !stepsEl) return;

  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var run = 0; // bump to cancel an in-flight animation

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function argStr(a) { return Object.keys(a).map(function (k) { return k + ': ' + JSON.stringify(a[k]); }).join(', '); }
  function scroll() { body.scrollTop = body.scrollHeight; }
  function wait(ms, id) {
    return new Promise(function (res, rej) { setTimeout(function () { id === run ? res() : rej('cancelled'); }, reduced ? 0 : ms); });
  }

  STEPS.forEach(function (s, i) {
    var li = el('li');
    var b = el('button', null, esc(s.q));
    b.type = 'button';
    b.addEventListener('click', function () { playFrom(i); });
    li.appendChild(b);
    stepsEl.appendChild(li);
  });
  var items = stepsEl.querySelectorAll('li');
  function mark(active) {
    items.forEach(function (li, i) {
      li.classList.toggle('active', i === active);
      li.classList.toggle('done', active === -1 ? true : i < active);
    });
  }

  function toolNode(t, pending) {
    var d = el('details', 'tool');
    d.innerHTML =
      '<summary><span class="tname">schaffe · ' + esc(t.name) + '</span>' +
      '<span class="targs">' + esc(argStr(t.args)) + '</span>' +
      '<span class="tres' + (pending ? ' pending' : '') + '">' + (pending ? 'running…' : '✓ ' + esc(t.summary)) + '</span></summary>' +
      '<pre>' + esc(t.result) + '</pre>';
    return d;
  }
  function aiNode(html) {
    var m = el('div', 'msg msg-ai');
    m.appendChild(el('div', 'avatar-ai', 'Assistant'));
    m.appendChild(el('div', null, html));
    return m;
  }

  function renderInstant(s) {
    body.appendChild(el('div', 'msg msg-user', esc(s.q)));
    s.tools.forEach(function (t) { body.appendChild(toolNode(t, false)); });
    body.appendChild(aiNode(s.a));
  }

  async function animate(s, id) {
    // type the question
    var u = el('div', 'msg msg-user', '');
    body.appendChild(u);
    for (var c = 1; c <= s.q.length; c++) {
      u.textContent = s.q.slice(0, c);
      await wait(28, id);
    }
    scroll();
    await wait(450, id);

    var typing = el('div', 'typing', '<span></span><span></span><span></span>');
    body.appendChild(typing); scroll();
    await wait(700, id);
    typing.remove();

    for (var k = 0; k < s.tools.length; k++) {
      var t = s.tools[k];
      var node = toolNode(t, true);
      body.appendChild(node); scroll();
      await wait(s.tools.length > 3 ? 260 : 650, id);
      var res = node.querySelector('.tres');
      res.classList.remove('pending');
      res.textContent = '✓ ' + t.summary;
      if (k === 0 && s.tools.length <= 2) node.open = true; // show the first payload of short calls
      scroll();
    }

    typing = el('div', 'typing', '<span></span><span></span><span></span>');
    body.appendChild(typing); scroll();
    await wait(800, id);
    typing.remove();
    body.appendChild(aiNode(s.a)); scroll();
  }

  async function playFrom(start) {
    var id = ++run;
    body.innerHTML = '';
    for (var i = 0; i < start; i++) renderInstant(STEPS[i]);
    scroll();
    try {
      for (var n = start; n < STEPS.length; n++) {
        mark(n);
        await animate(STEPS[n], id);
        await wait(1400, id);
      }
      mark(-1);
    } catch (e) { /* cancelled by a newer run */ }
  }

  function showAll() {
    run++;
    body.innerHTML = '';
    STEPS.forEach(renderInstant);
    mark(-1);
    body.scrollTop = 0;
  }

  document.getElementById('demoPlay').addEventListener('click', function () { playFrom(0); });
  document.getElementById('demoSkip').addEventListener('click', showAll);

  if (reduced || !('IntersectionObserver' in window)) {
    showAll();
  } else {
    var started = false;
    new IntersectionObserver(function (entries, obs) {
      if (!started && entries.some(function (e) { return e.isIntersecting; })) {
        started = true;
        obs.disconnect();
        playFrom(0);
      }
    }, { threshold: 0.35 }).observe(body);
  }

  /* ------------------------------------------------------------------ */
  /* Screenshot tabs                                                     */
  /* ------------------------------------------------------------------ */
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.tabs [role="tab"]'));
  function select(tab) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    });
  }
  tabs.forEach(function (t, i) {
    t.tabIndex = i === 0 ? 0 : -1;
    t.addEventListener('click', function () { select(t); });
    t.addEventListener('keydown', function (e) {
      var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      var next = tabs[(i + d + tabs.length) % tabs.length];
      select(next); next.focus();
    });
  });

  /* ------------------------------------------------------------------ */
  /* Copy buttons                                                        */
  /* ------------------------------------------------------------------ */
  document.querySelectorAll('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () {
      var text = document.getElementById(b.dataset.copy).textContent
        .split('\n').filter(function (l) { return !/^\s*#/.test(l); })
        .map(function (l) { return l.replace(/^\$ /, ''); }).join('\n').trim();
      navigator.clipboard.writeText(text).then(function () {
        b.textContent = 'Copied';
        setTimeout(function () { b.textContent = 'Copy'; }, 1500);
      }, function () { b.textContent = 'Press Ctrl+C'; });
    });
  });
})();
