import { useCallback, useEffect, useMemo, useState } from 'react';
import { db, ref, runTransaction } from '../firebase';
import { pendingEvictions } from '../events/sessionEviction';
import { compareSeats } from '../engine/visibleRoster';
import { buildCeremonyPayload, isStalePayload } from '../events/slotMachine';

const isCandidate = player => player && !player.isLeader && !player.disconnected
  && !player.replacedBy && player.role === 'player';

export function useCrownPass({ roomCode, playerId, players, syncedEvent, connected, canControl, busy }) {
  const [error, setError] = useState('');
  const [, refresh] = useState(0);
  const event = syncedEvent?.type === 'crownPick' ? syncedEvent : null;
  // Cards and animated figures share eligibility and stagger order.
  const candidates = useMemo(() => new Map(Object.entries(players)
    .filter(([, p]) => isCandidate(p))
    .sort(compareSeats)
    .map(([id], index) => [id, index])), [players]);
  const expiresAt = event?.expiresAt;
  // A socket disconnect only marks the seat offline. Let one remaining
  // player release the scene, without cancelling a later pick or delivery.
  const abandoned = connected && event && players[event.owner]?.disconnected
    && candidates.get(playerId) === 0;
  useEffect(() => {
    if (!abandoned) return;
    runTransaction(ref(db, `rooms/${roomCode}`), room => {
      const current = room?.meta?.syncedEvent;
      if (current?.type !== 'crownPick' || current.startedAt !== event.startedAt
        || current.owner !== event.owner || !room.players?.[current.owner]?.disconnected) return;
      const meta = { ...room.meta };
      delete meta.syncedEvent;
      return { ...room, meta };
    }, { applyLocally: false }).catch(() => { /* Reconnect and TTL also clear the pick. */ });
  }, [abandoned, roomCode, event?.owner, event?.startedAt]);
  const picking = connected && !busy && expiresAt > Date.now()
    && players[event.owner]?.isLeader && !players[event.owner].disconnected;
  const target = picking && isCandidate(players[event.target]) ? event.target : null;
  const chargeAt = target && event.chargeAt;
  const elapsed = chargeAt ? Math.max(0, Date.now() - chargeAt) : 0;
  const level = Math.min(4, 1 + Math.floor(elapsed / 1100));
  // Only the three level changes need a render. Hover itself is a single
  // shared write, even if the pointer stays on a candidate for a minute.
  useEffect(() => {
    if (!chargeAt || level === 4) return;
    const timer = setTimeout(() => refresh(n => n + 1), Math.max(0, chargeAt + level * 1100 - Date.now() + 10));
    return () => clearTimeout(timer);
  }, [chargeAt, level]);
  const act = useCallback(async (action, id) => {
    if (!canControl || !connected) return;
    setError('');
    try {
      const now = Date.now();
      const { committed } = await runTransaction(ref(db, `rooms/${roomCode}`), room => {
        const owner = room?.players?.[playerId];
        if (!owner?.isLeader || owner.disconnected || owner.replacedBy) return;
        const meta = { ...room.meta };
        const current = meta.syncedEvent;
        if (action === 'player' || action === 'pm') {
          if (owner.role !== 'choosing') return;
          const next = { ...owner, role: action };
          if (action === 'pm') {
            if (meta.phase === 'revealed') next.role = 'pmNext';
            else {
              next.vote = next.voteFe = next.voteBe = null;
              if (meta.shameTimer?.holdoutId === playerId) delete meta.shameTimer;
            }
          }
          return { ...room, meta, players: { ...room.players, [playerId]: next } };
        }
        if (action === 'open') {
          // All viewers may have closed their windows before cleanup.
          // Retire only a stale ceremony in the same write as selection.
          if (meta.pmRoulette && isStalePayload(meta.pmRoulette, now)) delete meta.pmRoulette;
          if (meta.pmRoulette || meta.roomStartCrowning || pendingEvictions(meta.sessionEvictions, now).length
            || !Object.values(room.players).some(isCandidate)
            || (['train', 'dbbPipeline', 'chicken', 'specialRound'].includes(current?.type) && current.expiresAt > now)) return;
          meta.syncedEvent = { type: 'crownPick', owner: playerId, startedAt: now, expiresAt: now + 60000 };
        } else {
          if (current?.type !== 'crownPick' || current.owner !== playerId || current.startedAt !== event?.startedAt) return;
          if (action === 'cancel') delete meta.syncedEvent;
          if (action === 'choose') {
            const winner = room.players[id];
            if (current.expiresAt <= now || !isCandidate(winner) || meta.pmRoulette
              || meta.roomStartCrowning || pendingEvictions(meta.sessionEvictions, now).length) return;
            const ceremony = buildCeremonyPayload({
              players: { [playerId]: owner, [id]: winner },
              outgoingLeader: { id: playerId, data: owner }, now,
            });
            meta.pmRoulette = { ...ceremony, manual: true };
            delete meta.syncedEvent;
          }
          if (action === 'hover') {
            if (current.expiresAt <= now || !isCandidate(room.players[id]) || current.target === id) return;
            meta.syncedEvent = { ...current, target: id, chargeAt: now };
          }
          if (action === 'release') {
            // An old focus or pointer exit must not cancel a newer target.
            if (!current.target || current.target !== id) return;
            meta.syncedEvent = { ...current, target: null, chargeAt: null };
          }
        }
        return { ...room, meta };
      });
      if (!committed && action === 'open') setError('Wait for the current scene to finish, then try again.');
      if (!committed && action === 'choose') setError('That player is unavailable. Pick another player.');
    } catch {
      setError('Could not update the room. Try again.');
    }
  }, [roomCode, playerId, connected, canControl, event?.startedAt]);

  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(() => refresh(n => n + 1), Math.max(0, expiresAt - Date.now() + 10));
    return () => clearTimeout(timer);
  }, [expiresAt]);
  // Removing a candidate from the DOM does not fire pointerleave. Clear
  // their charge in storage before the same seat can return.
  const missingTarget = picking && !target && event.target;
  useEffect(() => {
    if (!picking || !canControl) return;
    if (candidates.size === 0) act('cancel');
    else if (missingTarget) act('release', missingTarget);
  }, [picking, canControl, candidates.size, missingTarget, act]);
  return { candidates, picking, act, error, canControl, target, level: target ? level : undefined };
}
