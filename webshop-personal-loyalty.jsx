import {localCatalogueImage} from './webshop-local-images.js';
import './webshop-loyalty-catalog.css';
import {PointsIcon, BingoIcon, SourceIcon} from './webshop-loyalty-icons.jsx';
const base = () => __WS_API_BASE_URL__ + '/webshop/loyalty/personal';
const POINT_SOURCES = ['PURCHASE', 'BINGO', 'RETURN'];

function dateLabel(value, lang, withTime = false) {
  let timestamp = value;
  if (value.length === 10) timestamp = value + 'T00:00:00Z';
  else if (value.includes(' ')) timestamp = value.replace(' ', 'T') + 'Z';
  const date = new Date(timestamp);
  return new Intl.DateTimeFormat(lang, {dateStyle:'medium', ...(withTime ? {timeStyle:'short'} : {}), timeZone:'Europe/Brussels'}).format(date);
}

function WeeklyBoard({season, lang, t}) {
  const language = lang.toLowerCase().split(/[-_]/)[0];
  const name = season.aliases?.[language] || season.name;
  const money = new Intl.NumberFormat(lang, {style:'currency', currency:'EUR'});
  const amount = cents => money.format(cents / 100);
  const completed = season.weeks.filter(week => week.complete).length;
  const current = season.weeks.findIndex(week => week.state === 'current');
  const currentWeek = season.weeks[current];
  const earned = currentWeek?.amount_cents || 0;
  const shortDate = new Intl.DateTimeFormat(lang, {day:'2-digit', month:'2-digit', timeZone:'UTC'});
  const utcDate = day => new Date(day + 'T00:00:00Z');
  const currentEnd = currentWeek && utcDate(currentWeek.start);
  if (currentEnd) currentEnd.setUTCDate(currentEnd.getUTCDate() + 6);
  return <section className="ws-weekly-season">
    <header>
      <h3>{name}</h3>
      <p>{dateLabel(season.starts_at, lang)} – {dateLabel(season.ends_at, lang)}</p>
      {season.joined && <p>{t('personal.weeklyParticipation')}</p>}
    </header>
    {currentWeek && <div className="ws-weekly-progress">
      <strong>{t('personal.currentWeek', {week: current + 1})} <small>({shortDate.format(utcDate(currentWeek.start))} – {shortDate.format(currentEnd)})</small></strong>
      <span>{amount(earned)} / {amount(season.threshold_cents)}</span>
      <progress aria-label={t('personal.weeklyThreshold')} max={season.threshold_cents} value={Math.min(earned, season.threshold_cents)}/>
    </div>}
    <div className="ws-weekly-ticket">
      <div className="ws-weekly-ticket__heading"><strong>BINGO</strong><span>{t('personal.completedWeeks', {done:completed, total:season.weeks.length})}</span></div>
      <div className="ws-weekly-grid">{season.weeks.map((week, index) => {
        const n = index + 1;
        const theme = week.aliases?.[language] || week.theme;
        const reward = season.rewards?.[n];
        return <React.Fragment key={week.start}>
          <div className="ws-weekly-cell" data-complete={week.complete} aria-current={week.state === 'current' ? 'step' : undefined}>
            <strong>{t('loyaltyBingo.week')} {n}</strong>
            <small>{shortDate.format(utcDate(week.start))}</small>
            <svg width="20" height="20" fill="currentColor" aria-hidden="true"><use href={import.meta.env.BASE_URL + 'bingo-week-icons.svg#' + encodeURIComponent(week.icon)}/></svg>
            {theme && <span>{theme}</span>}
            {week.complete && <small>✓ {t('personal.complete')}</small>}
          </div>
          {reward != null && <div className={'ws-weekly-reward' + (n === 13 ? ' is-final' : '')}>
            <small>{n === 13 ? t('personal.finalReward') : t('personal.rewardThreshold', {count:n})}</small>
            <strong>{amount(reward)}</strong>
          </div>}
        </React.Fragment>;
      })}</div>
    </div>
  </section>;
}

