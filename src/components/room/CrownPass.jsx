import { useLayoutEffect, useRef } from 'react';
import PlayerFigure from '../PlayerFigure';

const calls = ['Pick me!', 'Me! Me!', 'Please!', 'My turn!'];

export default function CrownPass({ pass, canControl }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="crown-pass" aria-labelledby="pass-title"
      onCancel={e => { e.preventDefault(); if (canControl) pass.act('cancel'); }}>
      <h2 id="pass-title">Pass the Crown</h2>
      <p>{canControl ? 'Pick the next leader' : 'The leader is choosing a successor'}</p>
      {canControl && <button className="pass-button pass-cancel" onClick={() => pass.act('cancel')}>Cancel</button>}
      <div className="crown-contenders">
        {pass.candidates.map(([id, player], i) => {
          const charged = pass.target === id;
          const Tag = canControl ? 'button' : 'div';
          const controls = canControl ? {
            'aria-label': 'Crown ' + player.name,
            onPointerEnter: () => pass.act('hover', id),
            onPointerLeave: () => pass.act('hover'),
            onFocus: () => pass.act('hover', id),
            onBlur: () => pass.act('hover'),
          } : {};
          return <Tag key={id} {...controls} className="crown-candidate"
            data-candidate={player.name} data-charged={charged || undefined} style={{ '--offset': -i * 170 + 'ms' }}>
            <span className="crown-call">{charged ? 'POWER UP!' : calls[i % calls.length]}</span>
            <div className="crown-aura">
              {charged && <><i/><i/><i/></>}
              <PlayerFigure name={player.name} pose={charged ? 'hips' : 'volunteer'} />
            </div>
            <span className="crown-tag">{player.name}</span>
          </Tag>;
        })}
      </div>
      {pass.error && <p role="alert">{pass.error}</p>}
    </dialog>
  );
}
