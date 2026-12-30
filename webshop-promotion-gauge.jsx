import './webshop-promotion-gauge.css';
import { loadGaugeOffers, offerLabel } from './webshop-promotion-gauge.js';

const NONE = [];
const EMPTY = { offers: NONE, suggestions: NONE };

// Offers of this shop, day and mode. A failure shows no gauge: the usual offer cards remain.
export function useGaugeOffers({ enabled, contextKey, products, quote, context }) {
  const [state, setState] = React.useState({ key: null, offers: NONE, suggestions: NONE });
  const key = enabled && products.length ? JSON.stringify([contextKey, products.map(product => product.id)]) : null;
  React.useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const seeds = products.filter(product => !product.has_composition && !product.has_personalization && !product.is_weighted && Number(product.price) > 0)
      .map(product => ({ id: product.id, id_product_portion: product.portionOptions?.[0]?.id_product_portion ?? null }));
    // The page comes first: the offers are read once it is idle.
    const timer = setTimeout(() => {
      const show = change => { if (!controller.signal.aborted) setState(current => ({ ...(current.key === key ? current : { key, offers: NONE, suggestions: NONE }), ...change })); };
      const showOffers = offers => show({ offers });
      loadGaugeOffers({ quote: (basket, preview) => quote(basket, preview, controller.signal), seeds, products, context, onList: showOffers,
        onSuggestions: suggestions => show({ suggestions }) })
        .then(showOffers)
        .catch(() => {}); // not checked is not refused: a gauge already shown stays
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [key]);
  return state.key === key ? state : EMPTY;
}

export function PromotionGauge({ offer, filled, saving, money, icon, onComplete, t }) {
  const label = offerLabel(offer, t);
  const full = filled === offer.size;
  const progress = `${filled}/${offer.size}`;
  const lit = full && saving > 0;
  return <div className="ws-gauge">
    <div className="ws-gauge__head">
      <strong>{label}</strong>
      <span className={saving > 0 ? 'is-won' : undefined} aria-live="polite">{saving > 0 ? `−${money(saving)}${full ? '' : ` · ${progress}`}` : progress}</span>
    </div>
    <div className="ws-gauge__row">
      <div className="ws-gauge__bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={offer.size} aria-valuenow={filled} aria-valuetext={progress}>
        {Array.from({ length: offer.size }, (_, index) => <span key={index}
          className={`${index < filled ? 'is-on' : ''}${offer.free && index === offer.need ? ' is-gift' : ''}`}/>)}
      </div>
      {offer.free && (onComplete && !full
        ? <button type="button" className="ws-gauge__gift" onClick={onComplete} aria-label={t('promotion.gauge.complete')} title={t('promotion.gauge.complete')}>{icon}</button>
        : <span className={`ws-gauge__gift${lit ? ' is-on' : ''}`} aria-hidden="true">{icon}</span>)}
    </div>
  </div>;
}

export function PromotionProducts({ options, counts = {}, onAdd, onRemove, disabled, t }) {
  return <ul className="ws-gauge__products">
    {options.map(option => {
      const count = counts[option.key] || 0;
      return <li key={option.key}>
        <button type="button" className={`ws-gauge__tile${count ? ' is-on' : ''}`} onClick={() => onAdd(option)}
          disabled={disabled || (option.max != null && count >= option.max)} aria-label={t('xsell.addItem', { name: option.name }) + (count ? ` (${count})` : '')}>
          <img src={option.img} alt="" loading="lazy" decoding="async" onError={event => {
            if (event.currentTarget.dataset.imgFallback) return;
            event.currentTarget.dataset.imgFallback = '1'; event.currentTarget.src = option.fallback;
          }}/>
          <span className="ws-gauge__count" aria-hidden="true">{count || '+'}</span>
        </button>
        {count > 0 && onRemove && <button type="button" className="ws-gauge__less" disabled={disabled} onClick={() => onRemove(option)}
          aria-label={t('promotion.gauge.remove', { name: option.name })}>−</button>}
        <span className="ws-gauge__name">{option.name}</span>
        {option.priceLabel && <small>{option.priceLabel}</small>}
      </li>;
    })}
  </ul>;
}
