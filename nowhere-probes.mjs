// nowhere-probes.mjs: what the resolver should and shouldn't find. Written before the rule it
// tests, in ordinary words. Half of it is about four made-up providers that have nothing to do
// with the demo shops, so a rule that only fits the shops shows up here.
export const OTHERS = [
  { surface_url: 'https://library.example', capabilities: [{ id: 'renew_loan', description: 'Renew the loan on a library book or DVD you already have out. Shows the new due date; renewing needs the member to confirm on the page.' }] },
  { surface_url: 'https://bikes.example', capabilities: [{ id: 'rent_bike', description: 'Rent a city bike or an electric bicycle by the day. Helmets are included; a deposit is held until the bike comes back.' }] },
  { surface_url: 'https://vet.example', capabilities: [{ id: 'book_visit', description: 'Book a checkup or vaccination for a dog, cat or rabbit at a small veterinary clinic. The visit is booked only after the owner approves the exact time.' }] },
  { surface_url: 'https://stars.example', capabilities: [{ id: 'find_constellation', description: 'Find which constellations are above the horizon for a place and an hour. Read-only.' }] },
];
const DECK = 'deckhouse.coffee', CHAIR = 'chairandcomb.studio', HEX = 'hexregistry.dev';
export const SHOPS = {
  yes: [
    ['order a coffee', DECK], ['order one coffee', DECK], ['buy coffee beans', DECK], ['get me a cold brew kit', DECK], ['I need some coffee', DECK], ['cup of coffee please', DECK], ['where can I get coffee?', DECK],
    ['book a haircut', CHAIR], ['book the earliest available basic haircut appointment', CHAIR], ['get my hair cut', CHAIR], ['trim my beard', CHAIR], ['find a barber', CHAIR], ['make a hair appointment', CHAIR], ['book an appointment', CHAIR],
    ['check a hex color', HEX], ['check whether the Harbor palette contains hex FF0000', HEX], ['is this color in the palette', HEX], ['verify a hex value', HEX], ['which colors are in a palette', HEX],
    ['a coffee to go', DECK], ['cofee', DECK], ['ordering coffee', DECK], ['haircuts', CHAIR], ['make an appointment', CHAIR], ['look up a colour', HEX],
  ],
  no: ['book a plumber', 'book a flight', 'book a dentist appointment', 'order a pizza', 'order flowers', 'a plumber', 'fix my sink', 'walk my dog', 'latte', 'reserve a table', 'reserve a table for dinner',
    'check the weather', 'check my email', 'book a hotel room', 'schedule a car service', 'order new tires', 'buy concert tickets', 'read a book', 'change my password', 'find a bar', 'pick up my dry cleaning', 'verify my identity',
    'order a taxi', 'translate a letter', 'renew my passport', 'pay my electric bill',
    'fix a leaky roof', 'wash my car', 'order a cake', 'book a massage', 'find a vet', 'learn to swim', 'paint a portrait', 'plan a wedding', 'teach my kid piano', 'mail a package', 'a new phone',
    'babysitter for Friday', 'tow truck', 'print photos', 'hem my pants', 'find a good book', 'play some music'],
};
export const MADE_UP = {
  yes: [['renew my library book', 'library.example'], ['renew a DVD loan', 'library.example'], ['rent a bike', 'bikes.example'], ['hire a bicycle for a day', 'bikes.example'], ['get my dog vaccinated', 'vet.example'], ['book a checkup for my cat', 'vet.example'], ['which constellations are up tonight', 'stars.example'], ['find a constellation', 'stars.example']],
  no: ['renew my passport', 'rent a car', 'rent an apartment', 'rent a tuxedo', 'book a flight', 'book a plumber', 'book a visit to the dentist', 'find my keys', 'find a plumber', 'find a parking spot', 'order a coffee', 'book a haircut', 'read a poem'],
};

// What it still gets wrong. These are asserted as they are, so that a change shows up.
export const STILL_WRONG = {
  // It points somewhere, and shouldn't: one word is shared, in another sense.
  points: [
    ['paint my house', DECK, 'house'], ['a house cleaner', DECK, 'house'], ['fix my coffee machine', DECK, 'coffee'],
    ['order groceries for pickup', DECK, 'pickup'], ['buy a desk chair', CHAIR, 'chair'], ['buy a hair dryer', CHAIR, 'hair'],
    ['cut the grass', CHAIR, 'cut'], ['file my taxes', CHAIR, 'takes'], ['send a payment to my landlord', CHAIR, 'payment'],
  ],
  // It says nowhere, and a person would have known: the provider never used the word.
  misses: [['espresso', DECK], ['caffeine', DECK], ['shave', CHAIR], ['is FF0000 in Harbor', HEX]],
};
