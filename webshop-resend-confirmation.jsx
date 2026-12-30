import { useState } from 'react';
import { useRetryCountdown } from './webshop-retry-countdown.js';

// Sends the order confirmation e-mail again. The API decides which orders allow it.
export function ResendConfirmation({ order, t }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [wait, startCountdown] = useRetryCountdown();

  async function send() {
    if (busy || wait > 0) return;
    setBusy(true);
    setResult(null);
    const response = await window.WSOrders.resendConfirmation(order.orderRef);
    if (response.retryAfter > 0) startCountdown(response.retryAfter);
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

// Only phone-recovered accounts without an address can add their first one.
// The confirmation endpoint always selects the verified address on the server.
export function VerifyConfirmationEmail({ order, t, onVerified }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const addingEmail = order.confirmationVerification === 'add';
  const [enteringCode, setEnteringCode] = useState(false);
  const [requestedEmail, setRequestedEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [seconds, startCountdown] = useRetryCountdown();

  function switchStep(showCode) {
    setEnteringCode(showCode);
    setCode('');
    setError('');
  }

  async function submit(confirm) {
    if (busy || (!confirm && (seconds > 0 || (addingEmail && !email.trim())))) return;
    setBusy(true);
    setError('');
    const response = await window.WSOrders.confirmationVerification(order.orderRef,
      confirm ? { code } : addingEmail ? { email: email.trim() } : {}, confirm);
    setBusy(false);
    if (response?.verified) return onVerified();
    if (response?.retryAfter) return startCountdown(response.retryAfter);
    if (!response?.ok) return setError(confirm ? 'verify.invalid' : 'verify.failed');
    setRequestedEmail(email.trim());
    switchStep(true);
    startCountdown(60);
  }

  return <form className="ws-resend" onSubmit={event => {event.preventDefault(); submit(enteringCode);}}>
    {!enteringCode && addingEmail &&
      <label>{t('verify.add')}<input type="email" required autoComplete="email" className="ws-acc__input"
        value={email} onChange={event => setEmail(event.target.value)} data-private="" data-clarity-mask="true"/></label>}
    {enteringCode && <label>{t('verify.enter')}<input inputMode="numeric" autoComplete="one-time-code" maxLength={6}
      pattern="[0-9]{6}" required className="ws-acc__input" data-private="" data-clarity-mask="true"
      value={code} onChange={event => setCode(event.target.value)}/></label>}
    <button className="ws-resend__btn" disabled={busy || (!enteringCode && seconds > 0)} type="submit">
      {t(enteringCode ? 'verify.confirm' : 'verify.request')}
    </button>
    {!enteringCode && <button type="button" className="ws-linkbtn" disabled={busy}
      onClick={() => switchStep(true)}>{t('verify.haveCode')}</button>}
    {enteringCode && addingEmail && <button type="button" className="ws-linkbtn" disabled={busy}
      onClick={() => switchStep(false)}>{t('verify.editEmail')}</button>}
    {enteringCode && (!addingEmail || (requestedEmail && requestedEmail === email.trim())) &&
      <button type="button" className="ws-linkbtn" disabled={busy || seconds > 0}
        onClick={() => submit(false)}>{t('verify.repeat')}</button>}
    {seconds > 0 && <small>{t('acc.orders.resendIn', { seconds })}</small>}
    {error && <p className="ws-resend__msg ws-resend__msg--err" role="alert">{t(error)}</p>}
  </form>;
}
