const portions={WHOLE:['entier','1/1'],THREE_QUARTERS:['troisquarts','3/4'],TWO_THIRDS:['deuxtiers','2/3'],ONE_HALF:['demi','1/2'],ONE_THIRD:['tiers','1/3'],ONE_QUARTER:['quart','1/4'],ONE_SIXTH:['sixieme','1/6'],ONE_EIGHTH:['huitieme','1/8']};

export function voucherProductName(target) {
  const fraction = target.portionLabel || (target.portion !== 'WHOLE' && portions[target.portion]?.[1]);
  return fraction ? target.name + ' — ' + fraction : target.name;
}

export function voucherProductSummary(target) {
  const fraction = target.portionLabel || portions[target.portion]?.[1];
  return fraction ? fraction + ' — ' + target.name : target.name;
}

// The wallet knows the technical portion. Use the current shop's display
// label when the matching product is available in this language.
export function voucherDisplayTarget(target, product) {
  if (!product) return target;
  const [match] = voucherProductPortions({targets:{products:[target]}},product);
  return {...target, name:product.name || target.name,
    portionLabel:match?.value==='entier' ? product.wholeLabel : match?.label};
}

// Match the product independently of the currently selected portion.
export function voucherProductPortions(voucher,product) {
  if(!voucher?.targets||!product)return [];
  const targets=[...(voucher.targets.products||[]).filter(target=>Number(target.id)===Number(product.id)),
    ...(voucher.targets.categories||[]).filter(target=>Number(target.id)===Number(product.cat_id??product.cat))];
  const options=product.portionOptions?.length?product.portionOptions:[{v:'entier',label:product.wholeLabel}];
  const result=[];
  for(const target of targets){
    if(target.portion==='ANY'){result.push({value:null,label:null});continue;}
    const portion=portions[target.portion];
    if(!portion)continue;
    const option=options.find(option=>target.portionId!=null?Number(option.id_product_portion)===Number(target.portionId):option.v===portion[0]);
    if(option&&!result.some(item=>item.value===option.v))result.push({value:option.v,label:option.label || portion[1]});
  }
  return result;
}
