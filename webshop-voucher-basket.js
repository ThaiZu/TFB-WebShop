import {voucherProductPortions} from './webshop-voucher-targets.js';
import {availablePortions,basketProductUnits} from './webshop-stock.js';

// null means the customer must still choose a product or configure it manually.
export function planVoucherBasket(voucher,catalogue,basket,mode) {
  const {products,categories}=voucher.targets||{};
  if(!products?.length || categories?.length)return null;
  const lines=[];
  for(const target of products) {
    const product=catalogue.find(item=>Number(item.id)===Number(target.id));
    if(!product || product.is_weighted || product.has_composition || product.has_menu_options || product.has_personalization ||
       (mode==='delivery' && (product.no_delivery || product.office_delivery===false)))return null;
    const [match]=voucherProductPortions({targets:{products:[target]}},product);
    if(!match || (!match.value && product.portionOptions?.length>1))return null;
    const portion=match.value||'entier';
    const option=product.portionOptions?.find(item=>item.v===portion);
    if(!option && (portion!=='entier' || product.office_whole_available===false))return null;
    const portionId=option?.id_product_portion??null;
    const current=[...basket,...lines];
    if(current.some(line=>Number(line.productId)===Number(product.id) && line.qty>0 &&
      (line.portion||'entier')===portion && Number(line.id_product_portion??0)===Number(portionId) &&
      !line.bundleId && !line.bundleOfferId && !line.menu_selection && !line.promotion_group))continue;
    if(availablePortions(product.availability,portion,basketProductUnits(current,product.id))===0)
      return {error:product.availability.status==='uninitialized'?'stock.uninitialized':'stock.quantityChanged'};
    const portionLabel=portion==='entier' ? product.wholeLabel : match.label;
    lines.push({
      productId:product.id,name:product.name+(portionLabel?', '+portionLabel:''),
      qty:1,price:option?.price??product.price,basePrice:product.price,options:[],
      portion,id_product_portion:portionId,cat:product.cat,crossPortion:!!product.crossPortion,
      lead_time:product.lead_time||0,no_delivery:!!product.no_delivery,available_slots:product.available_slots??null,
    });
  }
  return {lines};
}
