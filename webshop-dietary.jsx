import './webshop-dietary.css';

// Private to this page. Never merge these values into basket lines, the profile or a request.
const DietaryContext = React.createContext(null);

export function DietaryProvider({shopId, clientId, products, children}) {
  const [pregnant, setPregnant] = React.useState(false);
  // Allergens chosen in the « 14 allergens » window. They only highlight icons: every product stays listed.
  const [highlighted, mark] = React.useState([]);
  const clear = React.useCallback(() => { setPregnant(false); mark([]); }, []);
  const previousClient = React.useRef(clientId);
  React.useLayoutEffect(() => {
    // Preserve a guest's choices while logging in to finish checkout.
    if (previousClient.current && previousClient.current !== clientId) clear();
    previousClient.current = clientId;
  }, [clientId, clear]);
  React.useLayoutEffect(() => { clear(); }, [shopId, clear]);
  React.useEffect(() => {
    const restore = event => { if (event.persisted) clear(); };
    window.addEventListener('pagehide', clear);
    window.addEventListener('pageshow', restore);
    window.addEventListener('ws:session-ended', clear);
    return () => {
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('ws:session-ended', clear);
    };
  }, [clear]);
  const byId = React.useMemo(() => new Map(products.map(p => [String(p.id), p])), [products]);
  const value = React.useMemo(() => ({pregnant, setPregnant, highlighted, mark, clear, byId}),
    [pregnant, highlighted, clear, byId]);
  return <DietaryContext.Provider value={value}>{children}</DietaryContext.Provider>;
}

export function useDietary() {
  return React.useContext(DietaryContext);
}

// Not shown on products with their own pregnancy checkbox, which is sent to the shop with the order.
export function DietaryOptions({t}) {
  const {pregnant, setPregnant} = useDietary();
  return <details className="ws-diet pdm-fold" data-private="" data-clarity-mask="true">
    <summary>{t('diet.title')}</summary>
    <p className="ws-diet__intro">{t('diet.privacy')}</p>
    <label className="pdm-pregnancy"><input type="checkbox" autoComplete="off" checked={pregnant}
      onChange={event => setPregnant(event.target.checked)}/>
      <span><strong>{t('pregnancy.check')}</strong><small>{t('diet.pregnancyHint')}</small></span></label>
  </details>;
}

// Top-bar button: the wheat ear, or the icons of the allergens being highlighted.
export function AllergenButton({onClick}) {
  const {highlighted} = useDietary();
  return window.AllergenNavButton ? <window.AllergenNavButton onClick={onClick} selected={highlighted}/> : null;
}

// The « 14 allergens » window.
export function AllergenWindow({open, onClose}) {
  const {highlighted, mark} = useDietary();
  React.useEffect(() => {
    // A choice not confirmed yet is forgotten with the session.
    window.addEventListener('ws:session-ended', onClose);
    window.addEventListener('pagehide', onClose);
    return () => {
      window.removeEventListener('ws:session-ended', onClose);
      window.removeEventListener('pagehide', onClose);
    };
  }, [onClose]);
  function apply(ids) {
    mark(ids);
    onClose();
    document.querySelector('.ws-nav__allergens-btn')?.focus({preventScroll: true});
  }
  return window.AllergensModal ? <window.AllergensModal open={open} onClose={onClose} value={highlighted} onApply={apply}/> : null;
}

// An allergen icon, highlighted when the customer has selected this allergen.
export function AllergenMark({id}) {
  const {highlighted} = useDietary();
  return <span className={'ws-allergen-mark' + (highlighted.includes(id) ? ' is-selected' : '')}><window.AllergenIcon name={id} size={18}/></span>;
}

// The allergen icons of a product card, nothing when there are none: the product sheet says when the
// list is missing. Screen readers also hear which chosen allergens the product contains.
export function CardAllergens({t, ids}) {
  const {highlighted} = useDietary();
  if (!ids.length) return null;
  const names = list => list.map(window.labelAllergen).join(', ');
  const hits = ids.filter(id => highlighted.includes(id));
  return <span className="ws-card__allergens" role="img"
    aria-label={(hits.length ? t('diet.contains', {names: names(hits)}) + '. ' : '') + t('allergen.names', {names: names(ids)})}>
    {ids.map(id => <AllergenMark key={id} id={id}/>)}</span>;
}

// `shownIds`: allergens whose icon is already displayed, highlighted, next to this warning.
// Products whose allergen list is missing add nothing here: the product sheet says it.
export function DietaryWarning({t, products, extraIds = [], shownIds = [], iconsOnly = false}) {
  const {highlighted, byId} = useDietary();
  if (!highlighted.length) return null;
  const hits = new Set();
  for (const product of [...products, ...extraIds.map(id => byId.get(String(id)))]) {
    for (const code of product?.allergens || []) {
      const id = window.resolveAllergen(code);
      if (highlighted.includes(id) && !shownIds.includes(id)) hits.add(id);
    }
  }
  if (!hits.size) return null;
  const text = t('diet.contains', {names:[...hits].map(window.labelAllergen).join(', ')});
  return <span className="ws-diet-alert" data-private="" data-clarity-mask="true">
    {iconsOnly
      ? <span className="ws-diet-alert__icons" role="img" aria-label={text}>{[...hits].map(id => <AllergenMark key={id} id={id}/>)}</span>
      : <span>{text}</span>}
  </span>;
}

export function BasketDietaryWarning({t, lines}) {
  const {byId} = useDietary();
  const products = new Set();
  for (const line of lines) {
    const product = byId.get(String(line.productId));
    products.add(line.composition_selection ? {allergens:line.tray_allergens} : product);
    for (const id of line.menu_product_ids || []) products.add(byId.get(String(id)));
    const offer = product?.bundleOffer;
    if (line.bundleOfferId && String(offer?.id) === String(line.bundleOfferId)) {
      for (const item of offer.items || []) products.add(byId.get(String(item.productId)));
    }
  }
  return <DietaryWarning t={t} products={products} iconsOnly/>;
}
