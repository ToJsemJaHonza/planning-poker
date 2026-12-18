/**
 * CharacterSprite — dumb renderer for one Character.
 *
 * Reads `character.position`, offsets by half-sprite (unified center-coord
 * convention, see characterLayout.js), and paints the underlying PM or
 * player sprite. Every animation update — position, facing, pose,
 * walkFrame, crown, bubble, hidden — flows in through the character model
 * mutated by tickCharacter; this component does not own any timers, refs,
 * or branching logic that could drift.
 */

import { memo, useMemo } from 'react';
import PmSprite from './PmSprite';
import PlayerFigure from './PlayerFigure';
import { InfinityGauntlet } from './room/TaskMagic';
import { SPRITE_W, SPRITE_H } from '../engine/characterLayout';

const PlayerPixels = memo(PlayerFigure);

/**
 * Translate a Character into the `model` prop shape that PmSprite's
 * ceremony branch consumes. PmSprite ceremony mode renders a
 * relatively-positioned sprite — exactly what the outer CharacterSprite
 * wrapper wants.
 */
function toPmModel(character) {
  const vw = typeof window === 'undefined' ? 1440 : window.innerWidth;
  const bubbleWidth = Math.min(320, vw - 24);
  const bubbleCenter = Math.max(bubbleWidth / 2 + 12, Math.min(vw - bubbleWidth / 2 - 12, character.position.x));
  // character.pose accepts: 'walk' | 'walk1' | 'walk2' | 'cast' | 'think'.
  // walk1/walk2 pin the sprite to a specific frame (used by ceremony phase
  // state). Bare 'walk' defers to character.walkFrame (used by idle, which
  // updates the frame from the thinking loop / tickCharacter).
  let pose = 'walk';
  let walkFrame = character.walkFrame;
  switch (character.pose) {
    case 'cast': pose = 'cast'; break;
    case 'think': pose = 'think'; break;
    case 'walk1': pose = 'walk'; walkFrame = 0; break;
    case 'walk2': pose = 'walk'; walkFrame = 1; break;
    default: pose = 'walk'; break;
  }
  return {
    mode: 'ceremony',
    walkFrame,
    pose,
    showSparkles: false,
    bubble: character.bubble?.text ?? '',
    showBubble: !!character.bubble,
    bubbleOpacity: character.bubble?.opacity ?? 1,
    bubbleWidth,
    bubbleOffset: (bubbleCenter - character.position.x) * (character.facingLeft ? -1 : 1),
    facingLeft: !!character.facingLeft,
    position: null,
    hammer: character.hammer || null,
  };
}

export default function CharacterSprite({ character, volunteer = -1, charged }) {
  const { position, zIndex, hidden, sprite } = character;
  const walking = character.action?.type === 'walkTo';
  const x = position.x - SPRITE_W / 2;
  const y = position.y - SPRITE_H / 2;

  const pmModel = useMemo(
    () => (sprite === 'pm' ? toPmModel(character) : null),
    // Re-derive on any visible state change. Object identity stays the
    // same because `character` is mutated in place, so we list the leaf
    // fields the PM renderer actually reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      sprite,
      character.pose,
      character.walkFrame,
      character.facingLeft,
      character.bubble?.text,
      character.bubble?.opacity,
      character.position.x,
      character.hammer?.angle,
    ],
  );

  // The runtime mutates characters in place. Pass the individual values
  // to memo so motion of one character cannot repaint a stationary roster.
  return <SpriteView id={character.id} sprite={sprite} x={x} y={y}
    zIndex={zIndex} hidden={hidden} rotation={character.rotation} walking={walking}
    pmModel={pmModel} facingLeft={character.facingLeft} className={character.className}
    name={character.name} volunteer={volunteer} charged={charged}
    walkFrame={walking && volunteer < 0 ? character.walkFrame : null}
    pose={volunteer >= 0 ? (charged ? 'hips' : 'volunteer')
      : character.pose === 'walk1' || character.pose === 'walk2' ? null : character.pose}
    fukEyes={volunteer < 0 && !!character.fukEyes}
    stressStage={volunteer < 0 ? character.stressStage || 0 : 0} />;
}

const SpriteView = memo(function SpriteView({
  id, sprite, x, y, zIndex, hidden, rotation, walking, pmModel, facingLeft,
  className, name, volunteer, charged, walkFrame, pose, fukEyes, stressStage,
}) {
  return (
    <div
      data-character-id={id}
      data-character-sprite={sprite}
      data-motion={walking ? 'walking' : 'idle'}
      style={{
        position: 'fixed',
        left: 0,
        top: 0,
        transform: `translate(${x}px, ${y}px)${rotation ? ` rotate(${rotation}deg)` : ''}`,
        zIndex: zIndex ?? 50,
        visibility: hidden ? 'hidden' : 'visible',
        pointerEvents: 'none',
        imageRendering: 'pixelated',
        willChange: 'transform',
      }}
    >
      {sprite === 'pm' ? (
        <><PmSprite model={pmModel} /><InfinityGauntlet /></>
      ) : (
        <div
          style={{
            width: SPRITE_W,
            height: SPRITE_H,
            transform: facingLeft ? 'scaleX(-1)' : 'scaleX(1)',
            transformOrigin: 'center center',
          }}
        >
          <div className={volunteer < 0 ? className || undefined : charged ? 'crown-aura charging' : 'crown-aura'}
            style={volunteer < 0 ? undefined : { '--offset': -volunteer * 170 + 'ms' }}>
            {charged && <><i/><i/><i/></>}
            <div data-pixel-gait>
              <PlayerPixels name={name || 'anon'} walkFrame={walkFrame}
                pose={pose} fukEyes={fukEyes} stressStage={stressStage} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
