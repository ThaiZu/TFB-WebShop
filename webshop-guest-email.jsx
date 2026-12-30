import { useRef, useState } from 'react';
import { useRetryCountdown } from './webshop-retry-countdown.js';

export function GuestEmail({ orderRef, order }) {
  const t = window.WSI18n.t;
  const [email, setEmail] = useState('');
  const [state, setState] = useState('idle');
  const [wait, startCountdown] = useRetryCountdown();
  const submitting = useRef(false);
  if (order?.orderRef !== orderRef || order?.payment?.status !== 'paid' ||
      order?.canEmailConfirmation !== true || !window.WSOrders.isGuestOrder(orderRef)) return null;
  async function send(event) {
    event.preventDefault();
    if (submitting.current || wait > 0) return;
    const address = email.trim();
    const field = event.currentTarget.querySelector('input');
    if (!field.validity.valid || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ||
        address.includes('..') || address.startsWith('.') || address.includes('.@')) {
      setState('invalid');
      return;
    }
    submitting.current = true;
    setState('busy');
    try {
      const result = await window.WSOrders.emailConfirmation(orderRef, address);
      if (result.ok || result.unavailable) {
        setEmail('');
        setState(result.ok ? 'sent' : 'unavailable');
      } else if (result.retryAfter) {
        startCountdown(result.retryAfter);
        setState('idle');
      } else setState(result.invalid ? 'invalid' : 'error');
    } catch {
      setState('error');
    } finally {
      submitting.current = false;
    }
  }
  return <section className="ws-recover ws-guest-email" data-private="" data-clarity-mask="true">
    <h3>{t('confirmation.emailTitle')}</h3>
    {state === 'unavailable' ? <p role="status">{t('confirmation.emailUnavailable')}</p>
      : state === 'sent' ? <p role="status" className="ws-guest-email__ok">{t('acc.orders.resendSent')}</p>
      : <form className="ws-form" onSubmit={send} noValidate>
        <label className="ws-field"><span>{t('confirmation.emailField')}</span>
          <input type="email" autoComplete="email" maxLength={254} placeholder={t('confirmation.emailPlaceholder')}
            readOnly={state === 'busy'} value={email} aria-invalid={state === 'invalid'}
            onChange={event => { setEmail(event.target.value); setState('idle'); }}/></label>
        <p>{t('confirmation.emailPrivacy')}</p>
        {['invalid', 'error'].includes(state) && <p className="ws-form__err" role="alert">{t(state === 'invalid' ? 'error.email' : 'confirmation.emailUnknown')}</p>}
        <button className="ws-guest-email__send" type="submit" disabled={state === 'busy' || wait > 0}>
          {state === 'busy' ? t('ui.sending') : wait > 0 ? t('acc.orders.resendIn', { seconds: wait }) : t('confirmation.emailSend')}
        </button>
      </form>}
  </section>;
}
