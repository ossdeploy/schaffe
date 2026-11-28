/* Kollege marketing site: MCP conversation replay, screenshot tabs, copy buttons. */
(function () {
  'use strict';

  // Set this to the public repository URL once it exists; all [data-repo] links pick it up.
  var REPO_URL = '';
  if (REPO_URL) {
    document.querySelectorAll('[data-repo]').forEach(function (a) { a.href = REPO_URL; });
  }

  /* ------------------------------------------------------------------ */
  /* Conversation data: a real session against the Nordlicht mock data. */
  /* ------------------------------------------------------------------ */
  function j(o) { return JSON.stringify(o, null, 2); }
  function total(args, n, sample) {
    return { name: 'list_people', args: args, summary: 'total ' + n, result: j(Object.assign({ total: n, offset: 0, limit: 1 }, sample ? { people: [sample] } : {})) };
  }

  var STEPS = [
    {
      q: 'Which employees exist?',
      tools: [
        total({ status: 'active', limit: 1 }, 743, { display_name: 'Aaron Evers', employee_number: 'NLG-10374', job_title: 'Senior Customer Success Manager', status: 'active', primary_org_unit_code: 'CS-SUC-ENT', manager_name: 'Ziva Mulder' }),
        total({ status: 'leaving', limit: 1 }, 33),
        total({ status: 'preboarding', limit: 1 }, 23),
        total({ status: 'left', limit: 1 }, 94),
        total({ worker_type: 'employee', status: ['active', 'leaving'], limit: 1 }, 662),
        total({ worker_type: 'contractor', status: ['active', 'leaving'], limit: 1 }, 95, { display_name: 'Alena Hermann', employee_number: 'EXT-50437', job_title: 'Senior Site Reliability Engineer', contractor_company: 'Isarlabs GmbH', primary_org_unit_code: 'ENG-PLAT-SRE' }),
        total({ worker_type: ['intern', 'working_student'], status: ['active', 'leaving'], limit: 1 }, 19)
      ],
      a:
        '<p>The directory has <strong>893 people</strong>. <strong>776</strong> of them currently work at Nordlicht:</p>' +
        '<table><thead><tr><th>Status</th><th>Count</th></tr></thead><tbody>' +
        '<tr><td>Active</td><td class="num">743</td></tr>' +
        '<tr><td>Leaving (within 90 days)</td><td class="num">33</td></tr>' +
        '<tr><td>Preboarding</td><td class="num">23</td></tr>' +
        '<tr><td>Left</td><td class="num">94</td></tr></tbody></table>' +
        '<p>Of the current workforce, <strong>662</strong> are employees, <strong>95</strong> are contractors (from firms such as Isarlabs and Alpenwerk IT Services) and <strong>19</strong> are interns or working students.</p>' +
        '<p>Do you want me to narrow it down by team, location or manager?</p>'
    },
    {
      q: 'Who is the CEO?',
      tools: [
        {
          name: 'get_management_chain',
          args: { employee_number: 'NLG-10374' },
          summary: '4 levels to top',
          result: j({
            levels_to_top: 4,
            chain: [
              { depth: 0, display_name: 'Aaron Evers', job_title: 'Senior Customer Success Manager' },
              { depth: 1, display_name: 'Ziva Mulder', job_title: 'Team Lead, Enterprise Success' },
              { depth: 2, display_name: 'Ramon Smieja', job_title: 'Head of Customer Success Management' },
              { depth: 3, display_name: 'Line Krüger', job_title: 'VP Customer Success' },
              { depth: 4, display_name: 'Katharina Brandt', job_title: 'Chief Executive Officer' }
            ]
          })
        }
      ],
      a:
        '<p>The CEO is <strong>Katharina Brandt</strong>. I followed one employee\'s reporting line to the top:</p>' +
        '<p>Aaron Evers → Ziva Mulder → Ramon Smieja → Line Krüger <span style="color:var(--muted)">(VP Customer Success)</span> → <strong>Katharina Brandt</strong></p>'
    },
    {
      q: 'When did she start as CEO?',
      tools: [
        {
          name: 'get_person',
          args: { person_id: '74d12975-…', include_history: true },
          summary: '10 direct reports',
          result: j({
            person: { display_name: 'Katharina Brandt', employee_number: 'NLG-10001', job_title: 'Chief Executive Officer', location: 'Berlin', start_date: '2014-11-01', status: 'active', tenure_days: 4410 },
            memberships: [{ org_unit_code: 'NLG', org_unit_kind: 'company', role: 'lead', valid_from: '2014-11-01', valid_to: null }],
            direct_reports: ['Jim Vogel (CTO, since 2014-11-21)', '… 9 more']
          })
        },
        {
          name: 'list_changes',
          args: { person_id: '74d12975-…', table: 'people' },
          summary: '1 change',
          result: j({
            total: 1,
            changes: [{ operation: 'INSERT', table_name: 'people', data: { job_title: 'Chief Executive Officer', start_date: '2014-11-01' } }]
          })
        }
      ],
      a:
        '<p>She has been CEO since <strong>2014-11-01</strong>, the day she joined, about 12 years ago.</p>' +
        '<ul><li>The change log shows she was created with the title "Chief Executive Officer" and that it never changed.</li>' +
        '<li>She has led the company unit <code>NLG</code> since 2014-11-01.</li>' +
        '<li>Her employee number is <code>NLG-10001</code>, the first one issued. The CTO joined three weeks later.</li></ul>'
    },
    {
      q: 'Who of her reports is not C-level?',
      tools: [],
      a:
        '<p>I already have her direct reports from the last answer, so this doesn\'t need another call. Two of her 10 reports are clearly not C-level:</p>' +
        '<ul><li><strong>Line Krüger</strong>, VP Customer Success</li>' +
        '<li><strong>Patrizia Böhm</strong>, Executive Assistant to the CEO</li></ul>' +
        '<p><strong>Jamie Pohland</strong>, Chief of Staff, is a borderline case: the title starts with "Chief", but the role usually isn\'t counted as an executive officer.</p>'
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
      '<summary><span class="tname">kollege · ' + esc(t.name) + '</span>' +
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
