import { useEffect, useState } from 'react';

// A backgrounded tab may skip timer ticks. Always count from the deadline.
export function useRetryCountdown() {
  const [retryAt, setRetryAt] = useState(0);
  const [seconds, setSeconds] = useState(0);

  function start(delay) {
    setRetryAt(Date.now() + delay * 1000);
    setSeconds(Math.ceil(delay));
  }

  useEffect(() => {
    if (!retryAt) return;
    function refresh() {
      const remaining = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
      setSeconds(remaining);
      if (!remaining) setRetryAt(0);
    }
    const timer = setInterval(refresh, 1000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    refresh();
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [retryAt]);

  return [seconds, start];
}
