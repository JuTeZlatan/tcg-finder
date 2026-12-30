// Vitrine : une illustration par jeu (tuiles de l'accueil, bandeau d'un jeu) et quelques belles cartes (écran de connexion,
// accueil d'une collection vide). Images des mêmes sites que les fiches, gardées en cache ; si l'une disparaît, la
// couleur du jeu reste seule derrière son logo.
// `art` : partie de la carte montrée [x, y, largeur, hauteur], de 0 à 1 ; `wide` : même chose pour une grande tuile en
// largeur, dont le logo est à gauche (cadrée sur le visage, à droite du logo).
export const SHOWCASE = {
  pokemon: { image: 'https://assets.tcgdex.net/en/swsh/swsh7/215/high.webp', art: [0.12, 0.1, 0.84, 0.44], wide: [0.08, 0.13, 0.72, 0.26] },
  magic: { image: 'https://cards.scryfall.io/normal/front/d/6/d67be074-cdd4-41d9-ac89-0a0456c4e4b2.jpg', art: [0.08, 0.12, 0.84, 0.42], wide: [0.08, 0.09, 0.7, 0.26] },
  yugioh: { image: 'https://images.ygoprodeck.com/images/cards/54725177.jpg', art: [0.12, 0.19, 0.76, 0.5], wide: [0.13, 0.19, 0.62, 0.26] },
  onepiece: { image: 'https://en.onepiece-cardgame.com/images/cardlist/card/EB05-055_p3.png?261124', art: [0.16, 0.08, 0.8, 0.36], wide: [0.17, 0.15, 0.66, 0.26] },
  lorcana: { image: 'https://api.lorcana.ravensburger.com/images/en/set14/242_92579f77a13caddf161852c918849c0e114b0088.jpg', art: [0.1, 0.06, 0.86, 0.44], wide: [0.19, 0.01, 0.62, 0.26] },
  riftbound: { image: 'https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/f59922f26e859d4d55665cdea31dc4486a51f8f9-744x1039.png?w=620&fm=webp&q=82', art: [0.16, 0.08, 0.8, 0.5], wide: [0.03, 0.06, 0.72, 0.26] },
  swu: { image: 'https://tcgplayer-cdn.tcgplayer.com/product/704335_400w.jpg', art: [0.08, 0.14, 0.84, 0.44], wide: [0.12, 0.08, 0.66, 0.26] },
  dbsfw: { image: 'https://tcgplayer-cdn.tcgplayer.com/product/730155_400w.jpg', art: [0.06, 0.12, 0.88, 0.5], wide: [0.03, 0.12, 0.64, 0.26] },
  dbsmasters: { image: 'https://tcgplayer-cdn.tcgplayer.com/product/733571_400w.jpg', art: [0.1, 0.1, 0.84, 0.46], wide: [0.1, 0.04, 0.68, 0.26] },
  naruto: { image: 'https://cards.narutotcgmythos.com/storage/cards/005140-en-340e41d0.webp', art: [0.06, 0.14, 0.88, 0.34], wide: [0.06, 0.18, 0.88, 0.26] },
  cyberpunk: { image: 'https://tcgplayer-cdn.tcgplayer.com/product/714319_400w.jpg', art: [0.2, 0.08, 0.76, 0.46], wide: [0.09, 0.24, 0.66, 0.26] },
};

export const SHOWCASE_CARDS = [
  ['pokemon', 'https://assets.tcgdex.net/en/swsh/swsh7/215/high.webp'],
  ['magic', 'https://cards.scryfall.io/normal/front/d/6/d67be074-cdd4-41d9-ac89-0a0456c4e4b2.jpg'],
  ['yugioh', 'https://images.ygoprodeck.com/images/cards/54725177.jpg'],
  ['onepiece', 'https://en.onepiece-cardgame.com/images/cardlist/card/EB05-055_p3.png?261124'],
  ['lorcana', 'https://api.lorcana.ravensburger.com/images/en/set14/242_92579f77a13caddf161852c918849c0e114b0088.jpg'],
  ['riftbound', 'https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/f59922f26e859d4d55665cdea31dc4486a51f8f9-744x1039.png?w=620&fm=webp&q=82'],
  ['swu', 'https://tcgplayer-cdn.tcgplayer.com/product/704335_400w.jpg'],
  ['dbsfw', 'https://tcgplayer-cdn.tcgplayer.com/product/730155_400w.jpg'],
  ['dbsmasters', 'https://tcgplayer-cdn.tcgplayer.com/product/733571_400w.jpg'],
  ['naruto', 'https://cards.narutotcgmythos.com/storage/cards/005140-en-340e41d0.webp'],
  ['cyberpunk', 'https://tcgplayer-cdn.tcgplayer.com/product/714319_400w.jpg'],
  ['pokemon', 'https://assets.tcgdex.net/en/swsh/swsh7/218/high.webp'],
  ['magic', 'https://cards.scryfall.io/normal/front/d/5/d5806e68-1054-458e-866d-1f2470f682b2.jpg'],
  ['yugioh', 'https://images.ygoprodeck.com/images/cards/90960358.jpg'],
  ['onepiece', 'https://en.onepiece-cardgame.com/images/cardlist/card/OP17-022_p2.png?261124'],
  ['lorcana', 'https://api.lorcana.ravensburger.com/images/en/set10/241_11ff90bef5951347ca953bf9b74f59071b4811ed.jpg'],
  ['riftbound', 'https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/608f786c30a7e80db87d3c2d45bc0c26b0840c5e-744x1039.png?w=620&fm=webp&q=82'],
  ['swu', 'https://tcgplayer-cdn.tcgplayer.com/product/704306_400w.jpg'],
  ['dbsfw', 'https://tcgplayer-cdn.tcgplayer.com/product/713347_400w.jpg'],
  ['dbsmasters', 'https://tcgplayer-cdn.tcgplayer.com/product/684067_400w.jpg'],
  ['cyberpunk', 'https://tcgplayer-cdn.tcgplayer.com/product/729850_400w.jpg'],
  ['pokemon', 'https://assets.tcgdex.net/en/sv/sv08.5/161/high.webp'],
  ['lorcana', 'https://api.lorcana.ravensburger.com/images/en/set10/242_33750739288ada12ee936b583c7aff6ade0510b1.jpg'],
];
