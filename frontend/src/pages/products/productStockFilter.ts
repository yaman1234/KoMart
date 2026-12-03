import type { Product } from '@/types';
import { hasUomConversion } from '@/utils/uomNormalize';

export type StockFilter = '' | 'in' | 'low' | 'out';

export function filterByStock(products: Product[], stockFilter: StockFilter): Product[] {
  if (!stockFilter) return products;
  return products.filter((p) => {
    if (stockFilter === 'out') return p.stock === 0;
    if (stockFilter === 'low') return p.stock > 0 && p.stock <= p.lowStockThreshold;
    if (stockFilter === 'in') return p.stock > p.lowStockThreshold;
    return true;
  });
}

/** 'piece' | 'unit' | 'both' — effective sell mode of a product. */
export type SellAsMode = 'piece' | 'unit' | 'both';

/** How the product actually sells, accounting for conversion (piece when no pack conversion). */
export function effectiveSellMode(product: { sellMode?: string | null; unitsPerBuyUom?: number | null }): SellAsMode {
  if (!hasUomConversion(product.unitsPerBuyUom)) return 'piece';
  const mode = product.sellMode ?? 'unit';
  return (mode === 'piece' || mode === 'both' ? mode : 'unit');
}

export type SellAsFilter = '' | SellAsMode;

/**
 * Filter by how the product sells at POS.
 * - 'piece'  → Piece only (includes products with no pack conversion)
 * - 'unit'   → Pack only (conversion present, sold as pack)
 * - 'both'   → Pack & piece (conversion present, sold both ways)
 */
export function filterBySellAs(products: Product[], sellAsFilter: SellAsFilter): Product[] {
  if (!sellAsFilter) return products;
  return products.filter((p) => effectiveSellMode(p) === sellAsFilter);
}

/** Filter to products that use a pack↔piece conversion (unitsPerBuyUom > 1). */
export function filterByConversion(products: Product[], conversionOnly: boolean): Product[] {
  if (!conversionOnly) return products;
  return products.filter((p) => hasUomConversion(p.unitsPerBuyUom));
}
