import {localCatalogueImage} from './webshop-local-images.js';
import './webshop-loyalty-catalog.css';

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

export function RewardProducts({products, t}) {
  if (!products?.length) return null;
  return <ul className="ws-reward-products">{products.map(product =>
    <RewardProduct key={product.id + ':' + product.name} product={product} t={t}/>
  )}</ul>;
}
