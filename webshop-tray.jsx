import { menuAvailabilityKey } from './webshop-menu-availability.js';
import { changeTray } from './webshop-composition.js';

export function useTrayDefinition(shopId, productId, date, lang, mode) {
  const key = menuAvailabilityKey(shopId, productId, date, lang, mode);
  const [result, setResult] = React.useState(null);
  React.useEffect(() => {
    setResult(null);
    if (!productId || !shopId) return;
    const controller = new AbortController();
    const signal = controller.signal;
    window.WSCatalog.composition({ shopId, productId, date, lang, mode, signal })
      .then(definition => { if (!signal.aborted) setResult({ key, definition }); })
      .catch(() => { if (!signal.aborted) setResult({ key, definition: null }); });
    return () => controller.abort();
  }, [key]);
  return result?.key === key ? result.definition : undefined;
}

export function TraySelector({ definition, tray, setCounts, changed, Counters, t }) {
  if (!tray) return <p role="alert">{t('tray.unavailable')}</p>;
  const title = definition.name || t('tray.title');
  const max = definition.max_pieces;
  const rows = tray.rows.map(row => ({
    ...row, img: row.image_url, delta: Number(row.price_delta),
    hint: !row.is_available ? t('tray.soldOut') : row.limit < max ? t('tray.limit', { count: row.limit }) : '',
  }));
  return <section className="pdm-options pdm-tray" aria-label={title}>
    <div className="pdm-step" data-state={tray.valid ? 'done' : 'active'}>
      <div className="pdm-step__head">
        <span className="pdm-step__label">{title}</span>
        <span className="pdm-step__note" aria-live="polite">{tray.total}/{max}</span>
      </div>
      <div className="pdm-tray__progress" role="progressbar" aria-label={title} aria-valuenow={Math.min(max, tray.total)} aria-valuemin={0} aria-valuemax={max}>
        {max <= 60 ? Array.from({ length: max }, (_, i) => <span key={i} className={i < tray.total ? 'is-filled' : ''}/>)
          : <span className="is-filled" style={{ flex: '0 0 ' + Math.min(100, 100 * tray.total / max) + '%' }}/>}
      </div>
      {changed && <p role="status">{t('tray.changed')}</p>}
      {tray.unavailable && <p role="alert">{t('tray.unavailable')}</p>}
      {!tray.unavailable && tray.excess && <p role="alert">{t('tray.invalid')}</p>}
      <Counters t={t} rows={rows} full={tray.full}
        onChange={(id, delta) => setCounts(counts => changeTray(definition, counts, id, delta))}/>
    </div>
  </section>;
}
