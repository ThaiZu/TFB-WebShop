<?php
// Adapter only. No HTTP, credentials, database or payment required.
require __DIR__ . '/../erp_promos.php';

$now = new DateTimeImmutable('2026-12-30 12:00:00', new DateTimeZone('Europe/Brussels'));
$pool = ['product_ids'=>[101, 102]];
$promo = [
  'status'=>'ACTIVE', 'shop_scope_type'=>'SELECTED_SHOPS', 'shop_ids'=>[2, 4],
  'activation_mode'=>'AUTOMATIC', 'sales_channel_scope'=>'WEB_SHOP', 'is_repeatable'=>true,
  'trigger'=>['quantity'=>2, 'quantity_unit'=>'ITEM'] + $pool,
  'reward'=>['quantity'=>1, 'type'=>'PERCENTAGE_DISCOUNT', 'value'=>100,
    'selection_strategy'=>'CHEAPEST', 'delivery_mode'=>'IMMEDIATE'] + $pool,
];
$n = 0;
function expectDiscount(string $label, float $expected, array $changes = [], int $qty = 3, ?array $cart = null) {
  global $promo, $now, $n;
  $rule = erp_promo_rule(array_replace_recursive($promo, $changes), 2, $now);
  $lines = $cart ?? [['id'=>101, 'unit'=>5, 'qty'=>$qty]];
  $subtotal = array_sum(array_map(fn($line) => $line['unit'] * $line['qty'], $lines));
  $actual = cross_portion_discount($rule, $lines, $subtotal);
  if ($actual !== $expected) throw new RuntimeException("$label expected $expected got $actual");
  $n++;
}

expectDiscount('2+1', 5);
expectDiscount('missing gift', 0, [], 2);
expectDiscount('not 2 gifts for 4 units', 5, [], 4);
expectDiscount('2 complete groups', 10, [], 6);
expectDiscount('once', 5, ['is_repeatable'=>false], 6);
expectDiscount('limit', 10, ['max_applications_per_transaction'=>2], 9);
expectDiscount('explicit free', 5, ['reward'=>['type'=>'FREE']]);
expectDiscount('cheapest', 2.45, [], 3, [['id'=>101,'unit'=>5,'qty'=>2], ['id'=>102,'unit'=>2.45,'qty'=>1]]);
expectDiscount('exact minimum', 5, ['minimum_receipt_gross'=>'15.00']);
expectDiscount('ordinary purchases count toward minimum', 5, ['minimum_receipt_gross'=>'100.00'], 3,
  [['id'=>101,'unit'=>5,'qty'=>3], ['id'=>999,'unit'=>85,'qty'=>1]]);
expectDiscount('all shops and channels', 5, ['shop_scope_type'=>'ALL_SHOPS','sales_channel_scope'=>'BOTH']);
expectDiscount('comma separated ids', 5, ['shop_ids'=>'1,2']);
expectDiscount('start inclusive', 5, ['valid_from'=>'2026-12-30 12:00:00']);
expectDiscount('schedule start', 5, ['schedule'=>[['day_of_week'=>3, 'time_from'=>'12:00:00','time_to'=>'13:00:00']]]);
foreach ([
  'voucher only'=>['activation_mode'=>'VOUCHER_ONLY'],
  'POS only'=>['sales_channel_scope'=>'POS'],
  'minimum'=>['minimum_receipt_gross'=>'100.00'],
  'one cent under'=>['minimum_receipt_gross'=>'15.01'],
  'wrong shop'=>['shop_ids'=>[1,3]],
  'inactive'=>['status'=>'DRAFT'],
  'end exclusive'=>['valid_to'=>'2026-12-30 12:00:00'],
  'future'=>['valid_from'=>'2026-12-30 12:00:01'],
  'bad boundary'=>['valid_from'=>'2026-02-31'],
  'schedule end'=>['schedule'=>[['day_of_week'=>3,'time_from'=>'10:00:00','time_to'=>'12:00:00']]],
  'wrong weekday'=>['schedule'=>[['day_of_week'=>4,'time_from'=>'10:00:00','time_to'=>'14:00:00']]],
  'partial discount'=>['reward'=>['value'=>50]],
  'later voucher'=>['reward'=>['delivery_mode'=>'VOUCHER']],
  'different gift'=>['reward'=>['product_ids'=>[999]]],
  'fraction'=>['trigger'=>['quantity_unit'=>'PIECE_FRACTION']],
  'specific portion'=>['trigger'=>['product_targets'=>[['id_product'=>101,'id_product_portion'=>4]]]],
  'excluded'=>['trigger'=>['excluded_product_ids'=>[101]],'reward'=>['excluded_product_ids'=>[101]]],
] as $case=>$change) expectDiscount($case, 0, $change);

$category = ['category_targets'=>[['id_category'=>7,'portion_scope'=>'ANY']]];
expectDiscount('category target', 5, ['trigger'=>$category,'reward'=>$category], 3,
  [['id'=>222,'cat_id'=>7,'unit'=>5,'qty'=>3]]);
expectDiscount('fraction cannot round up', 0, [], 3, [['id'=>101,'unit'=>5,'qty'=>2.4]]);
expectDiscount('fraction cannot be truncated', 0, [], 3, [['id'=>101,'unit'=>5,'qty'=>3.001]]);
expectDiscount('small fractions cannot create a gift', 0, [], 3, array_fill(0,3,['id'=>101,'unit'=>5,'qty'=>0.01]));
expectDiscount('negative price', 0, [], 3, [['id'=>101,'unit'=>-5,'qty'=>3]]);
expectDiscount('invalid cap', 0, ['max_applications_per_transaction'=>0]);
expectDiscount('negative cap', 0, ['max_applications_per_transaction'=>-1]);
expectDiscount('large cart', 5, ['is_repeatable'=>false], 10000000);

// Deliberately unsorted. Higher priority offers can miss either the receipt or the quantity.
$offers = [
  8 => ['priority'=>2, 'name'=>'later'] + $promo,
  4 => ['priority'=>2, 'name'=>'first'] + $promo,
  2 => ['priority'=>4, 'name'=>'large', 'minimum_receipt_gross'=>30] + $promo,
  1 => ['priority'=>3, 'name'=>'bulk', 'trigger'=>['quantity'=>4]+$pool] + $promo,
];
$get = static function ($path, $ttl) use ($offers) {
  if ($ttl !== 0) throw new RuntimeException('Stale offer cache');
  if (str_contains($path, '?')) return ['items'=>array_map(fn($id)=>['id'=>$id]+$offers[$id],array_keys($offers))];
  $id = (int)basename($path);
  return ['data'=>['id'=>$id]+$offers[$id]];
};
foreach ([3=>'first', 5=>'bulk', 6=>'large', 1=>null] as $qty=>$expected) {
  $found = erp_cross_portion_rule(2, [['id'=>101,'unit'=>5,'qty'=>$qty]], $qty*5, $get);
  if (($found['label'] ?? null) !== $expected) throw new RuntimeException("Wrong priority for quantity $qty");
  $n++;
}
$local = ['buy'=>2,'free'=>1,'threshold'=>2,'source'=>'local'];
if (cross_portion_discount($local, [['id'=>1,'qty'=>4,'unit'=>5,'cross'=>true]], 20) !== 10.0) {
  throw new RuntimeException('Local rule changed');
}
echo "OK $n ERP checks and local rule\n";
