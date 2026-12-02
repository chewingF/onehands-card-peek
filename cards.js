(() => {
  'use strict';

  // Hardness is the return spring coefficient per unit mass (s⁻²).
  const hardnessRange = Object.freeze({min: 150, max: 300});
  const basicDeck = Object.freeze({name: '基础牌', hardness: 180});
  const faces = [
    Object.freeze({key: '9c', rank: '9', suit: 'club', label: '梅花 9'}),
    Object.freeze({key: 'Ad', rank: 'A', suit: 'diamond', label: '方块 A'})
  ];

  function createCard(deck = basicDeck, face = faces[0], label) {
    // Existing demo callers may still select a face by its original deal index.
    if (typeof face === 'number') face = faces[face];
    return {deck, face, label: label ?? face.label, hardness: deck.hardness};
  }

  function createHand(deck = basicDeck) {
    return faces.map(face => createCard(deck, face));
  }

  window.PeekCards = Object.freeze({basicDeck, hardnessRange, createCard, createHand});
})();
