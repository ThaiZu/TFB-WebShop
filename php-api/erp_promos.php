<?php
/* ============================================================================
 * PROMOTIONS « x achetés → y offert(s) » servies par l'ERP.
 *
 *   GET {base}/admin/promotions/buy-x-get-y
 *
 * Pourquoi un fichier à part : ces routes sont sous /admin/ et exigent un
 * jeton ADMIN. Le jeton d'intégration du webshop est un jeton CONSULTANT
 * (perms: consultant.system_config_manage) — vérifié : 200 sur products et
 * recipes, 403 sur /admin/*. Il faut donc une seconde identité, posée dans
 * ws_param.erp_admin_phone / erp_admin_password. Sans ces paramètres, aucune offre ERP.
 *
 * RÈGLE D'OR : la MÊME fonction sert l'affichage (/pricing/promos/cross-portion)
 * et la FACTURATION (POST /orders). Deux résolutions séparées finiraient par
 * diverger, et le client verrait une économie qu'on ne lui débiterait pas.
 *
 * CE QU'ON REFUSE, et pourquoi :
 *  - une récompense qui n'est pas « 100 % de remise » : notre modèle ne sait
 *    dire que « offert ». Une promo à -50 % serait affichée comme un cadeau ;
 *  - une promo hors de sa fenêtre de validité, ou hors de cette boutique ;
 *  - une réponse illisible : on rend null sans remise de secours,
 *    au lieu d'annoncer une promo dont on ne sait rien.
 * ========================================================================== */

/* Jeton ADMIN (identité distincte du jeton d'intégration). Mis en cache
 * disque avec 60 s de marge, comme erp_token(). */
function erp_admin_token($force = false) {
  static $mem = null;
  if (!$force && $mem !== null) return $mem;
  $cfg = function_exists('erp_cfg') ? erp_cfg() : ['base' => ''];
  if ($cfg['base'] === '' || !function_exists('ws_param')) return $mem = '';
  $tel = (string) (ws_param('erp_admin_phone', '') ?: '');
  $mdp = (string) (ws_param('erp_admin_password', '') ?: '');
  if ($tel === '' || $mdp === '') return $mem = '';

  $f = sys_get_temp_dir() . '/ws_erp_adm_' . sha1($cfg['base'] . '|' . $tel) . '.json';
  if (!$force && is_file($f)) {
    $c = json_decode((string) @file_get_contents($f), true);
    if (is_array($c) && ($c['exp'] ?? 0) > time() && ($c['tok'] ?? '') !== '') return $mem = (string) $c['tok'];
  }
  $ctx = stream_context_create(['http' => [
    'method' => 'POST', 'timeout' => (int) ($cfg['timeout'] ?? 6) ?: 6, 'ignore_errors' => true,
    'header' => "Content-Type: application/json\r\nAccept: application/json\r\n",
    'content' => json_encode(['phone' => $tel, 'password' => $mdp]),
  ]]);
  $raw = @file_get_contents($cfg['base'] . '/admin/auth/login', false, $ctx);
  $d = ($raw !== false) ? json_decode($raw, true) : null;
  $tok = is_array($d) ? (string) ($d['access_token'] ?? '') : '';
  if ($tok === '') { if (function_exists('erp_notes')) erp_notes('ERP : connexion admin refusée'); return $mem = ''; }
  @file_put_contents($f, json_encode(['tok' => $tok, 'exp' => time() + max(120, (int) ($d['expires_in'] ?? 1800)) - 60]));
  @chmod($f, 0600);
  return $mem = $tok;
}

