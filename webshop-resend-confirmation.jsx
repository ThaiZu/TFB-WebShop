import { useEffect, useState } from 'react';

// Sends the order confirmation e-mail again: a discreet link on the details line.
// The API decides which orders allow it.
export function ResendConfirmation({ order, t }) {
  const [state, setState] = useState('idle');
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const wait = Math.max(0, Math.ceil((retryAt - now) / 1000));

  useEffect(() => {
    if (retryAt <= Date.now()) return undefined;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= retryAt) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAt]);

  async function send() {
    if (state === 'busy' || Date.now() < retryAt) return;
    setState('busy');
    const response = await window.WSOrders.resendConfirmation(order.orderRef);
    setNow(Date.now());
    if (!response.ok && response.retryAfter > 0) setRetryAt(Date.now() + response.retryAfter * 1000);
    // A throttled request is not a failure: the countdown explains it.
    setState(response.ok ? 'sent' : response.retryAfter > 0 ? 'idle' : 'failed');
  }

  return <span className="ws-resend" role="status">
    {state === 'sent' ? <span className="ws-resend__ok">{t('acc.orders.resendSent')}</span> : <>
      {state === 'failed' && <span className="ws-resend__err">{t('acc.orders.resendError')}</span>}
      <button type="button" className="ws-resend__btn" disabled={state === 'busy' || wait > 0} onClick={send}>
        {state === 'busy' ? t('ui.sending') : wait > 0 ? t('acc.orders.resendIn', { seconds: wait })
          : t(state === 'failed' ? 'acc.orders.resendRetry' : 'acc.orders.resend')}
      </button></>}
  </span>;
}
