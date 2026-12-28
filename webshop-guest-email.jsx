import { useState } from 'react';

// Optional confirmation e-mail for an order placed without an account.
// Shown only when the API says that it can send it (order.canEmailConfirmation).
export function GuestEmail({ orderRef }) {
  const t = window.WSI18n.t;
  const [email, setEmail] = useState('');
  const [state, setState] = useState('idle');
  async function send(event) {
    event.preventDefault();
    if (state === 'busy') return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setState('invalid'); return; }
    setState('busy');
    const result = await window.WSOrders.emailConfirmation(orderRef, email.trim());
    setState(result.ok ? 'sent' : 'error');
  }
  return <section className="ws-recover ws-guest-email" data-private="" data-clarity-mask="true">
    <h3>{t('confirmation.emailTitle')}</h3>
    {state === 'sent' ? <p role="status" className="ws-guest-email__ok">{t('acc.orders.resendSent')}</p>
      : <form className="ws-form" onSubmit={send} noValidate>
        <label className="ws-field"><span>{t('confirmation.emailField')}</span>
          <input type="email" autoComplete="email" maxLength={255} placeholder={t('confirmation.emailPlaceholder')} value={email} aria-invalid={state === 'invalid'}
            onChange={event => { setEmail(event.target.value); setState('idle'); }}/></label>
        {['invalid', 'error'].includes(state) && <p className="ws-form__err" role="alert">{t(state === 'invalid' ? 'error.email' : 'acc.orders.resendError')}</p>}
        <button className="ws-guest-email__send" type="submit" disabled={state === 'busy'}>{t(state === 'busy' ? 'ui.sending' : 'confirmation.emailSend')}</button>
      </form>}
  </section>;
}