/* GET sur une route /admin/ — jeton admin, un rejeu sur 401. */
function erp_admin_get($path, $ttl = 120) {
  $cfg = function_exists('erp_cfg') ? erp_cfg() : ['base' => ''];
  if ($cfg['base'] === '') return null;
  $tok = erp_admin_token();
  if ($tok === '') return null;
  $url = $cfg['base'] . '/' . ltrim($path, '/');
  $file = sys_get_temp_dir() . '/ws_erpadm_' . sha1($url) . '.json';
  if ($ttl > 0 && is_file($file) && (time() - filemtime($file)) < $ttl) {
    $c = json_decode((string) @file_get_contents($file), true);
    if (is_array($c)) return $c;
  }
  $tirer = static function ($t) use ($url, $cfg) {
    $ctx = stream_context_create(['http' => [
      'method' => 'GET', 'timeout' => (int) ($cfg['timeout'] ?? 6) ?: 6, 'ignore_errors' => true,
      'header' => "Accept: application/json\r\nAuthorization: Bearer $t\r\n",
    ]]);
    $raw = @file_get_contents($url, false, $ctx);
    $code = 0;
    foreach (($http_response_header ?? []) as $h) if (preg_match('#^HTTP/\S+\s+(\d{3})#', $h, $m)) $code = (int) $m[1];
    return [$raw, $code];
  };
  [$raw, $code] = $tirer($tok);
  if ($code === 401) [$raw, $code] = $tirer(erp_admin_token(true));
  if ($raw === false || $code >= 400) {
    if (function_exists('erp_notes')) erp_notes('ERP admin HTTP ' . $code . ' sur ' . $path);
    return null;
  }
  $d = json_decode($raw, true);
  if (!is_array($d)) return null;
  if ($ttl > 0) @file_put_contents($file, json_encode($d));
  return $d;
}

/* Adaptateur historique. Le site Vite utilise /webshop/cart/quote.
 * Ici, seules les offres automatiques applicables en ligne sont évaluées. */
function erp_promo_active(array $p, int $shopId, DateTimeImmutable $now): bool {
  if ($shopId <= 0 || ($p['status'] ?? '') !== 'ACTIVE'
      || ($p['activation_mode'] ?? '') !== 'AUTOMATIC'
      || !in_array($p['sales_channel_scope'] ?? 'BOTH', ['WEB_SHOP', 'BOTH'], true)
      || ($p['reward_delivery_mode'] ?? 'IMMEDIATE') !== 'IMMEDIATE') return false;

  $scope = $p['shop_scope_type'] ?? '';
  if ($scope === 'SELECTED_SHOPS') {
    // GROUP_CONCAT dans la liste, tableau dans la fiche.
    $ids = $p['shop_ids'] ?? [];
    if (is_string($ids)) $ids = explode(',', $ids);
    if (!is_array($ids) || !in_array((string)$shopId, array_map('strval', $ids), true)) return false;
  } elseif ($scope !== 'ALL_SHOPS') return false;

  try {
    foreach (['valid_from', 'valid_to'] as $key) {
      if (empty($p[$key])) continue;
      $date = new DateTimeImmutable($p[$key], $now->getTimezone());
      $errors = DateTimeImmutable::getLastErrors();
      if (!empty($errors['warning_count']) || !empty($errors['error_count']) || ($key === 'valid_from' ? $now < $date : $now >= $date)) return false;
    }
  } catch (Throwable $e) { return false; }
  $windows = $p['schedule'] ?? [];
  if (!is_array($windows)) return false;
  $time = $now->format('H:i:s');
  foreach ($windows as $window) {
    if ((int)($window['day_of_week'] ?? 0) === (int)$now->format('N')
        && !empty($window['time_from']) && !empty($window['time_to'])
        && $window['time_from'] <= $time && $time < $window['time_to']) return true;
  }
  return $windows === [];
}

// Une portion précise n'est pas identifiable par le panier historique.
function erp_promo_pool(array $side): ?array {
  $pool = [];
  foreach (['productIds'=>'product', 'categoryIds'=>'category', 'excluded'=>'excluded_product'] as $key=>$name) {
    $targets = $side[$name.'_targets'] ?? $side[$name.'_ids'] ?? [];
    if (!is_array($targets)) return null;
    $ids = [];
    foreach ($targets as $target) {
      if (is_array($target)) {
        if (isset($target['id_product_portion']) || isset($target['product_portion_id'])
            || ($target['portion_scope'] ?? 'ANY') !== 'ANY') return null;
        $target = $key === 'categoryIds' ? ($target['id_category'] ?? null) : ($target['id_product'] ?? null);
      }
      if (!filter_var($target, FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]])) return null;
      $ids[] = (int)$target;
    }
    sort($ids);
    $pool[$key] = $ids;
  }
  return $pool['productIds'] || $pool['categoryIds'] ? $pool : null;
}

