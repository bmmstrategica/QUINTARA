import { EMBLEM, WORDMARK } from '@quintara/design-tokens';
import type { LogoShape } from '@quintara/design-tokens';

/** A logo outline, drawn in the colour of the surrounding text. With a label it is announced; without, it is hidden. */
function Shape({ shape, className, label }: { shape: LogoShape; className: string; label?: string }) {
  return (
    <svg className={className} viewBox={shape.viewBox} style={{ aspectRatio: `${shape.width} / ${shape.height}` }} focusable="false"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <path fill="currentColor" fillRule="evenodd" d={shape.d} />
    </svg>
  );
}

/** The Quintara emblem. */
export const Emblem = ({ className = '', label }: { className?: string; label?: string }) => <Shape shape={EMBLEM} className={`q-emblem ${className}`.trim()} label={label} />;
/** The QUINTARA wordmark. */
export const Wordmark = ({ className = '', label }: { className?: string; label?: string }) => <Shape shape={WORDMARK} className={`q-wordmark ${className}`.trim()} label={label} />;
