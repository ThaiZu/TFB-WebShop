import { acceptedTotalMinor } from './webshop-order-lines.js';
import { orderStatusName } from './webshop-order-status.js';
import { analyticsPurchase } from './webshop-analytics.js';
import { ClosedGuestOrder, closedGuestStatus, OrderSummary, RecoverPoints } from './webshop-order-confirmation.jsx';
import { GuestEmail } from './webshop-guest-email.jsx';
import { useEffect, useState } from 'react';
import { StripeEmbeddedPayment } from './webshop-stripe-embedded.jsx';

const validReference = value => /^WEB-\d+-\d{8}-[A-F0-9]{6}$/.test(value || '') ? value : '';

const retryable = ['unpaid', 'expired', 'not_started', 'failed'];

async function readPayment(orderRef) {
  let status;
  try {
    status = await window.WSOrders.paymentStatus(orderRef);
  } catch (error) {
    // Stripe also returns 409 for other conflicts. Only the authenticated
    // order read can confirm cancellation. Keep unknown payments resumable.
    if (error.httpStatus !== 409 || !window.WSOrders.isGuestOrder(orderRef)) throw error;
    const result = await window.WSOrders.get(orderRef);
    if (result?.orderRef !== orderRef || closedGuestStatus(result) !== 'cancelled') throw error;
    return { status: { status: 'cancelled', orderRef }, result };
  }
  return { status, result: await window.WSOrders.get(orderRef) };
}

export function StripeReturnDialog({shops = [], onRecover, signedIn}) {
  const t = window.WSI18n.t;
  const [reference, setReference] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return ['return', 'cancel'].includes(params.get('stripe')) ? validReference(params.get('orderRef')) : '';
  });
  const [checkoutSession, setCheckoutSession] = useState(null);
  useEffect(() => {
    // Consume the return URL once; saved pending payments remain available on demand.
    const url = new URL(window.location.href);
    const returnedRef = validReference(url.searchParams.get('orderRef'));
    if (returnedRef && ['return', 'cancel'].includes(url.searchParams.get('stripe'))) {
      try { sessionStorage.setItem('ws.lastPay', returnedRef); } catch (_) {}
      url.searchParams.delete('stripe'); url.searchParams.delete('orderRef');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
    const recover = event => {
      const ref = validReference(event.detail?.orderRef);
      if (ref) {
        const url = new URL(window.location.href);
        if (url.searchParams.get('orderRef') === ref && ['return', 'cancel'].includes(url.searchParams.get('stripe'))) {
          url.searchParams.delete('stripe'); url.searchParams.delete('orderRef');
          window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
        }
        setCheckoutSession(window.WSOrders.isOnPageCheckout(event.detail?.session) ? event.detail.session : null);
        setReference(ref);
      }
    };
    const logout = () => { setCheckoutSession(null); setReference(''); const url = new URL(window.location.href); url.searchParams.delete('stripe'); url.searchParams.delete('orderRef'); window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash); };
    const openVouchers=()=>{setCheckoutSession(null);setReference('');};
    window.addEventListener('ws:open-vouchers',openVouchers);
    window.addEventListener('ws:stripe-recovery', recover);
    window.addEventListener('ws:payment-logout', logout);
    return () => { window.removeEventListener('ws:open-vouchers',openVouchers);window.removeEventListener('ws:stripe-recovery', recover); window.removeEventListener('ws:payment-logout', logout); };
  }, []);
  const close = () => {
    setCheckoutSession(null);
    setReference('');
    const url = new URL(window.location.href);
    url.searchParams.delete('stripe'); url.searchParams.delete('orderRef');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  };
  if (!reference) {
    const pending = signedIn ? [] : window.WSOrders.pendingGuestOrders();
    if (!pending.length) return null;
    // A user action opens status reconciliation only. Retrying payment is a
    // separate action, available once Stripe confirms the order is unpaid.
    return <aside className="ws-resume-payment">
      {pending.map(ref => <button key={ref} type="button" onClick={() => {
        if (window.WSOrders.pendingGuestOrders().includes(ref)) setReference(ref);
      }}>{t('quick.pendingPayment')}{pending.length > 1 && <span> · {ref}</span>}</button>)}
    </aside>;
  }
  const shop = shops.find(item => Number(item.id) === Number(reference.split('-')[1]));
  return <div className="ws-office-overlay"><section className="ws-office-modal ws-order-confirmation" role="dialog" aria-modal="true" aria-labelledby="ws-stripe-return-title">
    <div className="ws-office-heading"><h2 id="ws-stripe-return-title">{t('acc.orders.payment')}</h2><button type="button" onClick={close} aria-label={t('common.close2')}>×</button></div>
    {checkoutSession ? <StripeEmbeddedPayment session={checkoutSession} orderRef={reference} onComplete={() => setCheckoutSession(null)}/> : <StripePaymentStatus key={reference} orderRef={reference} shop={shop} onRecover={onRecover && (() => {close(); onRecover(reference);})}/>}
  </section></div>;
}

