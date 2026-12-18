import { useState, useEffect } from 'react';
import { pixel } from './styles';

const LIFETIME_MS = 4500;

export default function LeaderBanner({ leaderChangedAt, isLeader, currentLeaderName }) {
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    if (!leaderChangedAt) return;
    // A refresh or a late arrival joins the same fade as the other windows.
    const elapsed = Math.max(0, Date.now() - leaderChangedAt);
    if (elapsed >= LIFETIME_MS) return;
    setNotice({ leaderChangedAt, elapsed });
    const t = setTimeout(() => setNotice(null), LIFETIME_MS - elapsed);
    return () => clearTimeout(t);
  }, [leaderChangedAt]);

  if (!notice || notice.leaderChangedAt !== leaderChangedAt || !currentLeaderName) return null;

  return (
    <div key={leaderChangedAt} style={{ ...styles.leaderBanner, animationDelay: `-${notice.elapsed}ms` }}
      data-testid="leader-banner">
      <span style={styles.leaderBannerText}>
        👑 {isLeader ? 'You are now the leader' : `${currentLeaderName} is now the leader`}
      </span>
    </div>
  );
}

const styles = {
  leaderBanner: {
    position: 'fixed',
    top: 5,
    left: '50%',
    transform: 'translateX(-50%)',
    width: 'max-content',
    maxWidth: 'min(94vw, max(320px, 100vw - 600px))',
    textAlign: 'center',
    overflowWrap: 'anywhere',
    background: '#2a2a3a',
    border: '4px solid #d4a853',
    color: '#d4a853',
    padding: '10px 18px',
    fontSize: '0.7rem',
    fontFamily: pixel,
    boxShadow: '4px 4px 0 #b8922e',
    zIndex: 190,
    letterSpacing: '1px',
    pointerEvents: 'none',
    animation: `specialFade ${LIFETIME_MS}ms ease-in-out forwards`,
  },
  leaderBannerText: {
    fontFamily: pixel,
  },
};
