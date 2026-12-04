/**
 * A description as staff wrote it: the first paragraph set large as the story, and any paragraphs after a blank
 * line (a programme, what is included) as ordinary text, keeping their line breaks.
 */
export function Story({ text }: { text: string }) {
  const [lead, ...rest] = text.trim().split(/\n\s*\n/);
  return (
    <>
      <p className="story">{lead}</p>
      {rest.map((para, i) => <p key={i} className="story-more">{para}</p>)}
    </>
  );
}