function erp_promo_rule(array $p, int $shopId, DateTimeImmutable $now): ?array {
  if (!erp_promo_active($p, $shopId, $now)) return null;
  $trigger = $p['trigger'] ?? null;
  $reward = $p['reward'] ?? null;
  if (!is_array($trigger) || !is_array($reward)
      || ($trigger['quantity_unit'] ?? 'ITEM') !== 'ITEM'
      || ($reward['delivery_mode'] ?? 'IMMEDIATE') !== 'IMMEDIATE'
      || ($reward['selection_strategy'] ?? 'CHEAPEST') !== 'CHEAPEST') return null;
  $type = $reward['type'] ?? '';
  if ($type !== 'FREE' && !($type === 'PERCENTAGE_DISCOUNT' && (float)($reward['value'] ?? 0) === 100.0)) return null;
  $pool = erp_promo_pool($trigger);
  if (!$pool || $pool !== erp_promo_pool($reward)) return null;
  $buy = (int)($trigger['quantity'] ?? 0);
  $free = (int)($reward['quantity'] ?? 0);
  $min = $p['minimum_receipt_gross'] ?? 0;
  $limit = $p['max_applications_per_transaction'] ?? null;
  if ($limit !== null && !filter_var($limit, FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]])) return null;
  $repeat = filter_var($p['is_repeatable'] ?? false, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
  if ($repeat === null) return null;
  if ($buy < 1 || $free < 1 || $buy != $trigger['quantity'] || $free != $reward['quantity']
      || !is_numeric($min) || $min < 0) return null;
  return $pool + [
    'buy'=>$buy, 'free'=>$free, 'threshold'=>$buy + $free,
    'label'=>$p['name'] ?? "$buy achetés → $free offert(s)", 'source'=>'erp',
    'minimum_receipt_gross'=>(float)$min,
    'max_applications_per_transaction'=>$repeat ? $limit : 1,
  ];
}

function erp_cross_portion_rule($shopId, ?array $lines = null, float $subtotal = 0, ?callable $get = null) {
  $get ??= 'erp_admin_get';
  $shopId = (int)$shopId;
  if ($shopId <= 0) return null;
  $tz = 'Europe/Brussels';
  if (function_exists('col_exists') && col_exists('shops', 'timezone')) {
    $tz = row("SELECT timezone FROM shops WHERE id=?", [$shopId])['timezone'] ?? $tz;
  }
  try { $zone = new DateTimeZone($tz); } catch (Throwable $e) { return null; }
  // Ne pas facturer une offre désactivée pendant la durée du cache disque.
  $path = 'admin/promotions/buy-x-get-y';
  $data = $get($path . '?status=ACTIVE&limit=100&id_shop=' . $shopId, 0);
  if (!is_array($data)) return null;
  $items = array_is_list($data) ? $data : ($data['items'] ?? $data['data'] ?? null);
  if (!is_array($items)) return null;
  // Même ordre que PromotionCalculationService::promotionOrder, y compris les ex æquo.
  usort($items, static fn($a, $b) => ((int)($b['priority'] ?? 0) <=> (int)($a['priority'] ?? 0))
    ?: ((int)($a['id'] ?? 0) <=> (int)($b['id'] ?? 0)));
  $now = new DateTimeImmutable('now', $zone);
  foreach ($items as $item) {
    if (!is_array($item) || empty($item['id']) || !erp_promo_active($item, $shopId, $now)) continue;
    if ($lines !== null && round($subtotal * 100) < round((float)($item['minimum_receipt_gross'] ?? 0) * 100)) continue;
    $detail = $get($path . '/' . (int)$item['id'], 0);
    $detail = $detail['data'] ?? $detail;
    if (!is_array($detail) || (int)($detail['id'] ?? 0) !== (int)$item['id']) return null;
    $rule = erp_promo_rule($detail, $shopId, new DateTimeImmutable('now', $zone));
    if ($rule && ($lines === null || cross_portion_discount($rule, $lines, $subtotal) > 0)) return $rule;
  }
  return null;
}

