import { describe, expect, it } from 'vitest';
import type { EsiAssetRow } from '../characterData';
import { fittingFromAssets } from '../currentShip';

const row = (item_id: number, type_id: number, location_id: number, location_flag: EsiAssetRow['location_flag'], quantity = 1): EsiAssetRow => ({ item_id, type_id, quantity, location_id, location_type: 'item', location_flag, is_singleton: true });
const ship = { ship_item_id: 900, ship_name: 'My Ship', ship_type_id: 587 };

describe('fittingFromAssets', () => {
  it('keeps only slot/bay rows that sit directly in the ship', () => {
    const rows = [
      row(1, 100, 900, 'HiSlot0'), row(2, 200, 900, 'MedSlot1'), row(3, 300, 900, 'DroneBay', 5), row(4, 400, 900, 'Cargo', 99),
      row(5, 500, 777, 'HiSlot0'), row(6, 600, 900, 'Implant'),
    ];
    expect(fittingFromAssets(rows, ship)).toEqual({
      name: 'My Ship', ship_type_id: 587,
      items: [{ flag: 'HiSlot0', quantity: 1, type_id: 100 }, { flag: 'MedSlot1', quantity: 1, type_id: 200 }, { flag: 'DroneBay', quantity: 5, type_id: 300 }],
    });
  });
  it('gives rows nested inside a fitted module the parent slot flag (loaded charge)', () => {
    const rows = [row(1, 100, 900, 'HiSlot2'), row(2, 150, 1, 'AutoFit', 20)];
    expect(fittingFromAssets(rows, ship).items).toEqual([{ flag: 'HiSlot2', quantity: 1, type_id: 100 }, { flag: 'HiSlot2', quantity: 20, type_id: 150 }]);
  });
  it('returns an empty item list when nothing is fitted', () => {
    expect(fittingFromAssets([], ship).items).toEqual([]);
  });
});