function Bingo({campaign, t, lang, busy, join}) {
  if (!campaign) return <p>{t('personal.noCampaign')}</p>;
  const money = new Intl.NumberFormat(lang, {style:'currency', currency:'EUR'});
  const done = campaign.tasks.filter(task => task.complete).length;
  return <section className="ws-bingo">
    <header className="ws-bingo__head">
      <span className="ws-loyalty-ico"><BingoIcon size={22}/></span>
      <div className="ws-bingo__title">
        <h3>{/bingo/i.test(campaign.name || '') ? campaign.name : `${t('personal.BINGO')} · ${campaign.name}`}</h3>
        <p>{dateLabel(campaign.starts_at, lang, true)} – {dateLabel(campaign.ends_at, lang, true)}</p>
      </div>
      {campaign.tasks.length > 0 && <span className="ws-bingo__count" aria-hidden="true">{done} / {campaign.tasks.length}</span>}
    </header>
    {campaign.tasks.length > 0 && <div className="ws-bingo__bar" aria-hidden="true"><span style={{ width: `${Math.round(done / campaign.tasks.length * 100)}%` }}/></div>}
    {!campaign.joined && <button className="ws-btn ws-cta" type="button" disabled={busy}
      onClick={() => join(campaign.id)}>{t('loyaltyBingo.join')}</button>}
    <ol>{campaign.tasks.map(task => {
      const quantity = number => task.type === 'SPEND' ? money.format(number / 100) : number.toLocaleString(lang);
      const ratio = task.target > 0 ? Math.min(1, task.progress / task.target) : 0;
      return <li key={task.id} className={task.complete ? 'is-complete' : ''}>
        <span className="ws-bingo__mark" aria-hidden="true">{task.complete
          ? <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
          : null}</span>
        <strong className="ws-bingo__name">{task.name}</strong>
        <span className="ws-bingo__progress">{t('personal.' + task.type)} · {quantity(task.progress)} / {quantity(task.target)}</span>
        <span className="ws-bingo__track" aria-hidden="true"><span style={{ width: `${Math.round(ratio * 100)}%` }}/></span>
        {task.min_cents > 0 && <small>{t('personal.minimum')} {money.format(task.min_cents / 100)}</small>}
        <span className="ws-bingo__reward">{t('personal.reward', { count: task.points })}</span>
        {task.complete && <strong className="ws-bingo__done">✓ {t('personal.complete')}</strong>}
      </li>;
    })}</ol>
  </section>;
}

function RewardProduct({product, t}) {
  const local = localCatalogueImage('product_pictures', [product.id]);
  const [failed, setFailed] = React.useState([]);
  const src = [product.image_url, local].find(url => url && !failed.includes(url));
  return <li>
    {src ? <img src={src} alt="" width="58" height="58" loading="lazy"
      onError={() => setFailed(urls => [...urls, src])}/> : <small className="ws-reward-no-photo">{t('personal.noPhoto')}</small>}
    <span>{product.name}</span>
  </li>;
}

function RewardCatalogue({offers, balance, busy, pending, redeem, lang, t}) {
  return <section>
    {pending && <button className="ws-linkbtn" disabled={busy} onClick={() => redeem(null)}>{t('personal.recover')}</button>}
    {!offers.length && <p className="ws-loyalty-empty">{t('personal.noOffers')}</p>}
    {offers.map(offer => {
      const products = offer.products?.length ? offer.products
        : (offer.product_names?.length ? offer.product_names : [offer.name]).map(name => ({id:offer.product_id, name}));
      return <article className="ws-reward-offer" key={offer.campaign_id ?? offer.product_id}>
        <header><h4>{offer.name}</h4><strong>{Number(offer.point_price).toLocaleString(lang)} {t('personal.pointUnit')}</strong></header>
        <ul>{products.map(product => <RewardProduct key={product.id + ':' + product.name} product={product} t={t}/>)}</ul>
        <footer>
          {offer.validity_days > 0 && <small>{t('personal.voucherDays', {days:offer.validity_days})}</small>}
          <button type="button" className="ws-cta" disabled={busy || !!pending || balance < offer.point_price} onClick={() => redeem(offer)}>
            {balance < offer.point_price ? t('personal.pointsNeeded', {count:offer.point_price - balance}) : t('personal.redeem')}
          </button>
        </footer>
      </article>;
    })}
  </section>;
}

