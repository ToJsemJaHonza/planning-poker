import { useEffect } from 'react';

const calls = [
  'I’ll cancel the daily!', 'I brought snacks!', 'No more scope creep!',
  'I’ll write the tickets!', 'I can tame Jira!', 'I’ll take the blame!',
  'I read the docs!', 'Free coffee for all!',
];
const boosts = ['I feel it...', 'Scope locked!', 'Ready to ship!', 'Sprint power 9001!'];

export function CrownCandidate({ pass, id, name, index }) {
  const charged = pass.target === id;
  const label = charged ? boosts[pass.level - 1] : calls[index % calls.length];
  return <div data-candidate={name} data-charged={charged || undefined}>
    <span className="crown-call">{label}</span>
    {pass.canControl && <button className="crown-hit" aria-label={'Crown ' + name}
      onPointerEnter={() => pass.act('hover', id)}
      onPointerLeave={() => pass.act('hover')}
      onFocus={() => pass.act('hover', id)}
      onBlur={() => pass.act('hover')}
    />}
  </div>;
}

export default function CrownPass({ pass, canControl }) {
  const { act } = pass;
  useEffect(() => {
    if (!canControl) return;
    const escape = e => { if (e.key === 'Escape') act('cancel'); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [act, canControl]);
  return <div data-phase-bar className="pass-instructions">
    <span role="status">{canControl ? 'Pick the next leader' : 'The leader is choosing a successor'}</span>
    {canControl && <button className="pass-button" onClick={() => act('cancel')}>Cancel</button>}
  </div>;
}
