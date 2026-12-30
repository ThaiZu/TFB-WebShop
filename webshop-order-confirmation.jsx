import { orderStatusName } from './webshop-order-status.js';
import { orderOptionLabel } from './webshop-product-labels.js';
import { trayLabel } from './webshop-composition.js';
import { announceVoucherAwards, voucherAwardCount } from './webshop-voucher-notifications.js';
import { analyticsPurchase } from './webshop-analytics.js';
import { useEffect, useState, useRef } from 'react';
import { readOrderLines } from './webshop-order-lines.js';
import { GuestEmail } from './webshop-guest-email.jsx';
import './webshop-order-confirmation.css';

export function closedGuestStatus(order) {
  if (!order || !window.WSOrders.isGuestOrder(order.orderRef)) return null;
  const name = orderStatusName(order.status);
  return ['completed', 'notCollected', 'cancelled'].includes(name) ? name : null;
}

export function ClosedGuestOrder({ status, orderRef }) {
  const t = window.WSI18n.t;
  return <div className="ws-order-result" role="status">
    <strong>{t('acc.orders.status.' + status)}</strong>
    <p>{t('confirmation.reference')} {orderRef}</p>
  </div>;
}

export function RecoverPoints({onClick}) {
  const t = window.WSI18n.t;
  return <section className="ws-recover">
    <h3>{t('quick.points')}</h3>
    <p>{t('quick.recoverInfo')}</p>
    <button className="ws-cta ws-cta--block" type="button" onClick={onClick}>{t('quick.recover')}</button>
  </section>;
}

// Use saved order details: catalogue prices may already have changed.
export function OrderSummary({ order, total, shop }) {
  const t = window.WSI18n.t;
  const locale = window.WSI18n.getLang();
  const dateLocale = locale === 'en' ? 'en-GB' : locale;
  const guest = window.WSOrders?.isGuestOrder?.(order.orderRef);
  const items = order.items?.length ? order.items : guest ? readOrderLines(order.orderRef) : [];
  const awardCount=guest ? 0 : voucherAwardCount(order);
  useEffect(()=>{if (!guest) announceVoucherAwards(order);},[order.orderRef,order.payment?.status,awardCount]);
  const money = value => Number(value).toLocaleString(locale, { style: 'currency', currency: 'EUR' });
  const dateValue = order.slot?.dateTime;
  const parsed = new Date(String(dateValue || '').replace(' ', 'T'));
  const date = dateValue && !Number.isNaN(parsed.getTime()) ? parsed.toLocaleDateString(dateLocale, {dateStyle:'long'}) : '';
  const delivery = order.delivery || {};
  const address = order.mode === 'delivery'
    ? [delivery.office_name, delivery.office_delivery_site_name, delivery.address].filter(Boolean).join(' · ')
    : [shop?.name, shop?.address, shop?.city].filter(Boolean).join(' · ');
  return <div className="ws-order-summary">
    <div className="ws-order-summary__reference"><span>{t('confirmation.reference')}</span><strong>{order.orderRef}</strong></div>
    <div className="ws-order-summary__facts">
      <section><span>{t(order.mode === 'delivery' ? 'acc.orders.delivery' : 'acc.orders.pickup')}</span>
        {date && <strong>{date}</strong>}<strong>{order.slot?.label || (date ? parsed.toLocaleTimeString(dateLocale,{hour:'2-digit',minute:'2-digit'}) : '—')}</strong>
        {address && <p>{address}</p>}
      </section>
      <section><span>{t('acc.orders.payment')}</span><strong>{t('payment.method.' + (order.payment?.method === 'voucher' ? 'voucher' : order.payment?.method === 'company_invoice' ? 'company_invoice' : order.payment?.method === 'stripe' ? 'stripe' : 'shop'))}</strong></section>
    </div>
    {awardCount>0&&<section className="ws-order-vouchers" role="status">
      <strong>{t('vouchers.awarded',{count:awardCount})}</strong>
      <p>{t('vouchers.awardedInfo')}</p>
      <button type="button" className="ws-linkbtn" onClick={()=>window.dispatchEvent(new Event('ws:open-vouchers'))}>{t('vouchers.open')}</button>
    </section>}
    {!guest && order.payment?.status === 'paid' && Number.isSafeInteger(order.creditedPoints) &&
      <div className="ws-order-summary__reference"><span>{t('confirmation.creditedPoints')}</span><strong>{order.creditedPoints.toLocaleString(locale)}</strong></div>}
    {items.length > 0 && <>{!guest && <h3>{t('acc.orders.details')}</h3>}
    <ul className="ws-order-summary__items">{items.map((line,index) => <li key={line.id || index}>
      <div><strong>{line.name}</strong>
        <small>{Number(line.quantity).toLocaleString(locale)} × {money(line.unitGrossPrice)}</small>
        {line.weightGrams != null && <small>{line.weightGrams} g</small>}
        {line.composition_snapshot?.length > 0 && <small>{t('tray.each')} · {trayLabel(line.composition_snapshot)}</small>}
        {!line.composition_snapshot?.length && Array.isArray(line.options) && line.options.map((option,i) => <small key={i}>{orderOptionLabel(option)}</small>)}
        {line.note && <small className="ws-saved-note" data-private="" data-clarity-mask="true">{line.note}</small>}
        {Number(line.discountValue)>0 && <small>{t('acc.orders.discount')}: −{money(line.discountValue)}</small>}
      </div><strong>{money(line.totalGross)}</strong>
    </li>)}</ul></>}
    {order.note && <p className="ws-saved-note" data-private="" data-clarity-mask="true"><strong>{t('note.short')}</strong> {order.note}</p>}
    {total != null && Number.isFinite(Number(total)) && <div className="ws-order-summary__total"><span>{t('acc.orders.total')}</span><strong>{money(total)}</strong></div>}
  </div>;
}

