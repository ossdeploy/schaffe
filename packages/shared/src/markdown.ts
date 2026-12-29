import { micromark } from 'micromark';

/**
 * Markdown (job descriptions, job postings) → HTML that is safe to embed: micromark escapes HTML in the text and drops
 * `javascript:` links by default. Single line breaks are kept, as people expect from a text field.
 */
export const renderMarkdown = (text: string): string =>
  micromark(
    text
      .trim()
      .replace(/\r\n?/g, '\n')
      .replace(/([^\n])\n(?!\n)/g, '$1  \n'),
  );
