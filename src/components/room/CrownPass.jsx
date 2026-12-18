import { useEffect, useRef } from 'react';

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
      onClick={() => pass.act('choose', id)}
      onPointerEnter={() => pass.act('hover', id)}
      onPointerLeave={() => pass.act('release', id)}
      onPointerCancel={() => pass.act('release', id)}
      onFocus={() => pass.act('hover', id)}
      onBlur={() => pass.act('release', id)}
    />}
  </div>;
}

export function LeaderChoice({ pass, revealed }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="crown-pass" aria-labelledby="leader-choice"
    onCancel={e => { e.preventDefault(); pass.act('player'); }}>
    <h2 id="leader-choice">You have the crown!</h2>
    <p>Want to keep voting?</p>
    <p>{revealed ? 'Revealed results will stay the same.' : 'PM only removes your vote from this round.'}</p>
    <div className="pass-roles">
      <button className="pass-button" onClick={() => pass.act('player')}>Player + PM</button>
      <button className="pass-button" onClick={() => pass.act('pm')}>PM only</button>
    </div>
    {pass.error && <p role="alert">{pass.error}</p>}
  </dialog>;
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