export function StripePaymentStatus({ orderRef, onUpdated, shop, onRecover, showSummary = true }) {
  const t = window.WSI18n.t;
  const [order, setOrder] = useState(null);
  const [payment, setPayment] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let alive = true, timer, count = 0;
    setBusy(true); setError(false);
    const check = async () => {
      try {
        const {status, result} = await readPayment(orderRef);
        if (!result || result.orderRef !== orderRef || (status.orderRef != null && status.orderRef !== orderRef)) {
          throw new Error('Order unavailable');
        }
        // A quick order is paid in full via Stripe. Never show a success
        // or offer a second payment when the two responses disagree.
        const closed = closedGuestStatus(result);
        if (!closed && window.WSOrders.isGuestOrder(orderRef)) {
          const cents = Math.round(Number(result.total) * 100);
          const accepted = acceptedTotalMinor(orderRef);
          const missingAmount = status.status === 'not_started' && status.amountMinor == null;
          if (!Number.isFinite(result.total) || !Number.isSafeInteger(cents) || cents <= 0 ||
              Math.abs(result.total * 100 - cents) > 1e-6 ||
              (accepted !== null && accepted !== cents) ||
              orderStatusName(result.status) === 'unknown' ||
              (!missingAmount && status.amountMinor !== cents) ||
              (status.currency !== undefined && status.currency !== 'eur') ||
              result.payment?.method !== 'stripe' ||
              !['pending', 'paid'].includes(result.payment.status) ||
              (status.status === 'paid') !== (result.payment.status === 'paid')) {
            throw new Error('Inconsistent guest payment');
          }
        }
        if (!alive) return;
        setPayment(status); setOrder(result); setBusy(false);
        onUpdated?.(result);
        if (!closed && status.status === 'paid') analyticsPurchase({ ...result, payment: { method: 'stripe', status: 'paid' } },
          Number.isSafeInteger(status.amountMinor) ? status.amountMinor / 100 : undefined);
        try { sessionStorage.setItem('ws.lastPay', orderRef); } catch (_) {}
        if (closed || status.status === 'paid' || result.payment?.status === 'paid' || result.status === 'cancelled') {
          window.WSOrders.finishPayment(orderRef);
        }
        if (!closed && result.payment?.status !== 'paid' && ['pending', 'processing'].includes(status.status) && ++count < 5) timer = setTimeout(check, 2500);
      } catch (_) { if (alive) { setOrder(null); setPayment(null); setError(true); setBusy(false); } }
    };
    check();
    return () => { alive = false; clearTimeout(timer); };
  }, [orderRef, revision]);
  const closed = closedGuestStatus(order);
  if (closed) return <ClosedGuestOrder status={closed} orderRef={orderRef}/>;
  const status = order?.payment?.status === 'paid' ? 'paid' : payment?.status;
  return <div className="ws-stripe-status">
    {busy && <p role="status">{t('stripe.checking')}</p>}
    {error && <p role="alert">{t('stripe.statusUnknown')} {t('confirmation.reference')} <strong>{orderRef}</strong></p>}
    {!error && !busy && status && <div className={'ws-order-result' + (status === 'paid' ? ' ws-order-result--paid' : '')} role="status"><span className="ws-order-result__icon" aria-hidden="true">{status === 'paid' ? '✓' : '…'}</span><div>{status === 'paid' && <strong>{t('confirmation.thanks')}</strong>}<p>{t(status === 'paid' && window.WSOrders.isGuestOrder(orderRef) ? 'quick.paid' : 'stripe.status.' + status)}</p></div></div>}
    {showSummary && order && <OrderSummary order={order} shop={shop} total={Number.isFinite(payment?.amountMinor) ? payment.amountMinor / 100 : order.total}/>}
    {!busy && !error && status === 'paid'
      && <GuestEmail key={orderRef} orderRef={orderRef} order={order}/>}
    {onRecover && !busy && !error && status === 'paid' && window.WSOrders.isGuestOrder(orderRef)
      && <RecoverPoints onClick={onRecover}/>}
    <div className="ws-payment-actions">
      {!busy && !error && order?.status !== 'cancelled' && retryable.includes(status) && <StripeRetryButton orderRef={orderRef} onUpdated={() => setRevision(value => value + 1)}/>}
      <button type="button" className="ws-cta ws-payment-refresh" disabled={busy} onClick={() => setRevision(value => value + 1)}>{t('stock.refresh')}</button>
    </div>
  </div>;
}

export function StripeRetryButton({ orderRef, onUpdated, verifyFirst = false }) {
  const t = window.WSI18n.t;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [session, setSession] = useState(null);
  async function retry() {
    setBusy(true); setMessage('');
    try {
      if (verifyFirst) {
        const checked = await window.WSOrders.paymentStatus(orderRef);
        if (!retryable.includes(checked.status)) {
          setMessage(t('stripe.status.' + checked.status)); setBusy(false); onUpdated?.(); return;
        }
      }
      const session = await window.WSOrders.pay(orderRef);
      if (session.status === 'paid') { setMessage(t('acc.orders.payment.paid')); setBusy(false); onUpdated?.(); }
      else if (session.status === 'pending') { setMessage(t('stripe.pending')); setBusy(false); onUpdated?.(); }
      else if (window.WSOrders.isOnPageCheckout(session)) { setSession(session); setBusy(false); }
      else window.location.assign(session.checkoutUrl);
    } catch (error) { setMessage(error.code ? window.WSI18n.message(error.code) : t(verifyFirst ? 'stripe.statusUnknown' : 'stripe.retryError')); setBusy(false); }
  }
  async function complete() {
    setSession(null); setBusy(true); setMessage(t('stripe.checking'));
    try { const checked = await window.WSOrders.paymentStatus(orderRef); setMessage(t('stripe.status.' + checked.status)); onUpdated?.(); }
    catch (_) { setMessage(t('stripe.statusUnknown')); }
    finally { setBusy(false); }
  }
  if (session) return <div className="ws-payment-retry ws-payment-retry--embedded"><StripeEmbeddedPayment session={session} orderRef={orderRef} onComplete={complete}/></div>;
  return <div className="ws-payment-retry"><button type="button" className="ws-cta" disabled={busy} onClick={retry}>{t(busy ? 'stripe.loadingForm' : 'stripe.retry')}</button>{message && <p role="status">{message}</p>}</div>;
}
