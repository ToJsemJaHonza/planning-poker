import { useCallback, useEffect, useState } from 'react';
import { db, ref, runTransaction } from '../firebase';
import { pendingEvictions } from '../events/sessionEviction';

const isCandidate = player => player && !player.isLeader && !player.disconnected
  && !player.replacedBy && player.role === 'player';

export function useCrownPass({ roomCode, playerId, players, syncedEvent, connected, canControl, busy }) {
  const [error, setError] = useState('');
  const [, refresh] = useState(0);
  const event = syncedEvent?.type === 'crownPick' ? syncedEvent : null;
  const candidates = Object.entries(players).filter(([, p]) => isCandidate(p))
    .sort((a, b) => a[1].joinedAt - b[1].joinedAt);
  const expiresAt = event?.expiresAt;
  const picking = connected && !busy && expiresAt > Date.now()
    && players[event.owner]?.isLeader && !players[event.owner].disconnected;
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
        if (action === 'open') {
          if (meta.pmRoulette || meta.roomStartCrowning || pendingEvictions(meta.sessionEvictions, now).length
            || !Object.values(room.players).some(isCandidate)
            || (['train', 'dbbPipeline', 'chicken', 'specialRound'].includes(current?.type) && current.expiresAt > now)) return;
          meta.syncedEvent = { type: 'crownPick', owner: playerId, startedAt: now, expiresAt: now + 60000 };
        } else {
          if (current?.type !== 'crownPick' || current.owner !== playerId || current.startedAt !== event?.startedAt) return;
          if (action === 'cancel') delete meta.syncedEvent;
          if (action === 'hover') {
            if (id && !isCandidate(room.players[id])) return;
            meta.syncedEvent = { ...current, target: id || null };
          }
        }
        return { ...room, meta };
      });
      if (!committed && action === 'open') setError('Wait for the current scene to finish, then try again.');
    } catch {
      setError('Could not update the room. Try again.');
    }
  }, [roomCode, playerId, connected, canControl, event?.startedAt]);

  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(() => refresh(n => n + 1), Math.max(0, expiresAt - Date.now() + 10));
    return () => clearTimeout(timer);
  }, [expiresAt]);
  useEffect(() => {
    if (picking && canControl && candidates.length === 0) act('cancel');
  }, [picking, canControl, candidates.length, act]);
  return { candidates, picking, act, error, target: event?.target };
}
