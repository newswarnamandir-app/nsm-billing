import { MetalCategory } from '../types';

export interface ItemMasterGroup {
  group: string;
  items: string[];
}

export const GOLD_ITEM_GROUPS: ItemMasterGroup[] = [
  {
    group: 'Rings & Bangles',
    items: [
      'Gold Finger Ring (Angti)',
      'Ladies Ring',
      'Gents Ring',
      'Engagement Ring',
      'Cocktail Ring',
      'Gold Bala',
      'Gold Chur',
      'Gold Kankan',
      'Gold Bracelet',
      'Baby Gold Bangle',
      'Shakha Badhano (Gold)',
      'Pola Badhano (Gold)',
      'Noa Badhano (Gold)',
      'Loha Badhano (Gold)',
      'Ratanchur',
    ],
  },
  {
    group: 'Neckwear',
    items: [
      'Gold Chain',
      'Box Chain',
      'Rope Chain',
      'Curb Chain',
      'Gold Necklace',
      'Choker Necklace',
      'Sitahar',
      'Mantasha',
      'Chik',
      'Hansuli',
      'Mangalsutra',
      'Gold Pendant / Locket',
      'Tanmaniya',
    ],
  },
  {
    group: 'Ear, Nose & Head',
    items: [
      'Kanpasha',
      'Jhumka',
      'Ear Studs / Tops',
      'Bali / Hoop Earrings',
      'Sui-Dhaga Earrings',
      'Jhapta',
      'Nose Pin (Nakchabi)',
      'Nath / Nose Ring',
      'Tikli / Maang Tikka',
      'Gold Mukut',
    ],
  },
];

export const DIAMOND_ITEM_GROUPS: ItemMasterGroup[] = [
  {
    group: 'Diamond & Gemstone',
    items: [
      'Diamond Ring',
      'Solitaire Ring',
      'Diamond Earring',
      'Diamond Nose Pin',
      'Diamond Pendant Set',
      'Diamond Bracelet',
      'Navaratna Ring',
      'Gemstone Ring (Panna / Neelam / Ruby / Pokhraj)',
    ],
  },
];

export const SILVER_ITEM_GROUPS: ItemMasterGroup[] = [
  {
    group: 'Jewellery',
    items: [
      'Silver Payel / Anklet',
      'Silver Bichhiya (Toe Ring)',
      'Silver Chain',
      'Silver Bracelet',
      'Silver Ring',
      'Silver Pendant',
      'Silver Nazarbattu',
      'Silver Rakhi',
    ],
  },
  {
    group: 'Baby Silver Products',
    items: [
      'Silver Baby Bangle (Churi / Bala)',
      'Silver Baby Payel (Ghunghroo Anklet)',
      'Silver Baby Nazarbattu Bracelet',
      'Silver Baby Feeding Bowl & Spoon Set (Bati-Chammach)',
      'Silver Baby Glass / Tumbler',
      'Silver Baby Plate',
      'Silver Baby Rattle (Jhunjhuni)',
      'Silver Baby Locket / Tabiz',
      'Silver Annaprashan Gift Set',
    ],
  },
  {
    group: 'Puja & Gift',
    items: [
      'Silver Ghot & Dub',
      'Silver Sindoor Kouto',
      'Silver Coin (5g / 10g / 20g / 50g / 100g)',
      'Silver Ganesh-Laxmi Idol',
      'Silver Panchapradip',
      'Silver Plate / Thali',
      'Silver Bowl / Bati',
      'Silver Glass',
      'Silver Spoon',
    ],
  },
];

export function getItemGroupsForCategory(category: MetalCategory): ItemMasterGroup[] {
  switch (category) {
    case 'Gold 22K':
    case 'Gold 18K':
    case 'Gold 14K':
    case 'Gold 9K':
      return GOLD_ITEM_GROUPS;
    case 'Diamond/Stone':
      return DIAMOND_ITEM_GROUPS;
    case 'Silver':
    case 'Sterling Silver (925)':
      return SILVER_ITEM_GROUPS;
    case 'Custom Metal':
      return [...GOLD_ITEM_GROUPS, ...SILVER_ITEM_GROUPS, ...DIAMOND_ITEM_GROUPS];
    default:
      return GOLD_ITEM_GROUPS;
  }
}

export function getAllFlatItemsForCategory(category: MetalCategory): string[] {
  return getItemGroupsForCategory(category).flatMap((g) => g.items);
}