function PointsHistory({wallet, lang, t}) {
  const [entries, setEntries] = React.useState(wallet.history);
  const [cursor, setCursor] = React.useState(wallet.history_next);
  const [page, setPage] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const request = React.useRef(null);
  React.useEffect(() => () => request.current?.abort(), []);
  async function next() {
    if ((page + 1) * 10 < entries.length) { setPage(page + 1); return; }
    if (!cursor || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setFailed(false);
    try {
      const {response, data} = await window.WSAuth.authenticatedJson(base() + '/wallet?history_before=' + encodeURIComponent(cursor),
        {cache:'no-store', signal:controller.signal});
      if (!response.ok || !Array.isArray(data?.history)) throw new Error('history');
      if (controller.signal.aborted) return;
      setEntries(previous => [...previous, ...data.history]);
      setCursor(data.history_next);
      if (data.history.length) setPage(page + 1);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      request.current = null;
    }
  }
  return <section>
    {!entries.length ? <p className="ws-loyalty-empty">{t('personal.noEntries')}</p> :
      <ul className="ws-personal-history">{entries.slice(page * 10, page * 10 + 10).map((entry, index) => <li key={index}>
        <span className="ws-loyalty-ico" aria-hidden="true"><SourceIcon source={entry.source}/></span>
        <div className="ws-personal-history__main"><strong>{t('personal.' + entry.source)}</strong><small>{dateLabel(entry.occurred_at, lang)}</small></div>
        <strong className={'ws-personal-history__pts' + (entry.points < 0 ? ' is-neg' : '')}>{entry.points.toLocaleString(lang, {signDisplay:'exceptZero'})}</strong>
      </li>)}</ul>}
    {(entries.length > 10 || cursor) && <nav className="ws-points-pages" aria-label={t('personal.history')}>
      <button type="button" disabled={!page || loading} onClick={() => {setPage(page - 1);setFailed(false);}}>{t('personal.prevPage')}</button>
      <span aria-live="polite">{t('personal.page', {page:page + 1})}</span>
      <button type="button" disabled={loading || (!cursor && (page + 1) * 10 >= entries.length)} onClick={next}>{t('personal.nextPage')}</button>
    </nav>}
    {failed && <p role="alert">{t('personal.unavailable')}</p>}
  </section>;
}

export function PersonalLoyalty({view = 'all', clientId}) {
  const {t, lang} = window.useT();
  const [wallet, setWallet] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const current = React.useRef(null);

  const storageKey = 'loyalty-redemption:' + clientId;
  const [pending, setPending] = React.useState(() => {
    try { return JSON.parse(sessionStorage.getItem(storageKey)); } catch { return null; }
  });
  const [pointsView, setPointsView] = React.useState(pending ? 'catalog' : 'overview');
  const [notice, setNotice] = React.useState(null);
  const submitting = React.useRef(false);

  async function redeem(offer) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const intent = pending || {
        ...(offer.product_id ? {product_id:Number(offer.product_id)} : {campaign_id:Number(offer.campaign_id)}),
        point_price:Number(offer.point_price),
        request_key:crypto.randomUUID(),
      };
      sessionStorage.setItem(storageKey, JSON.stringify(intent));
      setPending(intent);
      const {response} = await window.WSAuth.authenticatedJson(base() + '/redeem', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(intent),
      });
      if (!response.ok && response.status !== 409) throw new Error('redemption');
      sessionStorage.removeItem(storageKey);
      setPending(null);
      setNotice(response.ok ? 'issued' : 'offerChanged');
      await load();
    } catch {
      setNotice('unavailable');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function load(campaignId = null) {
    current.current?.abort();
    const request = new AbortController();
    current.current = request;
    const options = {cache:'no-store', signal:request.signal};
    setBusy(true);
    setFailed(false);
    try {
      if (campaignId !== null) {
        const joined = await window.WSAuth.authenticatedJson(base() + '/join', {
          ...options, method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({campaign_id:campaignId}),
        });
        if (!joined.response.ok) throw new Error('join');
      }
      const {response, data} = await window.WSAuth.authenticatedJson(base() + '/wallet', options);
      if (!response.ok || !Number.isInteger(data?.balance) || !Array.isArray(data.history)
        || (data.bingo !== null && !Array.isArray(data.bingo?.tasks))) throw new Error('wallet');
      if (!request.signal.aborted) setWallet(data);
    } catch {
      if (!request.signal.aborted) setFailed(true);
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  }

  React.useEffect(() => {
    setWallet(null);
    load();
    return () => current.current?.abort();
  }, [clientId, view]);

  if (failed) return <div role="alert"><p>{t('personal.unavailable')}</p>
    <button type="button" className="ws-linkbtn" onClick={() => load()}>{t('loyalty.retry')}</button></div>;
  if (!wallet) return <p role="status">{t('loyalty.loading')}</p>;
  return <>
    {view !== 'bingo' && <section className="ws-acc__section ws-loyalty-points">
      <div className="ws-points-hero">
        <span className="ws-loyalty-ico"><PointsIcon size={22}/></span>
        <h3 className="ws-points-hero__balance" aria-label={t('personal.balance') + ': ' + wallet.balance.toLocaleString(lang)}>
          <span className="ws-points-hero__label">{t('personal.balance')}</span><span className="ws-vh">: </span>
          <strong>{wallet.balance.toLocaleString(lang)}</strong>
        </h3>
        {POINT_SOURCES.every(source => Number.isInteger(wallet.totals?.[source])) &&
          <dl className="ws-personal-totals">
            {POINT_SOURCES.concat(wallet.totals.REDEEM ? ['REDEEM'] : []).map(source => <div key={source}>
              <dt>{t('personal.total.' + source)}</dt>
              <dd>{wallet.totals[source].toLocaleString(lang)}</dd>
            </div>)}
          </dl>}
      </div>

      <nav className="ws-points-nav" aria-label={t('personal.points')}>
        {['overview', 'catalog'].map(tab => <button key={tab} type="button" aria-pressed={pointsView === tab}
          onClick={() => setPointsView(tab)}>{t('personal.' + tab)}</button>)}
      </nav>
      {pointsView === 'catalog' ? <RewardCatalogue offers={wallet.offers || []} balance={wallet.balance} busy={busy}
        pending={pending} redeem={redeem} lang={lang} t={t}/> : <PointsHistory wallet={wallet} t={t} lang={lang}/>}
      {notice && <p role="status">{t('personal.' + notice)}</p>}
    </section>}
    {view !== 'programs' && <>
      {wallet.weekly_bingo && <WeeklyBoard season={wallet.weekly_bingo} t={t} lang={lang}/>}
      {(wallet.bingo || !wallet.weekly_bingo) && <Bingo campaign={wallet.bingo} t={t} lang={lang} busy={busy} join={load}/>}
    </>}
  </>;
}
