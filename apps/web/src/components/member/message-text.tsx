import { Fragment } from 'react';

/**
 * Renders assistant text with paragraph breaks and simple "- " lists. The
 * reply is untrusted model output, so it is rendered as text, never as HTML.
 */
export function MessageText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <>
      {blocks.map((block, index) => {
        const lines = block.split('\n');
        const items = lines.filter((line) => line.startsWith('- '));
        const lead = lines.filter((line) => !line.startsWith('- '));
        return (
          <Fragment key={index}>
            {lead.length > 0 && (
              <p className={index > 0 ? 'mt-3' : undefined}>
                {lead.map((line, lineIndex) => (
                  <Fragment key={lineIndex}>
                    {lineIndex > 0 && <br />}
                    {items.length > 0 && lineIndex === 0 ? (
                      <span className="font-semibold">{line}</span>
                    ) : (
                      line
                    )}
                  </Fragment>
                ))}
              </p>
            )}
            {items.length > 0 && (
              <ul className="mt-1.5 list-disc space-y-1 pl-5 marker:text-ink-faint">
                {items.map((item, itemIndex) => (
                  <li key={itemIndex}>{item.slice(2)}</li>
                ))}
              </ul>
            )}
          </Fragment>
        );
      })}
    </>
  );
}
