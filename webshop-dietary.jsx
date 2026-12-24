import './webshop-dietary.css';

// Private to this page. Never merge these values into basket lines, the profile or a request.
const empty = {pregnant: false, allergies: false, selected: []};
const DietaryContext = React.createContext(null);

export function DietaryProvider({shopId, clientId, products, children}) {
  const [preferences, set] = React.useState(empty);
  // Allergens chosen in the « 14 allergens » window. They only highlight icons: every product stays listed.
  const [marked, setMarked] = React.useState([]);
  const clear = React.useCallback(() => { set(empty); setMarked([]); }, []);
  // The window shows both choices, so what is unticked there is unticked in the product sheet too.
  const mark = React.useCallback(ids => {
    setMarked(ids);
    set(current => ({...current, selected: current.selected.filter(id => ids.includes(id))}));
  }, []);
  const unmark = React.useCallback(ids => setMarked(current => current.filter(id => !ids.includes(id))), []);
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
  // Its own memo: a catalogue reload must not reset the choices being made in the open window.
  const highlighted = React.useMemo(() => [...new Set([...marked, ...preferences.selected])], [marked, preferences.selected]);
  const value = React.useMemo(() => ({...preferences, highlighted, set, mark, unmark, clear, byId}),
    [preferences, highlighted, mark, unmark, clear, byId]);
  return <DietaryContext.Provider value={value}>{children}</DietaryContext.Provider>;
}

export function useDietary() {
  return React.useContext(DietaryContext);
}

// `allergiesOnly`: the product has its own pregnancy checkbox, sent to the shop with the order.
export function DietaryOptions({t, allergiesOnly = false}) {
  const {pregnant, allergies, selected, clear, set, unmark} = useDietary();
  const active = pregnant || allergies;
  function toggle(id) {
    if (selected.includes(id)) unmark([id]);
    set(current => ({...current, selected: current.selected.includes(id)
      ? current.selected.filter(item => item !== id) : [...current.selected, id]}));
  }
  return <details className="ws-diet pdm-fold" data-private="" data-clarity-mask="true">
    <summary>{t(allergiesOnly ? 'diet.titleAllergies' : 'diet.title')}</summary>
    <p className="ws-diet__intro">{t('diet.privacy')}</p>
    <div className="ws-diet__options">
      {!allergiesOnly && <label className="pdm-pregnancy"><input type="checkbox" autoComplete="off" checked={pregnant}
        onChange={() => set(current => ({...current, pregnant:!current.pregnant}))}/>
        <span><strong>{t('pregnancy.check')}</strong><small>{t('diet.pregnancyHint')}</small></span></label>}
      <label className="pdm-pregnancy"><input type="checkbox" autoComplete="off" checked={allergies}
        onChange={() => { unmark(selected); set(current => ({...current, allergies:!current.allergies, selected:[]})); }}/>
        <span><strong>{t('diet.allergies')}</strong></span></label>
      {allergies && <fieldset aria-label={t('diet.choose')}>
        <div className="ws-diet__choices">
          {window.ALLERGENS_LIST.map(({id}) => <label key={id}>
            <input type="checkbox" autoComplete="off" checked={selected.includes(id)} onChange={() => toggle(id)}/>
            {window.labelAllergen(id)}
          </label>)}
        </div>
        <p>{t('diet.traces')}</p>
      </fieldset>}
      {active && <button type="button" className="ws-linkbtn" onClick={clear}>{t('diet.clear')}</button>}
    </div>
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
// Aggregate known warnings even if a different component of the order lacks data.
export function DietaryWarning({t, products, extraIds = [], incomplete = false, shownIds = [], iconsOnly = false}) {
  const {selected, highlighted, byId} = useDietary();
  if (!highlighted.length) return null;
  const hits = new Set();
  let missing = incomplete;
  for (const product of [...products, ...extraIds.map(id => byId.get(String(id)))]) {
    if (!Array.isArray(product?.allergens)) { missing = true; continue; }
    for (const code of product.allergens) {
      const id = window.resolveAllergen(code);
      if (!id) missing = true;
      else if (highlighted.includes(id) && !shownIds.includes(id)) hits.add(id);
    }
  }
  // Only a customer who declared an allergy in the product sheet reads that data is incomplete.
  missing = missing && selected.length > 0;
  if (!hits.size && !missing) return null;
  return <span className="ws-diet-alert" data-private="" data-clarity-mask="true">
    {hits.size > 0 && (iconsOnly
      ? <span className="ws-diet-alert__icons" role="img" aria-label={t('diet.contains', {names:[...hits].map(window.labelAllergen).join(', ')})}>
          {[...hits].map(id => <AllergenMark key={id} id={id}/>)}</span>
      : <span>{t('diet.contains', {names:[...hits].map(window.labelAllergen).join(', ')})}</span>)}
    {missing && <span>{t('diet.check')}</span>}
  </span>;
}

export function BasketDietaryWarning({t, lines}) {
  const {highlighted, byId} = useDietary();
  if (!highlighted.length) return null;
  const products = new Set();
  let incomplete = false;
  for (const line of lines) {
    const product = byId.get(String(line.productId));
    products.add(product);
    for (const id of line.menu_product_ids || []) products.add(byId.get(String(id)));
    if (line.bundleOfferId) {
      const offer = product?.bundleOffer;
      if (String(offer?.id) === String(line.bundleOfferId) && offer.items?.length) {
        for (const item of offer.items) products.add(byId.get(String(item.productId)));
      } else incomplete = true;
    }
    if (line.personalization_selection || (line.bundleId && !line.menu_product_ids?.length)) incomplete = true;
  }
  return <DietaryWarning t={t} products={products} incomplete={incomplete} iconsOnly/>;
}
