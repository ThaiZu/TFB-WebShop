/* =====================================================================
   WSOrders : order placement API stub
   ---------------------------------------------------------------------
   The checkout wizard calls WSOrders.place(payload) to confirm an order.
   To wire a real backend, set:
     window.WSOrders.endpoint = 'https://your-host/orders';
   Endpoints expected:
     POST {endpoint}                     -> { orderId, status, total, paymentUrl? }
     POST {payEndpoint} {orderId}        -> { ok, checkoutUrl }   (paiement hébergé)
     GET  {endpoint}/:id                 -> Order
     GET  {endpoint}/me                  -> Order[]  (current customer)
     POST {endpoint}/:id/cancel          -> { ok }
     POST {endpoint}/:id/resend-confirmation -> { ok, email, retryAfter }
     POST {endpoint}/:id/email-confirmation  -> { ok }   (guest order, body { email })

   Request body for POST {endpoint}:
   {
     shopId, mode,
     slot:     { date, slotId, label },
     basket:   [{ productId, qty, portion?, options?, bundleId?, bundleSlots? }],
     voucher:  "CODE" | null,
     customer: { id?, email, firstName, lastName, phone, officeId? },
     payment:  { method },
     delivery: { officeId?, tourId?, address? }   // delivery mode only
   }
   ===================================================================== */
