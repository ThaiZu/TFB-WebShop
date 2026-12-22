import {useDietary} from './webshop-dietary.jsx';
import {availablePortions} from './webshop-stock.js';

export function trackSuggestion(event, item, shopId) {
  const url = window.WSCatalog?.crossSellStatsEndpoint;
  if (!url || !item.ruleId) return;
  fetch(url, {
    method: 'POST', credentials: 'omit', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({event, date:item.date, ruleId: item.ruleId, productId: item.productId, shopId: Number(shopId)}),
  }).catch(() => {});
}

// The lookup is independent of dietary preferences. Filter locally before limiting the list.
export function useSuggestions({shopId, mode, date, time, basket = [], productId, placement}) {
  const {selected, byId} = useDietary();
  const [response, setResponse] = React.useState(null);
  const day = date instanceof Date ? window.WSAvailability.isoOf(date) : date;
  const ids = [...new Set([productId, ...basket.map(line => line.productId)].map(Number).filter(Boolean))];
  const body = shopId && ids.length && day && (placement === 'cart' || productId)
    ? JSON.stringify({shopId:Number(shopId), mode, date:day, time:time || null, placement, productIds:ids}) : '';
  React.useEffect(() => {
    const url = window.WSCatalog?.crossSellEndpoint;
    if (!url || !body) return;
    const controller = new AbortController();
    fetch(url, {
      method:'POST', credentials:'omit', headers:{'Content-Type':'application/json'}, body, signal:controller.signal,
    }).then(r => r.ok ? r.json() : []).then(items => {
      if (!controller.signal.aborted) setResponse({body, items:Array.isArray(items) ? items : []});
    }).catch(() => { if (!controller.signal.aborted) setResponse(null); });
    return () => controller.abort();
  }, [body]);

  if (!body || response?.body !== body) return [];
  const seen = new Set(ids);
  const result = [];
  for (const item of response.items) {
    const product = byId.get(String(item?.productId));
    if (!product || !Number.isSafeInteger(item.ruleId) || item.ruleId <= 0 || seen.has(product.id)
      || product.is_weighted || !(Number(item.price) > 0) || !Number.isFinite(Number(item.price))
      || (mode === 'delivery' ? product.no_delivery : !product.click_and_collect)
      || availablePortions(product.availability) === 0) continue;
    if (selected.length && (!Array.isArray(item.allergen_codes) || !item.allergen_codes.every(code => {
      const id = window.resolveAllergen(code);
      return id && !selected.includes(id);
    }))) continue;
    seen.add(product.id);
    result.push({...item, product, date:day, productId:product.id, price:Number(item.price),
      complex:!!(product.has_menu_options || product.has_personalization || product.portions
        || product.options?.length || product.upsells?.length || product.bundleOffer)});
    if (result.length === 2) break;
  }
  return result;
}

function Tile({item, shopId, onPick, active, t, currency, disabled}) {
  const {selected} = useDietary();
  const tile = React.useRef(null);
  const sent = React.useRef(false);
  React.useEffect(() => {
    if (sent.current || selected.length || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || sent.current) return;
      sent.current = true;
      observer.disconnect();
      trackSuggestion('impression', item, shopId);
    });
    observer.observe(tile.current);
    return () => observer.disconnect();
  }, [selected.length, shopId, item.productId, item.ruleId]);
  const configure = item.complex && active !== undefined;
  const name = item.product.name || item.name;
  const img = item.product.img || item.img || 'img/placeholders/cake.png';
  return <div ref={tile} className="ws-xsell__i">
    <img className="ws-xsell__img" src={img} alt="" loading="lazy"
      onError={event => {
        if (!event.currentTarget.dataset.fallback) {
          event.currentTarget.dataset.fallback = 'true';
          event.currentTarget.src = 'img/placeholders/cake.png';
        }
      }}/>
    <span className="ws-xsell__n">{name}</span>
    <strong className="ws-xsell__p">{currency(item.price)}</strong>
    <button className="ws-xsell__add" type="button" disabled={disabled}
      aria-pressed={active}
      aria-label={t(configure ? 'xsell.configureFor' : item.complex ? 'xsell.detailsFor' : 'xsell.addItem', {name})}
      onClick={() => onPick(item)}>
      {t(active ? 'xsell.chosen' : configure ? 'xsell.configure' : item.complex ? 'xsell.details' : 'xsell.choose')}
    </button>
  </div>;
}

export function Suggestions({items, shopId, chosen, onPick, t, currency, disabled}) {
  if (!items.length) return null;
  return <section className="ws-xsell" aria-label={t('xsell.title')} data-private="" data-clarity-mask="true">
    <h3 className="ws-xsell__h">{t('xsell.title')}</h3>
    {items.map(item => <Tile key={shopId+'-'+item.date+'-'+item.ruleId+'-'+item.productId} item={item} shopId={shopId}
      onPick={onPick} active={chosen?.includes(item.productId)} t={t} currency={currency} disabled={disabled}/>)}
  </section>;
}
