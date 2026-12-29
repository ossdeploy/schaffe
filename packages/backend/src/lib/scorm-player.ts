/**
 * The page around a course. It offers the SCORM API the course looks for in its parent windows (`API` for 1.2, `API_1484_11` for 2004),
 * keeps the values in memory and saves them with POST ../commit. Runs on SCORM_BASE_URL, never on the origin of the app.
 */
import type { Cmi, ScormVersion } from './scorm.js';

export interface PlayerConfig {
  version: ScormVersion;
  title: string;
  /** given by us, read-only for the course */
  fixed: Cmi;
  /** what the course stored before */
  saved: Cmi;
  launchUrl: string;
  /** told after every save, so that it can reload the result */
  appOrigin: string;
}

const RUNTIME = String.raw`
(function (cfg) {
  var v2004 = cfg.version === '2004', data = Object.assign({}, cfg.saved), state = 'new', error = '0', dirty = false, closing = false, sending = false;
  var DEFAULTS = v2004
    ? { 'cmi._version': '1.0', 'cmi.completion_status': 'unknown', 'cmi.success_status': 'unknown', 'cmi.mode': 'normal', 'cmi.credit': 'credit', 'cmi.total_time': 'PT0H0M0S' }
    : { 'cmi._version': '3.4', 'cmi.core.lesson_status': 'not attempted', 'cmi.core.lesson_mode': 'normal', 'cmi.core.credit': 'credit', 'cmi.core.total_time': '0000:00:00' };
  var READ_ONLY = /(^cmi\._version|\._count|\._children|\.(total_time|credit|lesson_mode|mode|entry|student_id|student_name|learner_id|learner_name|launch_data|mastery_score|scaled_passing_score))$/;
  var CHILDREN = {
    'cmi.core._children': 'student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time',
    'cmi.core.score._children': 'raw,min,max', 'cmi.score._children': 'scaled,raw,min,max', 'cmi.student_data._children': 'mastery_score,max_time_allowed,time_limit_action',
    'cmi.objectives._children': v2004 ? 'id,score,success_status,completion_status,progress_measure,description' : 'id,score,status',
    'cmi.interactions._children': v2004 ? 'id,type,objectives,timestamp,correct_responses,weighting,learner_response,result,latency,description' : 'id,objectives,time,type,correct_responses,weighting,student_response,result,latency'
  };
  var E = v2004 ? { twice: '103', get: '122', set: '132', unset: '403', readOnly: '404', key: '401', save: '391' } : { twice: '101', get: '301', set: '301', unset: '0', readOnly: '403', key: '201', save: '101' };
  var TEXT = { '0': 'No error', '101': 'General exception', '103': 'Already initialized', '122': 'Not running', '132': 'Not running', '201': 'Invalid argument', '301': 'Not initialized', '391': 'Could not be saved', '401': 'Undefined element', '403': v2004 ? 'Value not set' : 'Element is read only', '404': 'Element is read only' };
  var fail = function (code) { error = code; return 'false'; };

  function send(body) {
    if (closing) { if (!navigator.sendBeacon('commit', new Blob([body], { type: 'application/json' }))) dirty = true; return; }
    sending = true;
    fetch('commit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: body, keepalive: body.length < 60000 })
      .then(function (res) { if (!res.ok) throw new Error(res.status); warn(false); parent.postMessage('scorm-saved', cfg.appOrigin); })
      .catch(function () { dirty = true; warn(true); })
      .then(function () { sending = false; });
  }
  function save() {
    // one request at a time; the timer picks up what changed meanwhile
    if (!dirty || (sending && !closing)) return;
    dirty = false;
    send(JSON.stringify({ seq: Date.now(), cmi: data }));
  }
  function warn(on) { document.getElementById('warning').hidden = !on; }
  setInterval(save, 3000);
  addEventListener('pagehide', function () { closing = true; save(); });

  function initialize() {
    if (state === 'running') return fail(E.twice);
    state = 'running'; error = '0'; return 'true';
  }
  function finish() {
    if (state !== 'running') return fail(E.set);
    // a course that never sets a status counts as completed once it ends (both standards)
    if (v2004 ? !data['cmi.completion_status'] && !data['cmi.success_status'] : !data['cmi.core.lesson_status']) {
      data[v2004 ? 'cmi.completion_status' : 'cmi.core.lesson_status'] = 'completed'; dirty = true;
    }
    state = 'finished'; error = '0'; save(); return 'true';
  }
  function get(key) {
    key = String(key);
    if (state !== 'running') { error = E.get; return ''; }
    error = '0';
    if (/\._count$/.test(key)) {
      var prefix = key.slice(0, -6), seen = {};
      Object.keys(data).forEach(function (k) { if (k.indexOf(prefix) === 0) seen[k.slice(prefix.length).split('.')[0]] = 1; });
      return String(Object.keys(seen).length);
    }
    var sources = [CHILDREN, cfg.fixed, data, DEFAULTS];
    for (var i = 0; i < sources.length; i++) if (Object.prototype.hasOwnProperty.call(sources[i], key)) return sources[i][key];
    error = /^(cmi|adl)\./.test(key) ? E.unset : E.key;
    return '';
  }
  function set(key, value) {
    key = String(key);
    if (state !== 'running') return fail(E.set);
    if (!/^(cmi|adl)\./.test(key)) return fail(E.key);
    if (READ_ONLY.test(key)) return fail(E.readOnly);
    error = '0';
    if (key.indexOf('cmi.') === 0 && data[key] !== String(value)) { data[key] = String(value); dirty = true; }
    return 'true';
  }
  function commit() {
    if (state !== 'running') return fail(E.set);
    error = '0'; save(); return 'true';
  }
  var last = function () { return error; }, describe = function (code) { return TEXT[code] || ''; };
  if (v2004) window.API_1484_11 = { Initialize: initialize, Terminate: finish, GetValue: get, SetValue: set, Commit: commit, GetLastError: last, GetErrorString: describe, GetDiagnostic: describe };
  else window.API = { LMSInitialize: initialize, LMSFinish: finish, LMSGetValue: get, LMSSetValue: set, LMSCommit: commit, LMSGetLastError: last, LMSGetErrorString: describe, LMSGetDiagnostic: describe };
})`;

/** The runtime as a script; exported for the tests. */
export const playerScript = (config: PlayerConfig): string => `${RUNTIME}(${JSON.stringify(config).replaceAll('<', '\\u003c')});`;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const playerPage = (config: PlayerConfig): string => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(config.title)}</title>
<style>html,body{margin:0;height:100%}body{display:flex;flex-direction:column}iframe{flex:1;border:0;width:100%}#warning{padding:8px 16px;background:#fee2e2;color:#7f1d1d;font:14px system-ui,sans-serif}</style>
</head><body><div id="warning" role="alert" hidden>Your progress could not be saved. Trying again; if this stays, close the training and open it again.</div>
<script>${playerScript(config)}</script>
<iframe src="${escapeHtml(config.launchUrl)}" title="${escapeHtml(config.title)}" allow="fullscreen; autoplay"></iframe></body></html>`;
