import { useRef } from 'react';
import { useColorScheme } from 'react-native';

import { radii, resolveTheme, spacing, typography } from '@/theme/tokens';

const topics = [
  ['privacy', 'Privacy', 'This browser keeps a local copy of your records. When you sign in, your records can sync to your account. The full privacy notice is under review.'],
  ['terms', 'Terms', 'Terms of use have not been published yet.'],
  ['health', 'Not medical advice', 'Training and food suggestions are for general information. For personal medical advice, speak with a qualified health professional.'],
] as const;

// The signed-out web gate sits outside the router. Native HTML dialogs keep focus
// inside the notice and return it to the link without navigating away from sign-in.
export function WelcomeLinks() {
  return (
    <nav aria-label="About JIEN" style={{ display: 'flex', flexWrap: 'wrap', columnGap: spacing.lg }}>
      {topics.map(([id, label, body]) => <Notice key={id} id={id} label={label} body={body} />)}
    </nav>
  );
}

function Notice({ id, label, body }: { id: string; label: string; body: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { colors } = resolveTheme(useColorScheme());
  return (
    <>
      <a href={'#' + id} aria-haspopup="dialog" onClick={(event) => {
        event.preventDefault();
        ref.current?.showModal();
      }} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, minWidth: 44,
        color: colors.accent, font: '500 14px/20px system-ui', textUnderlineOffset: 3 }}>
        {label}
      </a>
      <dialog id={id} ref={ref} aria-labelledby={id + '-title'} style={{
        background: colors.surface, color: colors.text, border: 'none', borderRadius: radii.card,
        width: 'min(400px, 88vw)', boxSizing: 'border-box', padding: spacing.xl, font: '16px/24px system-ui',
      }}>
        <h2 id={id + '-title'} style={{ margin: 0, fontSize: typography.section.fontSize }}>{label}</h2>
        <p>{body}</p>
        <button type="button" onClick={() => ref.current?.close()} style={{
          background: colors.accent, color: colors.textOnAccent, border: 'none', borderRadius: radii.control,
          minHeight: 44, width: '100%', font: 'inherit', cursor: 'pointer',
        }}>Close</button>
      </dialog>
    </>
  );
}