export function OrderConfirmation({ orderRef, total, shop, onClose, onRecover }) {
  const t = window.WSI18n.t;
  const [order,setOrder] = useState(null);
  const [error,setError] = useState(false);
  const [pending,setPending] = useState(false);
  const [revision,setRevision] = useState(0);
  const dialog = useRef(null);
  useEffect(() => {
    let alive = true;
    setOrder(null); setError(false); setPending(false);
    Promise.resolve().then(() => window.WSOrders.get(orderRef)).then(result => {
      if (result?.orderRef !== orderRef || (!window.WSOrders.isGuestOrder(orderRef) && !Array.isArray(result.items))) throw new Error('Order details unavailable');
      // A quick order is paid in full before it is confirmed. A payment still
      // settling is not a failure: say so and never show a paid order.
      if (window.WSOrders.isGuestOrder(orderRef) && !closedGuestStatus(result) && result.payment?.status !== 'paid') {
        if (!['pending', 'processing'].includes(String(result.payment?.status || '').toLowerCase())) {
          throw new Error('Unconfirmed payment');
        }
        if (alive) setPending(true);
        return;
      }
      if (alive) {
        setOrder(result);
        if (!closedGuestStatus(result)) analyticsPurchase(result, total);
      }
    }).catch(() => {if(alive)setError(true);});
    return () => {alive=false;};
  },[orderRef,revision]);
  useEffect(() => {
    const previous = document.activeElement;
    dialog.current?.focus();
    return () => {if(previous?.isConnected)previous.focus();};
  },[]);
  useEffect(()=>{window.addEventListener('ws:open-vouchers',onClose);return()=>window.removeEventListener('ws:open-vouchers',onClose);},[onClose]);
  const onKeyDown = event => {
    if(event.key === 'Escape')onClose();
    if(event.key !== 'Tab')return;
    const elements = [...dialog.current.querySelectorAll('button:not(:disabled),input:not(:disabled)')];
    const first=elements[0], last=elements[elements.length-1];
    if(event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)){event.preventDefault();last?.focus();}
    else if(!event.shiftKey && document.activeElement === last){event.preventDefault();first?.focus();}
  };
  const closed = closedGuestStatus(order);
  const guest = window.WSOrders.isGuestOrder(orderRef);
  return <div className="ws-office-overlay"><section ref={dialog} tabIndex={-1} onKeyDown={onKeyDown} className="ws-office-modal ws-order-confirmation" role="dialog" aria-modal="true" aria-labelledby="ws-order-confirmation-title">
    <div className="ws-office-heading"><h2 id="ws-order-confirmation-title">{t(guest && (!order || closed) ? 'acc.orders.status' : 'order.confirmed')}</h2><button type="button" aria-label={t('common.close2')} onClick={onClose}>×</button></div>
    {closed ? <ClosedGuestOrder status={closed} orderRef={orderRef}/> : <>
    {(!guest || order) && <div className="ws-order-result ws-order-result--paid" role="status"><span className="ws-order-result__icon" aria-hidden="true">✓</span><div><strong>{t('confirmation.thanks')}</strong><p>{t(guest ? 'quick.paid' : 'confirmation.saved')}</p></div></div>}
    {pending ? <div className="ws-order-result" role="status"><span className="ws-order-result__icon" aria-hidden="true">…</span>
        <div><strong>{t('stripe.status.pending')}</strong><p>{t('confirmation.reference')} {orderRef}</p>
        <button className="ws-linkbtn" onClick={()=>setRevision(value=>value+1)}>{t('stock.refresh')}</button></div></div>
      : order ? <OrderSummary order={order} total={total} shop={shop}/> : error
      ? <div role="alert"><p>{t('acc.orders.detailError')} {orderRef}</p><button className="ws-linkbtn" onClick={()=>setRevision(value=>value+1)}>{t('stock.refresh')}</button></div>
      : <p role="status">{t('common.loading2')}</p>}
    <GuestEmail key={orderRef} orderRef={orderRef} order={order}/>
    {onRecover && guest && order && <RecoverPoints onClick={() => {onClose(); onRecover(orderRef);}}/>}
    </>}
    <footer className="ws-order-confirmation__footer"><button type="button" className="ws-cta" onClick={onClose}>{t('confirmation.continue')}</button></footer>
  </section></div>;
}
