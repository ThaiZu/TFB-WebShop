export function quickPhone({phone, phonePrefix}) {
  const digits = phone.replace(/[\s()./-]/g, '');
  return phonePrefix + (phonePrefix === '+39' ? digits : digits.replace(/^0+/, ''));
}

// True when digits are missing. A Belgian number has 9 digits after +32 for a
// mobile (45 to 49) and 8 for a landline (Liège is 4 2… and 4 3…); elsewhere, only the international minimum is known.
export function phoneTooShort(contact) {
  const number = quickPhone(contact).slice(contact.phonePrefix.length);
  if (!/^\d+$/.test(number)) return false;
  if (contact.phonePrefix === '+32') return number.length < (/^4[5-9]/.test(number) ? 9 : 8);
  return contact.phonePrefix.length - 1 + number.length < 8;
}

export function quickValid(contact) {
  return [contact.firstName,contact.lastName].every(value => /\p{L}/u.test(value) && !/\p{Cc}/u.test(value) && value.length <= 255)
    && /^\+[1-9]\d{7,14}$/.test(quickPhone(contact)) && !phoneTooShort(contact);
}

export function quickError(code) {
  switch (code) {
    case 'WEBSHOP_QUICK_SESSION_INVALID': return 'quick.expired';
    case 'WEBSHOP_QUICK_LIMIT': return 'quick.limit';
    case 'WEBSHOP_QUICK_DISABLED': return 'quick.disabled';
    case 'WEBSHOP_QUICK_PHONE_INVALID': return 'smsReset.SMS_RESET_PHONE';
    case 'WEBSHOP_QUICK_INPUT_INVALID': return 'quick.invalid';
    default: return 'quick.failed';
  }
}

// Kept only in CheckoutWizard. This response is never accepted as a WSAuth session.
export async function beginQuickOrder(shopId, contact, requestKey) {
  const started = Date.now();
  const response = await fetch(window.WSAuth.endpoint + '/quick-session', {
    method:'POST', credentials:'omit', cache:'no-store', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id_main_shop:Number(shopId), requestKey, locale:window.WSI18n.getLang(),
      name:contact.firstName.trim(), surname:contact.lastName.trim(), phone:quickPhone(contact)}),
  });
  const result = await response.json();
  if (!response.ok || result?.session_type !== 'quick' || typeof result.access_token !== 'string'
      || !result.access_token.trim() || !Number.isSafeInteger(result.expires_in) || result.expires_in < 1) {
    throw Object.assign(new Error('Quick session unavailable.'), {code:result?.code || result?.error?.code || result?.description});
  }
  return {token:result.access_token, requestKey, shopId:Number(shopId),
    expiresAt:started + Math.min(result.expires_in, 1800) * 1000};
}
