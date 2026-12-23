import { useEffect, useState } from 'react';

// Sends the order confirmation e-mail again. The API decides which orders allow it.
export function ResendConfirmation({ order, t }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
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
    if (busy || Date.now() < retryAt) return;
    setBusy(true);
    setResult(null);
    const response = await window.WSOrders.resendConfirmation(order.orderRef);
    setNow(Date.now());
    if (response.retryAfter > 0) setRetryAt(Date.now() + response.retryAfter * 1000);
    // A throttled request is not a failure: the countdown explains it.
    setResult(response.ok ? { ok: true, email: response.email || order.confirmationEmail }
      : response.retryAfter > 0 ? null : { ok: false });
    setBusy(false);
  }

  const failed = result?.ok === false;
  let message = order.confirmationEmail ? t('acc.orders.resendTo', { email: order.confirmationEmail }) : '';
  if (failed) message = t('acc.orders.resendError');
  else if (result?.ok) message = result.email ? t('acc.orders.resendSentTo', { email: result.email }) : t('acc.orders.resendSent');

  return <div className="ws-resend">
    <button type="button" className="ws-resend__btn" disabled={busy || wait > 0} onClick={send}>
      <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>
      <span>{busy ? t('ui.sending') : wait > 0 ? t('acc.orders.resendIn', { seconds: wait })
        : t(failed ? 'acc.orders.resendRetry' : 'acc.orders.resend')}</span>
    </button>
    <p className={'ws-resend__msg' + (failed ? ' ws-resend__msg--err' : result?.ok ? ' ws-resend__msg--ok' : '')}
      role="status" data-private="" data-clarity-mask="true">{message}</p>
  </div>;
}
