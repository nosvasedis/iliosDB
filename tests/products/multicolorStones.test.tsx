// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SmartVariantBuilder from '../../components/variants/SmartVariantBuilder';
import {
  buildMulticolorLabel, getRecipeStoneProfile, retargetMulticolorDescription, settledMulticolorKind, stoneCodeNeedsSetting,
} from '../../features/products/multicolorStones';
import { getStoneGroupId } from '../../features/products/stoneGroups';
import { getStoneCatalogForGender } from '../../features/products/variantSmartAdd';
import { buildSearchableProducts, getAvailableRegistryStones } from '../../features/products/productRegistryViewModels';
import { getDefaultLabelStone } from '../../features/printing/labelText';
import { finishesForPlating, resolveMasterPlating } from '../../features/products/newProductHelpers';
import { getVariantComponents } from '../../utils/pricingEngine';
import { Gender, MaterialType, PlatingType, ProductionType, type Product, type RecipeItem } from '../../types';

const materials: Record<string, { type: MaterialType; name: string }> = {
  doublet: { type: MaterialType.Stone, name: '8x10 οβάλ Γυναικεία' },
  zircon: { type: MaterialType.Stone, name: '4,00mm ζιργκόν γυναικεία' },
  men: { type: MaterialType.Stone, name: '12x14 Οβάλ πέτρα αντρική' },
};
const find = (id: string) => materials[id];
const recipe = (...ids: string[]): RecipeItem[] => ids.map((id) => ({ type: 'raw', id, quantity: 1 }));
const profile = (...ids: string[]) => getRecipeStoneProfile(recipe(...ids), find);
const codes = (gender: Gender) => getStoneCatalogForGender(gender).map((stone) => stone.code);

afterEach(cleanup);

