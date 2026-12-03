import { describe, expect, it } from 'vitest';
import type { Product } from '@/types';
import {
  effectiveSellMode,
  filterByConversion,
  filterBySellAs,
  filterByStock,
} from '@/pages/products/productStockFilter';

const base: Product = {
  id: 'p1',
  name: 'Test',
  sku: 'SKU1',
  barcode: '',
  brand: '',
  countryOfOrigin: '',
  category: '',
  supplierId: '',
  description: '',
  uom: 'pcs',
  costPrice: 10,
  sellingPrice: 15,
  images: [],
  stock: 50,
  lowStockThreshold: 5,
} as unknown as Product;

describe('effectiveSellMode', () => {
  it('is piece only when there is no pack conversion', () => {
    expect(effectiveSellMode({ sellMode: 'unit', unitsPerBuyUom: 1 })).toBe('piece');
    expect(effectiveSellMode({ sellMode: 'both', unitsPerBuyUom: undefined })).toBe('piece');
  });

  it('uses the stored sell mode when a conversion exists', () => {
    expect(effectiveSellMode({ sellMode: 'unit', unitsPerBuyUom: 12 })).toBe('unit');
    expect(effectiveSellMode({ sellMode: 'piece', unitsPerBuyUom: 6 })).toBe('piece');
    expect(effectiveSellMode({ sellMode: 'both', unitsPerBuyUom: 24 })).toBe('both');
    expect(effectiveSellMode({ sellMode: undefined, unitsPerBuyUom: 4 })).toBe('unit');
  });
});

describe('filterBySellAs', () => {
  const pack = { ...base, sellMode: 'unit' as const, unitsPerBuyUom: 12 };
  const pieceConverted = { ...base, sellMode: 'piece' as const, unitsPerBuyUom: 6 };
  const both = { ...base, sellMode: 'both' as const, unitsPerBuyUom: 24 };
  const noConversion = { ...base, sellMode: 'unit' as const, unitsPerBuyUom: 1 };

  it('returns everything when filter is empty', () => {
    const all = [pack, pieceConverted, both, noConversion];
    expect(filterBySellAs(all, '')).toHaveLength(4);
  });

  it('piece matches converted piece products and no-conversion products', () => {
    const all = [pack, pieceConverted, both, noConversion];
    const result = filterBySellAs(all, 'piece');
    expect(result).toEqual([pieceConverted, noConversion]);
  });

  it('unit matches pack only and both matches pack & piece', () => {
    const all = [pack, pieceConverted, both, noConversion];
    expect(filterBySellAs(all, 'unit')).toEqual([pack]);
    expect(filterBySellAs(all, 'both')).toEqual([both]);
  });
});

describe('filterByConversion', () => {
  it('keeps only products whose per-pack factor is greater than one', () => {
    const converted = { ...base, unitsPerBuyUom: 12 };
    const plain = { ...base, unitsPerBuyUom: 1 };
    expect(filterByConversion([converted, plain], true)).toEqual([converted]);
    expect(filterByConversion([converted, plain], false)).toHaveLength(2);
  });
});

describe('filterByStock', () => {
  it('still filters by stock', () => {
    const out = { ...base, stock: 0 };
    const low = { ...base, stock: 3 };
    const inStock = { ...base, stock: 20 };
    expect(filterByStock([out, low, inStock], 'out')).toEqual([out]);
    expect(filterByStock([out, low, inStock], 'low')).toEqual([low]);
    expect(filterByStock([out, low, inStock], 'in')).toEqual([inStock]);
  });
});
