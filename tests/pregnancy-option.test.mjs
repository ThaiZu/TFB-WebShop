import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pregnancyOptionApplies, pregnancyOrderNote, orderNoteWithPregnancy } from '../webshop-pregnancy-option.js';

test('la case ne concerne que les plateaux fromage', () => {
  assert.equal(pregnancyOptionApplies({ id: 2200001 }), true);
  assert.equal(pregnancyOptionApplies({ id: '2200003' }), true);
  assert.equal(pregnancyOptionApplies({ id: 2200004 }), true);
  assert.equal(pregnancyOptionApplies({ id: 2200006 }), false); // salaisons, pomme de terre
  assert.equal(pregnancyOptionApplies({ id: 5610001 }), false);
  assert.equal(pregnancyOptionApplies(null), false);
});

test('la note de commande liste les plateaux cochés', () => {
  const basket = [
    { name: 'Plateau de fromage', qty: 2, pregnancy_safe: true },
    { name: 'Plateau de fromage', qty: 1 },
    { name: 'Plateau Raclette - Classique', qty: 1, pregnancy_safe: true },
  ];
  assert.equal(pregnancyOrderNote(basket),
    'Version femme enceinte : Plateau de fromage × 2, Plateau Raclette - Classique × 1');
  assert.equal(pregnancyOrderNote([{ name: 'Plateau de fromage', qty: 1 }]), null);
});

test('la note du client est gardée, la ligne femme enceinte vient après', () => {
  const basket = [{ name: 'Plateau de fromage', qty: 1, pregnancy_safe: true }];
  assert.equal(orderNoteWithPregnancy('Livrer à l’accueil', basket),
    'Livrer à l’accueil\nVersion femme enceinte : Plateau de fromage × 1');
  assert.equal(orderNoteWithPregnancy('', basket), 'Version femme enceinte : Plateau de fromage × 1');
  assert.equal(orderNoteWithPregnancy('  ', []), null);
  assert.equal(orderNoteWithPregnancy('Merci', []), 'Merci');
});