describe('stones per gender', () => {
  it('never mixes the two green agates', () => {
    expect(codes(Gender.Women)).toContain('PAX');
    expect(codes(Gender.Women)).not.toContain('AX');
    expect(codes(Gender.Men)).toContain('AX');
    expect(codes(Gender.Men)).not.toContain('PAX');
    expect(codes(Gender.Unisex)).toContain('AX');
    expect(codes(Gender.Unisex)).not.toContain('PAX');
  });

  it('offers no stone twice under the same name to anyone', () => {
    for (const gender of [Gender.Women, Gender.Men, Gender.Unisex]) {
      const names = getStoneCatalogForGender(gender).map((stone) => stone.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });
});

describe('multicolour stones', () => {
  it('reads from the materials whether they are Διπλέτες or Ζιργκόν, and for whom', () => {
    expect(settledMulticolorKind(profile('doublet'))).toBe('doublet');
    expect(settledMulticolorKind(profile('zircon'))).toBe('zircon');
    expect(settledMulticolorKind(profile('doublet', 'zircon'))).toBeNull();
    expect(settledMulticolorKind(profile())).toBeNull();
    expect(profile('doublet', 'zircon').audience).toBe(Gender.Women);
    expect(profile('men').audience).toBe(Gender.Men);
    expect(profile('men', 'doublet').audience).toBeNull();
  });

  it('sends only zircon to the setter', () => {
    expect(stoneCodeNeedsSetting('MUL', recipe('doublet'), find)).toBe(false);
    expect(stoneCodeNeedsSetting('MUL', recipe('zircon'), find)).toBe(true);
    expect(stoneCodeNeedsSetting('MUL', [], find)).toBe(true);
    expect(stoneCodeNeedsSetting('KO', recipe('doublet'), find)).toBe(true);
    expect(stoneCodeNeedsSetting('CO', recipe('zircon'), find)).toBe(false);
  });

  it('names the variant from its description, and stays neutral when that does not tell', () => {
    const name = (description?: string) => getVariantComponents('XMUL', Gender.Women, description).stone.name;
    expect(name('Επίχρυσο - Πολύχρωμες Διπλέτες (Κόπερ, Λάπις)')).toBe('Πολύχρωμες Διπλέτες');
    expect(name('Επίχρυσο - Πολύχρωμα Ζιργκόν')).toBe('Πολύχρωμα Ζιργκόν');
    expect(name('Επίχρυσο - Πολύχρωμο')).toBe('Πολύχρωμες Πέτρες');
    expect(name()).toBe('Πολύχρωμες Πέτρες');
  });

  it('writes what it is made of, and corrects only automatic wording when the materials change', () => {
    expect(buildMulticolorLabel('zircon', ['Κόκκινα Ζιργκόν', 'Μωβ Ζιργκόν'])).toBe('Πολύχρωμα Ζιργκόν (Κόκκινα, Μωβ)');
    expect(retargetMulticolorDescription('Επίχρυσο - Πολύχρωμα Ζιργκόν (Κόκκινα, Μωβ)', 'doublet')).toBe('Επίχρυσο - Πολύχρωμες Διπλέτες');
    expect(retargetMulticolorDescription('Επίχρυσο - Πολύχρωμες Διπλέτες (Λάπις)', 'doublet')).toBe('Επίχρυσο - Πολύχρωμες Διπλέτες (Λάπις)');
    expect(retargetMulticolorDescription('Το δικό μου κείμενο', 'doublet')).toBe('Το δικό μου κείμενο');
  });

  it('gives each kind its own registry filter and keeps labels short', () => {
    const product = (sku: string, description: string): Product => ({
      sku, prefix: 'ST', category: 'Σταυρός', gender: Gender.Women, image_url: null, weight_g: 1,
      plating_type: PlatingType.None, production_type: ProductionType.InHouse, active_price: 0, draft_price: 0,
      selling_price: 0, stock_qty: 0, sample_qty: 0, is_component: false, recipe: [],
      variants: [{ suffix: 'XMUL', description, stock_qty: 0 }], labor: {} as Product['labor'],
    });
    const doublets = product('ST001', 'Επίχρυσο - Πολύχρωμες Διπλέτες (Κόπερ, Λάπις)');
    const zircons = product('ST002', 'Επίχρυσο - Πολύχρωμα Ζιργκόν');
    expect(getAvailableRegistryStones(buildSearchableProducts([doublets, zircons], new Set()), 'All')).toEqual([
      { id: 'MUL:zircon', name: 'Πολύχρωμα Ζιργκόν', count: 1 },
      { id: 'MUL:doublet', name: 'Πολύχρωμες Διπλέτες', count: 1 },
    ]);
    expect(getDefaultLabelStone(doublets, doublets.variants![0])).toBe('Πολύχρωμες Διπλέτες');
  });
});

describe('stone groups', () => {
  it('keeps «+» stones apart from multicolour and from their basic stone', () => {
    expect(getStoneGroupId({ code: 'COMG', name: 'Κόπερ + Μαργαριτάρι' })).toBe('extra');
    expect(getStoneGroupId({ code: 'CO', name: 'Κόπερ' })).toBe('copper');
    expect(getStoneGroupId({ code: 'MUL', name: 'Πολύχρωμα Ζιργκόν' })).toBe('multicolor');
    expect(getStoneGroupId({ code: 'KO', name: 'Κόκκινα Ζιργκόν' })).toBe('zircon');
  });
});

describe('master plating', () => {
  it('saves a real plating value, never the finish letter', () => {
    expect(resolveMasterPlating(['X', 'P'], PlatingType.None)).toBe(PlatingType.GoldPlated);
    expect(resolveMasterPlating(['D'], PlatingType.None)).toBe(PlatingType.TwoTone);
    expect(resolveMasterPlating([], PlatingType.Platinum)).toBe(PlatingType.Platinum);
    expect(finishesForPlating(PlatingType.GoldPlated)).toEqual(['X']);
  });
  it('stays unplated while a plain variant is offered', () => {
    expect(resolveMasterPlating(['X', ''], PlatingType.None)).toBe(PlatingType.None);
    expect(resolveMasterPlating(['X'], PlatingType.None, [{ suffix: 'CO' }], Gender.Women)).toBe(PlatingType.None);
  });
});

describe('variant builder', () => {
  const mount = (props: Partial<React.ComponentProps<typeof SmartVariantBuilder>> = {}) => {
    const onCreate = vi.fn(() => 1);
    const all = {
      masterSku: 'ST900', gender: Gender.Women, initialFinishes: ['X'], onCreate, onManualAdd: vi.fn(() => true),
      plan: (finishes: string[], stones: string[]) => stones.flatMap((stoneCode) => finishes.map((finishCode) => ({ suffix: finishCode + stoneCode, finishCode, stoneCode, status: 'new' as const }))),
      ...props,
    };
    const view = render(<SmartVariantBuilder {...all} />);
    return { onCreate, rerender: (next: typeof props) => view.rerender(<SmartVariantBuilder {...all} {...next} />) };
  };
  const stone = (name: string) => screen.queryByRole('button', { name: `Πέτρα ${name}` });
  const create = () => fireEvent.click(screen.getByRole('button', { name: /^Δημιουργία/ }));

  it('offers the one multicolour that suits the materials, and records the stones in it', () => {
    const { onCreate } = mount({ recipeStones: profile('doublet') });
    expect(stone('Πολύχρωμα Ζιργκόν')).toBeNull();
    expect(stone('Κόκκινα Ζιργκόν')).toBeNull();
    fireEvent.click(stone('Πολύχρωμες Διπλέτες')!);
    const mix = within(screen.getByText('Ποιες διπλέτες έχει;').parentElement!);
    fireEvent.click(mix.getByRole('button', { name: 'Κόπερ' }));
    fireEvent.click(mix.getByRole('button', { name: 'Λάπις' }));
    create();
    expect(onCreate).toHaveBeenCalledWith(['X'], ['MUL'], 'Πολύχρωμες Διπλέτες (Κόπερ, Λάπις)');
  });

  it('offers both when the materials do not tell, but only one at a time', () => {
    const { onCreate } = mount();
    fireEvent.click(stone('Πολύχρωμες Διπλέτες')!);
    fireEvent.click(stone('Πολύχρωμα Ζιργκόν')!);
    expect(stone('Πολύχρωμες Διπλέτες')!.getAttribute('aria-pressed')).toBe('false');
    create();
    expect(onCreate).toHaveBeenCalledWith(['X'], ['MUL'], 'Πολύχρωμα Ζιργκόν');
  });

  it('drops a stone of the other gender when the gender changes', () => {
    const { rerender, onCreate } = mount({ gender: Gender.Unisex });
    fireEvent.click(stone('Πράσινος Αχάτης')!);
    fireEvent.click(stone('Λάπις')!);
    rerender({ gender: Gender.Women });
    create();
    expect(onCreate).toHaveBeenCalledWith(['X'], ['LA'], undefined);
  });

  it('points out materials made for the other gender', () => {
    const onGenderChange = vi.fn();
    mount({ gender: Gender.Unisex, recipeStones: profile('zircon'), onGenderChange });
    fireEvent.click(screen.getByRole('button', { name: 'Κάντε το γυναικείο' }));
    expect(onGenderChange).toHaveBeenCalledWith(Gender.Women);
  });
});
