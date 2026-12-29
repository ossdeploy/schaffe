import { strToU8, zipSync } from 'fflate';

export interface ManifestOptions {
  version?: '1.2' | '2004';
  mastery?: number;
  scos?: number;
  href?: string;
}

export function manifest({ version = '1.2', mastery, scos = 1, href = 'course/index.html?x=1' }: ManifestOptions = {}): string {
  const rules =
    mastery === undefined
      ? ''
      : version === '1.2'
        ? `<adlcp:masteryscore>${mastery}</adlcp:masteryscore>`
        : `<imsss:sequencing><imsss:objectives><imsss:primaryObjective satisfiedByMeasure="true"><imsss:minNormalizedMeasure>${mastery / 100}</imsss:minNormalizedMeasure></imsss:primaryObjective></imsss:objectives></imsss:sequencing>`;
  const n = Array.from({ length: scos }, (_, i) => i);
  return `<?xml version="1.0"?><manifest identifier="m" xmlns:adlcp="a" xmlns:imsss="s"><metadata><schema>ADL SCORM</schema><schemaversion>${version === '1.2' ? '1.2' : '2004 4th Edition'}</schemaversion></metadata>
  <organizations default="o"><organization identifier="o"><title>T</title>${n.map((i) => `<item identifier="i${i}" identifierref="r${i}"><title>Lesson</title>${rules}</item>`).join('')}</organization></organizations>
  <resources>${n.map((i) => `<resource identifier="r${i}" type="webcontent" adlcp:scormtype="sco" href="${href}"/>`).join('')}</resources></manifest>`;
}

export const scormZip = (options?: ManifestOptions, files: Record<string, string> = { 'course/index.html': '<h1>Course</h1>', 'course/clip.mp4': '0123456789' }): Buffer =>
  Buffer.from(zipSync(Object.fromEntries(Object.entries({ 'imsmanifest.xml': manifest(options), ...files }).map(([k, v]) => [k, strToU8(v)]))));
