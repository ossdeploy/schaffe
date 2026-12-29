import { describe, expect, it } from 'vitest';
import { renderJobFeed, type FeedJob } from '../../src/lib/job-feed.js';

const job: FeedJob = {
  id: '6b1f0c1e-0000-4000-8000-000000000001',
  title: 'R&D <Lead>',
  worker_type: 'contractor',
  location: 'Berlin',
  country_code: 'DE',
  description: 'First\nline ]]> <script>\u0000\n\n- **Second** [x](javascript:alert(1))',
  opened_on: '2026-12-01',
  job_url: 'https://www.example.com/jobs?a=1&b=2',
  contact_email: 'jobs@example.com',
  company: 'Black Forest Sensors',
};

describe('renderJobFeed', () => {
  it('linkedin: escapes values, adds the company id and job type', () => {
    const xml = renderJobFeed('linkedin', [job], '123');
    expect(xml).toContain('<title>R&amp;D &lt;Lead&gt;</title>');
    expect(xml).toContain('<applyUrl>https://www.example.com/jobs?a=1&amp;b=2</applyUrl>');
    expect(xml).toContain('<description><![CDATA[<p>First<br />\nline ]]&gt; &lt;script&gt;</p>\n<ul>\n<li><strong>Second</strong> <a href="">x</a></li>\n</ul>]]></description>');
    expect(xml).toContain('<companyId>123</companyId>');
    expect(xml).toContain('<location>Berlin, DE</location>');
    expect(xml).toContain('<jobtype>CONTRACT</jobtype>');
  });

  it('indeed: required fields, remote jobs', () => {
    const xml = renderJobFeed('indeed', [{ ...job, location: 'Remote' }]);
    for (const name of ['title', 'date', 'referencenumber', 'requisitionid', 'url', 'company', 'city', 'country', 'email', 'description']) expect(xml).toContain(`<${name}>`);
    expect(xml).toContain('<date>2026-12-01T00:00:00Z</date>');
    expect(xml).toContain('<remotetype>Fully remote</remotetype>');
  });

  it('no jobs: an empty source', () => {
    expect(renderJobFeed('stepstone', [])).toBe('<?xml version="1.0" encoding="utf-8"?>\n<source>\n</source>\n');
  });
});
