import { renderMarkdown } from '@schaffe/shared';

export function Markdown({ children }: { children: string }) {
  // renderMarkdown escapes HTML in the text
  return <div className="k-md" dangerouslySetInnerHTML={{ __html: renderMarkdown(children) }} />;
}