(function () {
  /* Jeton porteur, source unique du module. Seul `place` le transmettait ; get,
     listMine et cancel appelaient des routes qui exigent d'être le PROPRIÉTAIRE
     connecté (GET /orders/:id le vérifie explicitement). Sans en-tête, elles
     répondent 401 : silencieusement converti en `null` ou `[]`, c'est-à-dire en
     « vous n'avez aucune commande ». */
  const authHeaders = () => {
    if (window.WSAuth && typeof window.WSAuth.authHeaders === 'function') return window.WSAuth.authHeaders();
    try { const t = window.WSSessionStorage.getItem('ws_auth_token'); return t ? { 'Authorization': 'Bearer ' + t } : {}; }
    catch (_) { return {}; }
  };

  async function accountJson(path, options, notFound = false) {
    const url = api.endpoint?.replace(/\/orders\/?$/, '') + path;
    if (!api.endpoint || !window.WSAuth?.authenticatedJson) throw new Error('Account API is unavailable.');
    const { response, data } = await window.WSAuth.authenticatedJson(url, { credentials: 'include', ...options });
    if (response.status === 404 && notFound) return null;
    if (!response.ok) throw new Error('Account history could not be loaded.');
    return data;
  }


  /* Demander le mode « embedded » tant que l'API ne prend pas en charge
     la création de sessions « form ». Les deux modes s'affichent dans le modal. */
  const STRIPE_UI_MODE = 'embedded';
  const ON_PAGE_MODES = ['form', 'embedded'];
  const isOnPageCheckout = session => ON_PAGE_MODES.includes(session?.uiMode);

  // The order-scoped credential is the only one needed after a quick order.
  // Never send the temporary bearer to Stripe, account or history endpoints.
  const volatileTokens = new Map();
  let volatilePending = null;
  window.addEventListener?.('ws:payment-logout', () => {
    volatileTokens.clear();
    volatilePending = null;
  });

  // Keep the original orderRef field for tabs saved before multiple orders were supported.
  function pendingRefs() {
    if (volatilePending) return volatilePending;
    try {
      const entry = JSON.parse(sessionStorage.getItem('ws.pendingPay'));
      const refs = [entry?.orderRef, ...(Array.isArray(entry?.previous) ? entry.previous : [])];
      return [...new Set(refs.filter(ref => typeof ref === 'string' && /^WEB-\d+-\d{8}-[A-F0-9]{6}$/.test(ref)))];
    } catch { return []; }
  }

  function storePending(refs) {
    const [orderRef, ...previous] = refs;
    try {
      if (orderRef) sessionStorage.setItem('ws.pendingPay', JSON.stringify({ orderRef, previous }));
      else sessionStorage.removeItem('ws.pendingPay');
      volatilePending = null;
    } catch { volatilePending = refs; }
  }

  function orderToken(ref) {
    try { return sessionStorage.getItem('ws.order.token.' + ref) || volatileTokens.get(ref); }
    catch { return volatileTokens.get(ref); }
  }
  // A signed-in shopper must prove ownership through the account API. Never
  // retry a denied request with an order capability left in this tab.
  function guestToken(ref) {
    return authHeaders().Authorization ? null : orderToken(ref);
  }
  function ownerRequest(ref, suffix, options = {}) {
    const token = guestToken(ref);
    const url = api.endpoint + '/' + encodeURIComponent(ref) + suffix;
    const headers = token ? {'X-Webshop-Order-Token':token} : authHeaders();
    const request = {...options, credentials:token ? 'omit' : 'include', headers:{...options.headers, ...headers}};
    return !token && suffix ? window.WSAuth.authenticatedFetch(url, request) : fetch(url, request);
  }

  const api = {
    isGuestOrder: ref => Boolean(guestToken(ref)),
    pendingGuestOrders: () => pendingRefs().filter(ref => Boolean(guestToken(ref))),
    finishPayment(ref) {
      const refs = pendingRefs();
      if (refs.includes(ref)) storePending(refs.filter(item => item !== ref));
    },
    isOnPageCheckout,
    endpoint: null,
    payEndpoint: null,   // POST /payments/checkout, session de paiement hébergée

    /* Place an order. Throws on network / server error. */
    async place(payload, quickSession = null) {
      if (quickSession && (quickSession.requestKey !== payload.requestKey || !quickSession.token ||
          quickSession.shopId !== Number(payload.shopId) || !(quickSession.expiresAt > Date.now()) ||
          payload.mode !== 'collect' || payload.payment?.method !== 'stripe' || payload.customer)) {
        throw Object.assign(new Error('Invalid quick session.'), {code:'WEBSHOP_QUICK_SESSION_INVALID', orderRejected:true});
      }
      if (api.endpoint) {
        const r = await fetch(api.endpoint, {
          method: 'POST', credentials: quickSession ? 'omit' : 'include',
          headers: { 'Content-Type': 'application/json', 'Accept-Language': window.WSI18n?.getLang?.() || 'fr', ...(quickSession ? {Authorization:'Bearer ' + quickSession.token} : authHeaders()) },
          body: JSON.stringify(payload),
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok) {
          if (!j || typeof j.orderRef !== 'string' || !j.orderRef.trim()) {
            throw new Error('Order confirmation is invalid.');
          }
          if (quickSession && (typeof j.guestAccessToken !== 'string' || !j.guestAccessToken.trim())) {
            throw new Error('Order token missing.');
          }
          const result = { ok: true, ...j };
          if (result.guestAccessToken && result.orderRef) {
            try { sessionStorage.setItem('ws.order.token.' + result.orderRef, result.guestAccessToken); }
            catch (_) { volatileTokens.set(result.orderRef, result.guestAccessToken); }
          }
          if (result.paymentType === 'stripe' && result.orderRef) {
            storePending([result.orderRef, ...pendingRefs().filter(ref => ref !== result.orderRef)]);
            try { sessionStorage.setItem('ws.lastPay', result.orderRef); } catch (_) {}
          }
          return result;
        }
        // L'API renvoie {error:"…", detail:"…"}, on AFFICHE la cause réelle
        // (avant : « Erreur 500 » générique alors que le motif était dans la réponse).
        const base = (typeof j.error === 'string' && j.error)
          ? j.error
          : (j.error?.message || j.description || `Error ${r.status}`);
        // « Stock insuffisant » sans nom de produit est inutilisable sur un
        // panier de dix lignes : le client ne sait pas quoi retirer. Le serveur
        // renvoie product et available, on les affiche.
        const quoi = j.product ? ` : « ${j.product} »` : '';
        const reste = (typeof j.available === 'number')
          ? (j.available > 0 ? ` (il en reste ${j.available})` : ' (il n\'en reste aucune)')
          : '';
        const error = new Error(base + quoi + reste + (j.detail ? (', ' + j.detail) : ''));
        error.status = r.status;
        error.orderRejected = r.status >= 400 && r.status < 500 && r.status !== 408;
        error.code = j.code || j.error?.code || j.description;
        error.quote = j.errors?.quote || j.error?.errors?.quote;
        throw error;
      }
      // Go-live : plus de simulation de commande. Sans API configurée, on
      // refuse : une commande ne peut jamais « réussir » à blanc.
      throw new Error('API commandes indisponible : commande non enregistrée.');
    },

    /* Démarre le PAIEMENT HÉBERGÉ (Stripe Checkout) d'une commande DÉJÀ
       enregistrée par place(). Rend { ok, orderId, checkoutUrl } ; jette avec
       le motif serveur sinon (503 Stripe non configuré, 502 échec Stripe).
       Étape séparée de place() : l'enregistrement et l'encaissement sont deux
       routes serveur distinctes, le serveur confirme le paiement auprès de Stripe. */
    async pay(orderRef) {
      if (!orderRef || !api.endpoint) throw new Error('Payment API is unavailable.');
      const returnUrl = new URL(window.location.pathname, window.location.origin);
      const response = await ownerRequest(orderRef, '/stripe-checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ return_url: returnUrl.href, locale: window.WSI18n?.getLang?.() || 'en', ui_mode: STRIPE_UI_MODE }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const code = result.code || result.error?.code || result.description;
        const allowed = ['WEBSHOP_STRIPE_AMOUNT_INVALID', 'WEBSHOP_STRIPE_NOT_CONFIGURED', 'WEBSHOP_STRIPE_RECONCILIATION_REQUIRED', 'WEBSHOP_STRIPE_RETURN_URL_INVALID'];
        const error = new Error('Payment session could not be created.');
        if (allowed.includes(code)) error.code = code;
        throw error;
      }
      if (result.status === 'paid') return result;
      if (isOnPageCheckout(result) && result.status === 'open') {
        if (!/^pk_(test|live)_[A-Za-z0-9]+$/.test(result.publishableKey || '') || !/^acct_[A-Za-z0-9]+$/.test(result.stripeAccount || '') || !/^cs_[A-Za-z0-9_]+_secret_/.test(result.clientSecret || '')) throw new Error('Payment session is invalid.');
        return result;
      }
      if (result.status === 'pending') {
        returnUrl.searchParams.set('stripe', 'return'); returnUrl.searchParams.set('orderRef', orderRef);
        return { ...result, pendingUrl: returnUrl.href };
      }
      let url;
      try { url = new URL(result.url); } catch (_) { throw new Error('Payment redirect is invalid.'); }
      if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com' || url.username || url.password || (url.port && url.port !== '443')) throw new Error('Payment redirect is invalid.');
      return { ...result, checkoutUrl: url.href };
    },

    // Reconcile an existing payment. This endpoint never creates a payment or order.
    async paymentStatus(orderRef) {
      if (!orderRef || !api.endpoint) throw new Error('Payment API is unavailable.');
      const response = await ownerRequest(orderRef, '/stripe-status', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const result = await response.json().catch(() => null);
      const invalidFailure = result?.status === 'failed' && (result.orderRef !== orderRef ||
        !Number.isSafeInteger(result.amountMinor) || result.amountMinor <= 0 || result.currency !== 'eur');
      if (!response.ok || invalidFailure || !['paid', 'unpaid', 'processing', 'expired', 'failed', 'not_started', 'pending'].includes(result?.status)) {
        throw Object.assign(new Error('Payment status could not be verified.'), { httpStatus: response.status });
      }
      return result;
    },

    /* Fetch a single order (e.g. for the confirmation page). */
    async get(id) {
      if (!id) return null;
      if (api.endpoint) {
        try {
          if (authHeaders().Authorization) return await accountJson('/orders/' + encodeURIComponent(id));
          const r = await ownerRequest(id, '');
          if (r.ok) return await r.json();
          console.error('[commandes] lecture refusée, HTTP ' + r.status);
        } catch (e) { console.error('[commandes] lecture injoignable', e); }
      }
      return null;
    },

    /* List the current customer's orders. */
    async listMine() {
      const orders = await accountJson('/orders/me');
      if (!Array.isArray(orders)) throw new Error('Order history response is invalid.');
      return orders;
    },

    getStoreOrder(id) {
      return accountJson('/orders/store/' + encodeURIComponent(id));
    },

    listTransactions(before, signal) {
      const query = before ? '?before=' + encodeURIComponent(before) : '';
      return accountJson('/transactions/me' + query, { signal });
    },

    async getPaymentReceipt(orderRef) {
      const result = await accountJson('/orders/' + encodeURIComponent(orderRef) + '/payment-receipt');
      const url = new URL(result?.url);
      if (url.protocol !== 'https:' || url.hostname !== 'pay.stripe.com' || url.username || url.password
        || (url.port && url.port !== '443') || !url.pathname.startsWith('/receipts/')) {
        throw new Error('Stripe payment receipt URL is invalid.');
      }
      return url.href;
    },

    getTransaction(id) {
      return accountJson('/transactions/me/' + encodeURIComponent(id));
    },

    async getTransactionReceipt(id) {
      if (!api.endpoint || !window.WSAuth?.authenticatedBlob) throw new Error('Account API is unavailable.');
      const endpoint = api.endpoint.replace(/\/orders\/?$/, '');
      const {response, data} = await window.WSAuth.authenticatedBlob(
        endpoint + '/transactions/me/' + encodeURIComponent(id) + '/receipt/pdf',
        {credentials: 'include'},
      );
      if (!response.ok || !response.headers.get('content-type')?.includes('application/pdf')) {
        throw new Error('Sales document is unavailable.');
      }
      return data;
    },

    resolveReceipt(token, signal) {
      return accountJson('/transactions/me/resolve-receipt', {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      }, true);
    },

    async confirmationVerification(ref, payload, confirm = false) {
      if (!ref || !api.endpoint || !authHeaders().Authorization) return {};
      const action = confirm ? 'verify-confirmation-email' : 'confirmation-code';
      try {
        const { response, data } = await window.WSAuth.authenticatedJson(
          api.endpoint + '/' + encodeURIComponent(ref) + '/' + action, {
            method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
        if (response.status === 429) return { retryAfter: Number(data?.retryAfter) || 60 };
        return response.ok ? data : {};
      } catch { return {}; }
    },

    /* Send the confirmation e-mail again. The server picks the address, checks
       ownership and limits repeats. Never reports a success it did not confirm. */
    async resendConfirmation(ref) {
      const failure = { ok: false, email: '', retryAfter: 0 };
      if (!ref || !api.endpoint || !authHeaders().Authorization) return failure;
      try {
        const { response, data } = await window.WSAuth.authenticatedJson(
          `${api.endpoint}/${encodeURIComponent(ref)}/resend-confirmation`, { method: 'POST', credentials: 'include' });
        const retryAfter = Number(data?.retryAfter) > 0 ? Number(data.retryAfter) : 60;
        if (response.status === 429) return { ...failure, retryAfter };
        if (!response.ok || data?.ok !== true) return failure;
        return { ok: true, email: typeof data.email === 'string' ? data.email : '', retryAfter };
      } catch (_) { return failure; }
    },

    /* Confirmation e-mail of an order placed without an account, to the address typed on
       the confirmation. Proves ownership with the order token, like the other guest calls. */
    async emailConfirmation(ref, email) {
      if (!ref || !email || !api.endpoint || !guestToken(ref)) return { ok: false };
      try {
        const response = await ownerRequest(ref, '/email-confirmation', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }),
        });
        const result = await response.json().catch(() => null);
        if (response.status === 429) {
          const delay = Number(result?.retryAfter);
          return { ok: false, retryAfter: Number.isSafeInteger(delay) && delay > 0 ? delay : 60 };
        }
        if (response.status === 422) return { ok: false, invalid: true };
        if ([403, 409].includes(response.status)) return { ok: false, unavailable: true };
        return { ok: response.status === 200 && result?.ok === true };
      } catch (_) { return { ok: false }; }
    },

    /* Cancel an order (server enforces cutoff rules). */
    async cancel(id) {
      if (!id) return { ok: false };
      if (api.endpoint) {
        try {
          if (!authHeaders().Authorization) return {ok:false};
          const {response, data} = await window.WSAuth.authenticatedJson(
            `${api.endpoint}/${encodeURIComponent(id)}/cancel`, {method:'POST', credentials:'include'});
          return {...data, ok:response.ok && data?.ok !== false};
        } catch (_) {}
      }
      return { ok: false, error: 'API commandes indisponible' }; // Go-live : jamais de faux succès
    },
  };

  window.WSOrders = api;
})();