/* La source des promos est-elle l'ERP ? ws_param.promos_source = 'erp'. */
function erp_promos_enabled() {
  if (!function_exists('ws_param')) return false;
  try { return strtolower((string) (ws_param('promos_source', '') ?: '')) === 'erp'; }
  catch (Throwable $e) { return false; }
}

/* RÉSOLVEUR UNIQUE — appelé par l'affichage ET par la facturation.
 * ERP si activé, sinon ws_pricing_rules. Rend null si aucune. */
function cross_portion_rule($shopId, ?array $lines = null, float $subtotal = 0) {
  if (erp_promos_enabled()) {
    $r = erp_cross_portion_rule($shopId, $lines, $subtotal);
    if ($r) return $r;
    // ERP activé mais muet : on ne retombe PAS en silence sur une autre règle
    // — deux promos différentes selon l'humeur du réseau serait pire que rien.
    if (function_exists('erp_notes')) erp_notes('ERP promos activé mais aucune règle exploitable');
    return null;
  }
  try {
    $r = row("SELECT x AS buy, y AS free, threshold, label FROM ws_pricing_rules
               WHERE rule_type='cross_portion' AND active=1 AND (shop_id=? OR shop_id IS NULL)
               ORDER BY shop_id IS NULL LIMIT 1", [(int) $shopId]);
  } catch (Throwable $e) { return null; }
  if (!$r) return null;
  return ['buy' => (int) $r['buy'], 'free' => (int) $r['free'], 'threshold' => (int) $r['threshold'],
          'label' => (string) $r['label'], 'productIds' => [], 'categoryIds' => [], 'excluded' => [],
          'source' => 'local'];
}

/* Ce produit est-il ÉLIGIBLE à la promo ? Sans périmètre ERP (règle locale),
 * on garde le drapeau ws_products.cross_portion — c'est la règle historique. */
function cross_portion_eligible(array $regle, $productId, $catId, $subCatId, $flagLocal) {
  if (($regle['source'] ?? '') !== 'erp') return (bool) $flagLocal;
  $pid = (int) $productId;
  if (in_array($pid, $regle['excluded'], true)) return false;
  if ($regle['productIds'] && in_array($pid, $regle['productIds'], true)) return true;
  if ($regle['categoryIds']) {
    foreach ([(int) $catId, (int) $subCatId] as $c) if ($c && in_array($c, $regle['categoryIds'], true)) return true;
  }
  return false;
}


function erp_whole_quantity($qty): bool {
  return is_numeric($qty) && (int)$qty == $qty && $qty > 0;
}

/* Le sous-total TTC vient exclusivement des prix résolus côté serveur. */
function cross_portion_discount(?array $rule, array $lines, float $subtotal): float {
  if (!$rule || $rule['buy'] <= 0 || $rule['free'] <= 0
      || round($subtotal * 100) < round(($rule['minimum_receipt_gross'] ?? 0) * 100)) return 0;
  // Conserver les quantités par ligne sans allouer un tableau par unité.
  $eligible = [];
  $quantity = 0;
  foreach ($lines as $line) {
    if (!cross_portion_eligible($rule, $line['id'], $line['cat_id'] ?? 0, $line['sub_cat_id'] ?? 0, $line['cross'] ?? false)) continue;
    $qty = $line['qty'];
    if (!erp_whole_quantity($qty) || !is_numeric($line['unit']) || $line['unit'] < 0) continue;
    $eligible[] = $line;
    $quantity += (int)$qty;
  }
  if ($quantity < $rule['threshold']) return 0;
  // ERP : X achetés ET Y offerts dans le panier. La règle locale garde sa tranche historique.
  $size = $rule['source'] === 'erp' ? $rule['buy'] + $rule['free'] : $rule['buy'];
  $times = intdiv($quantity, $size);
  $limit = (int)($rule['max_applications_per_transaction'] ?? 0);
  if ($limit > 0) $times = min($times, $limit);
  $remaining = $times * $rule['free'];
  usort($eligible, fn($a, $b) => $a['unit'] <=> $b['unit']);
  $discount = 0;
  foreach ($eligible as $line) {
    $count = min((int)$line['qty'], $remaining);
    $discount += $count * $line['unit'];
    $remaining -= $count;
    if (!$remaining) break;
  }
  return max(0, min(round($subtotal, 2), round($discount, 2)));
}
