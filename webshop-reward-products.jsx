import {localCatalogueImage} from './webshop-local-images.js';
import './webshop-loyalty-catalog.css';

function RewardProduct({product, t, onProduct}) {
  const local = localCatalogueImage('product_pictures', [product.id]);
  const [failed, setFailed] = React.useState([]);
  const src = [product.image_url, local].find(url => url && !failed.includes(url));
  const content = <>
    {src ? <img src={src} alt="" width="58" height="58" loading="lazy"
      onError={() => setFailed(urls => [...urls, src])}/> : <small className="ws-reward-no-photo">{t('personal.noPhoto')}</small>}
    <span>{product.name}</span>
  </>;
  return onProduct
    ? <li><button type="button" className="ws-reward-product" onClick={() => onProduct(product)}>{content}</button></li>
    : <li className="ws-reward-product">{content}</li>;
}

export function RewardProducts({products, t, onProduct}) {
  if (!products?.length) return null;
  return <ul className="ws-reward-products">{products.map(product =>
    <RewardProduct key={product.id + ':' + product.name} product={product} t={t} onProduct={onProduct}/>
  )}</ul>;
}
