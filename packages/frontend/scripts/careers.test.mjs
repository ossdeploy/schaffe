import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jobPostingJson } from '../src/lib/careers.ts';

const job = {
  id: '1', title: 'Engineer </script><script>alert(1)</script>', location: 'Freiburg', country_code: 'DE', worker_type: 'working_student', department: 'Software',
  description: '## Tasks', opened_on: '2026-12-01', start_date: null, job_url: null, contact_email: 'jobs@blackforest-sensors.example',
};

test('a posting for search engines, which cannot break out of its script element', () => {
  const json = jobPostingJson(job, 'Black Forest Sensors');
  assert.ok(!json.includes('<'));
  const posting = JSON.parse(json);
  assert.equal(posting.title, job.title);
  assert.equal(posting.datePosted, '2026-12-01');
  assert.equal(posting.employmentType, 'PART_TIME');
  assert.equal(posting.jobLocation.address.addressCountry, 'DE');
  assert.ok(!('jobStartDate' in posting));
});

test('remote jobs have no place', () => {
  const posting = JSON.parse(jobPostingJson({ ...job, location: 'Remote' }, 'X'));
  assert.equal(posting.jobLocationType, 'TELECOMMUTE');
  assert.equal(posting.applicantLocationRequirements.name, 'DE');
  assert.ok(!('jobLocation' in posting));
});
