import React, {useEffect, useMemo, useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {
  AlertTriangle,
  BookOpen,
  Boxes,
  Building2,
  History,
  Minus,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {liveApi} from '@/src/features/operations/services/live-api';
import type {
  BaseUnit,
  Ingredient,
  MovementType,
  Outlet,
  RecipeComponent,
  StaffUser,
} from '@/src/features/operations/types/operations.types';
import {formatTimeIST} from '@/src/utils/format';

interface InventoryScreenProps {
  outletId: string;
  outletName: string;
  outlets?: Outlet[];
  onSelectOutlet?: (outletId: string) => void;
  currentUser: StaffUser;
  revision: number;
  onMutated: () => void;
  onNotify: (toast: {
    title: string;
    description?: string;
    tone: 'success' | 'info' | 'warning' | 'error';
  }) => void;
}

type InventoryTab = 'stock' | 'recipes' | 'ledger';

const MOVEMENT_LABELS: Record<MovementType, {label: string; toneClass: string}> = {
  OPENING: {label: 'Opening', toneClass: 'bg-[#F5F6F8] text-[#202124] border-[#E5E7EB]'},
  ADDITION: {label: 'Restock', toneClass: 'bg-[#F4FBF7] text-[#1E8E5A] border-[#B7E4CC]'},
  MANUAL_ADJUSTMENT: {label: 'Adjustment', toneClass: 'bg-[#FFF9ED] text-[#B96C08] border-[#F6D79A]'},
  KOT_CONSUMPTION: {label: 'KOT Used', toneClass: 'bg-[#FFF4F0] text-[#E85D35] border-[#F5C3B3]'},
  CANCEL_REVERSAL: {label: 'Reversal', toneClass: 'bg-[#F4FBF7] text-[#1E8E5A] border-[#B7E4CC]'},
};

export const InventoryScreen: React.FC<InventoryScreenProps> = ({
  outletId,
  outlets = [],
  onSelectOutlet,
  onMutated,
  onNotify,
}) => {
  const effectiveOutlets = useMemo<Outlet[]>(() => outlets, [outlets]);

  // 'ALL' shows every restaurant's stock separately side-by-side; or select a single restaurant
  const [viewScope, setViewScope] = useState<'ALL' | string>('ALL');
  const [activeTab, setActiveTab] = useState<InventoryTab>('stock');
  const [search, setSearch] = useState('');
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  // Stock restock / manual adjustment modal state
  const [adjustTarget, setAdjustTarget] = useState<Ingredient | null>(null);
  const [adjustMode, setAdjustMode] = useState<'ADDITION' | 'MANUAL_ADJUSTMENT'>('ADDITION');
  const [adjustTargetOutlet, setAdjustTargetOutlet] = useState<'ALL' | string>('ALL');
  const [adjustDirection, setAdjustDirection] = useState<'in' | 'out'>('in');
  const [adjustQty, setAdjustQty] = useState('500');
  const [adjustReason, setAdjustReason] = useState('');

  // Add ingredient modal state
  const [isAddIngredientOpen, setIsAddIngredientOpen] = useState(false);
  const [newIngName, setNewIngName] = useState('');
  const [newIngUnit, setNewIngUnit] = useState<BaseUnit>('g');
  const [newIngThreshold, setNewIngThreshold] = useState('300');
  const [newIngOpeningScope, setNewIngOpeningScope] = useState<'ALL' | string>('ALL');
  const [newIngOpening, setNewIngOpening] = useState('1000');

  // Inline threshold edit state (All Outlets or specific outlet)
  const [editingThresholdId, setEditingThresholdId] = useState<string | null>(null);
  const [thresholdScope, setThresholdScope] = useState<'ALL' | string>('ALL');
  const [thresholdDraft, setThresholdDraft] = useState('');

  // Recipe editor state
  const [selectedDishId, setSelectedDishId] = useState<string>('');
  const [recipeDraft, setRecipeDraft] = useState<RecipeComponent[]>([]);
  const [recipeDirty, setRecipeDirty] = useState(false);
  const [newIngId, setNewIngId] = useState<string>('');
  const [newIngQty, setNewIngQty] = useState<string>('50');
  const [recipeSearch, setRecipeSearch] = useState('');

  // Ledger filter state
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<'ALL' | MovementType>('ALL');
  const [ledgerSearch, setLedgerSearch] = useState('');

  const ingredientsQuery = useQuery({
    queryKey: ['inventory-ingredients'],
    queryFn: () => liveApi.listIngredients(),
    staleTime: 15_000,
  });

  const menuItemsQuery = useQuery({
    queryKey: ['menu-items-brand'],
    queryFn: () => liveApi.listBrandMenuItems(true),
    staleTime: 30_000,
  });

  const recipesQuery = useQuery({
    queryKey: ['inventory-recipes'],
    queryFn: () => liveApi.listAllRecipes(),
    staleTime: 30_000,
  });

  const ledgerQuery = useQuery({
    queryKey: ['inventory-ledger', viewScope, effectiveOutlets.map((o) => o.id).join(',')],
    queryFn: async () => {
      const targetIds =
        viewScope === 'ALL'
          ? effectiveOutlets.map((o) => o.id)
          : [viewScope].filter(Boolean);
      const lists = await Promise.all(targetIds.map((id) => liveApi.listInventoryLedger(id)));
      return lists
        .flat()
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    },
    enabled: effectiveOutlets.length > 0,
    staleTime: 10_000,
  });

  const displayedOutlets = useMemo(() => {
    if (viewScope === 'ALL') return effectiveOutlets;
    const found = effectiveOutlets.find((o) => o.id === viewScope);
    return found ? [found] : effectiveOutlets;
  }, [effectiveOutlets, viewScope]);

  const ingredients = useMemo(() => ingredientsQuery.data ?? [], [ingredientsQuery.data]);
  const menuItems = useMemo(() => menuItemsQuery.data ?? [], [menuItemsQuery.data]);
  const recipesMap = useMemo(() => recipesQuery.data ?? {}, [recipesQuery.data]);

  // Select first dish cleanly when menu items load
  useEffect(() => {
    if (menuItems.length > 0 && !menuItems.some((m) => m.id === selectedDishId)) {
      const firstId = menuItems[0].id;
      setSelectedDishId(firstId);
      setRecipeDraft([...(recipesMap[firstId] ?? [])]);
      setRecipeDirty(false);
    }
  }, [menuItems, selectedDishId, recipesMap]);

  // Sync draft when recipes finish loading initially
  useEffect(() => {
    if (selectedDishId && !recipeDirty && recipesMap[selectedDishId]) {
      setRecipeDraft([...(recipesMap[selectedDishId] ?? [])]);
    }
  }, [recipesMap, selectedDishId, recipeDirty]);

  const getThresholdForOutlet = (ing: Ingredient, outletId: string): number =>
    ing.outletThresholds?.[outletId] ?? ing.lowStockThreshold;

  const lowStockCount = useMemo(() => {
    return ingredients.filter((ing) =>
      displayedOutlets.some((o) => (ing.outletBalances[o.id] ?? 0) <= getThresholdForOutlet(ing, o.id)),
    ).length;
  }, [ingredients, displayedOutlets]);

  const filteredIngredients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ingredients.filter((ing) => {
      const hasLow = displayedOutlets.some(
        (o) => (ing.outletBalances[o.id] ?? 0) <= getThresholdForOutlet(ing, o.id),
      );
      if (onlyLowStock && !hasLow) return false;
      if (q && !ing.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [ingredients, displayedOutlets, onlyLowStock, search]);

  const filteredRecipeDishes = useMemo(() => {
    const q = recipeSearch.trim().toLowerCase();
    if (!q) return menuItems;
    return menuItems.filter((dish) => dish.name.toLowerCase().includes(q));
  }, [menuItems, recipeSearch]);

  const selectedDish = useMemo(
    () => menuItems.find((m) => m.id === selectedDishId) ?? menuItems[0] ?? null,
    [menuItems, selectedDishId],
  );

  const outletMovements = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return (ledgerQuery.data ?? []).filter((m) => {
      if (viewScope !== 'ALL' && m.outletId !== viewScope) return false;
      if (ledgerTypeFilter !== 'ALL' && m.movementType !== ledgerTypeFilter) return false;
      if (
        q &&
        !m.ingredientName.toLowerCase().includes(q) &&
        !m.reason.toLowerCase().includes(q) &&
        !(m.referenceCode?.toLowerCase().includes(q) ?? false)
      ) {
        return false;
      }
      return true;
    });
  }, [ledgerQuery.data, viewScope, ledgerTypeFilter, ledgerSearch]);

  const getOutletName = (id: string) =>
    effectiveOutlets.find((o) => o.id === id)?.name ?? id;

  const openAdjustModal = (
    ing: Ingredient,
    mode: 'ADDITION' | 'MANUAL_ADJUSTMENT',
    presetOutlet: 'ALL' | string = viewScope,
  ) => {
    setAdjustTarget(ing);
    setAdjustMode(mode);
    setAdjustTargetOutlet(presetOutlet);
    setAdjustDirection(mode === 'ADDITION' ? 'in' : 'out');
    setAdjustQty(ing.baseUnit === 'piece' ? '10' : '500');
    setAdjustReason(mode === 'ADDITION' ? 'Vendor restock delivery' : '');
  };

  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const numericQty = Number(adjustQty);
    if (!Number.isFinite(numericQty) || numericQty <= 0) {
      onNotify({
        title: 'Invalid quantity',
        description: 'Enter a positive numeric quantity.',
        tone: 'error',
      });
      return;
    }

    const signedDelta =
      adjustMode === 'ADDITION'
        ? numericQty
        : adjustDirection === 'in'
          ? numericQty
          : -numericQty;

    const targetOutlets =
      adjustTargetOutlet === 'ALL'
        ? effectiveOutlets
        : effectiveOutlets.filter((o) => o.id === adjustTargetOutlet);

    if (targetOutlets.length === 0) return;

    try {
      for (const target of targetOutlets) {
        await liveApi.adjustStock({
          outletId: target.id,
          ingredientId: adjustTarget.id,
          quantityDelta: signedDelta,
          movementType: adjustMode,
          reason: adjustReason || (adjustMode === 'ADDITION' ? 'Vendor restock delivery' : 'Manual adjustment'),
        });
      }
      await Promise.all([ingredientsQuery.refetch(), ledgerQuery.refetch()]);
      onMutated();
      const targetLabel =
        adjustTargetOutlet === 'ALL'
          ? `all ${targetOutlets.length} restaurants`
          : targetOutlets[0].name;
      onNotify({
        title: `${adjustTarget.name} updated`,
        description: `${signedDelta > 0 ? '+' : ''}${signedDelta} ${adjustTarget.baseUnit} recorded for ${targetLabel}.`,
        tone: 'success',
      });
      setAdjustTarget(null);
    } catch (err) {
      onNotify({
        title: 'Stock adjustment rejected',
        description: err instanceof Error ? err.message : 'Unable to adjust stock.',
        tone: 'error',
      });
    }
  };

  const handleCreateIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    const openingQty = Math.max(0, Number(newIngOpening) || 0);
    try {
      const openingBalances =
        newIngOpeningScope === 'ALL'
          ? effectiveOutlets.map((o) => ({outletId: o.id, quantity: openingQty}))
          : [{outletId: newIngOpeningScope || outletId, quantity: openingQty}];

      const created = await liveApi.createIngredient({
        name: newIngName,
        baseUnit: newIngUnit,
        lowStockThreshold: Number(newIngThreshold) || 100,
        openingBalances,
      });

      await Promise.all([ingredientsQuery.refetch(), ledgerQuery.refetch()]);
      setIsAddIngredientOpen(false);
      setNewIngName('');
      setNewIngThreshold('300');
      setNewIngOpening('1000');
      onMutated();
      onNotify({
        title: `${created.name} added`,
        description:
          newIngOpeningScope === 'ALL'
            ? `Opening balance (${openingQty} ${created.baseUnit}) added to all restaurants.`
            : `Opening balance recorded for ${getOutletName(newIngOpeningScope || outletId)}.`,
        tone: 'success',
      });
    } catch (err) {
      onNotify({
        title: 'Could not add ingredient',
        description: err instanceof Error ? err.message : 'Check ingredient details.',
        tone: 'error',
      });
    }
  };

  const handleSaveThreshold = async (ingredientId: string) => {
    const num = Number(thresholdDraft);
    if (!Number.isFinite(num) || num < 0) return;
    try {
      const targetOutletId = thresholdScope === 'ALL' ? undefined : thresholdScope;
      const updated = await liveApi.updateIngredient(ingredientId, {
        lowStockThreshold: num,
        outletId: targetOutletId,
      });
      setEditingThresholdId(null);
      await ingredientsQuery.refetch();
      onMutated();
      const scopeName = targetOutletId
        ? effectiveOutlets.find((o) => o.id === targetOutletId)?.name ?? 'Selected outlet'
        : 'All Outlets';
      onNotify({
        title: `${updated.name} threshold updated`,
        description: `Low-stock alert set to ${num} ${updated.baseUnit} (${scopeName}).`,
        tone: 'info',
      });
    } catch (err) {
      onNotify({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Invalid threshold.',
        tone: 'error',
      });
    }
  };

  const handleSelectDishForRecipe = (dishId: string) => {
    setSelectedDishId(dishId);
    setRecipeDraft([...(recipesMap[dishId] ?? [])]);
    setRecipeDirty(false);
    setNewIngId('');
  };

  const handleUpdateRecipeQty = (ingredientId: string, nextQty: number) => {
    setRecipeDraft((prev) =>
      prev.map((c) =>
        c.ingredientId === ingredientId ? {...c, quantityPerUnit: Math.max(0, nextQty)} : c,
      ),
    );
    setRecipeDirty(true);
  };

  const handleRemoveRecipeComponent = (ingredientId: string) => {
    setRecipeDraft((prev) => prev.filter((c) => c.ingredientId !== ingredientId));
    setRecipeDirty(true);
  };

  const handleAddRecipeComponent = () => {
    const qty = Number(newIngQty);
    if (!newIngId || !Number.isFinite(qty) || qty <= 0) return;
    setRecipeDraft((prev) => {
      if (prev.some((c) => c.ingredientId === newIngId)) {
        return prev.map((c) =>
          c.ingredientId === newIngId ? {...c, quantityPerUnit: c.quantityPerUnit + qty} : c,
        );
      }
      return [...prev, {ingredientId: newIngId, quantityPerUnit: qty}];
    });
    setNewIngId('');
    setNewIngQty('50');
    setRecipeDirty(true);
  };

  const handleSaveRecipe = async () => {
    if (!selectedDish) return;
    try {
      await liveApi.saveItemRecipe(
        selectedDish.id,
        recipeDraft
          .filter((c) => c.quantityPerUnit > 0)
          .map((c) => ({ingredientId: c.ingredientId, quantityPerUnit: c.quantityPerUnit})),
      );
      await recipesQuery.refetch();
      setRecipeDirty(false);
      onMutated();
      onNotify({
        title: `Recipe saved for ${selectedDish.name}`,
        description: 'Updated recipe quantities will apply to new kitchen orders.',
        tone: 'success',
      });
    } catch (err) {
      onNotify({
        title: 'Failed to save recipe',
        description: err instanceof Error ? err.message : 'Could not update recipe.',
        tone: 'error',
      });
    }
  };

  const availableIngredientsForRecipe = useMemo(() => {
    const used = new Set(recipeDraft.map((r) => r.ingredientId));
    return ingredients.filter((i) => !used.has(i.id));
  }, [ingredients, recipeDraft]);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#E5E7EB] bg-white px-4 py-2 lg:px-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-[family-name:var(--font-display)] text-base font-bold leading-tight tracking-[-0.02em] text-[#202124]">
            Inventory
          </h1>

          {/* Restaurant Filter Pills */}
          {effectiveOutlets.length > 0 && (
            <div
              role="group"
              aria-label="Filter inventory by restaurant"
              className="inline-flex h-11 max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] p-1 dine-scroll"
            >
              <button
                type="button"
                onClick={() => setViewScope('ALL')}
                className={`flex h-full items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  viewScope === 'ALL'
                    ? 'bg-[#202124] text-white shadow-xs'
                    : 'text-[#737780] hover:text-[#202124]'
                }`}
              >
                <Building2 className="h-3.5 w-3.5" />
                <span>All</span>
              </button>
              {effectiveOutlets.map((o) => {
                const isSelected = viewScope === o.id;
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => {
                      setViewScope(o.id);
                      onSelectOutlet?.(o.id);
                    }}
                    className={`flex h-full items-center gap-1 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'bg-white text-[#202124] shadow-xs'
                        : 'text-[#737780] hover:text-[#202124]'
                    }`}
                  >
                    <span>{o.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Sub-Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Inventory sections"
          className="inline-flex h-11 items-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'stock'}
            onClick={() => setActiveTab('stock')}
            className={`flex h-full items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'stock'
                ? 'bg-white text-[#202124] shadow-xs'
                : 'text-[#737780] hover:text-[#202124]'
            }`}
          >
            <Boxes className="h-3.5 w-3.5" />
            <span>Stock</span>
            <span className="font-mono text-[11px] text-[#737780] tabular-nums">
              ({ingredients.length})
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'recipes'}
            onClick={() => setActiveTab('recipes')}
            className={`flex h-full items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'recipes'
                ? 'bg-white text-[#202124] shadow-xs'
                : 'text-[#737780] hover:text-[#202124]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Recipes</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ledger'}
            onClick={() => setActiveTab('ledger')}
            className={`flex h-full items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'ledger'
                ? 'bg-white text-[#202124] shadow-xs'
                : 'text-[#737780] hover:text-[#202124]'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>History</span>
            <span className="font-mono text-[11px] text-[#737780] tabular-nums">
              ({outletMovements.length})
            </span>
          </button>
        </div>
      </div>

      {/* TAB 1: OUTLET STOCK (SEPARATE PER RESTAURANT) */}
      {activeTab === 'stock' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#E5E7EB] bg-[#F5F6F8] px-4 py-2 lg:px-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-56 sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA0A6]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search ingredients..."
                  className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-white pl-9 pr-3 text-xs text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => setOnlyLowStock((prev) => !prev)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                  onlyLowStock
                    ? 'border-[#F6D79A] bg-[#FFF9ED] text-[#B96C08]'
                    : 'border-[#E5E7EB] bg-white text-[#202124] hover:bg-[#ECEEF2]'
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5 text-[#C97A10]" />
                <span>Low Stock Only</span>
                <span className="font-mono text-[11px] tabular-nums">({lowStockCount})</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setNewIngOpeningScope(viewScope);
                  setIsAddIngredientOpen(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#E85D35] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#D44E28] whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Ingredient
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 lg:px-5 dine-scroll">
            <div className="overflow-x-auto rounded-xl border border-[#E5E7EB] bg-white">
              <table className="w-full min-w-[720px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#E5E7EB] bg-[#F5F6F8] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                    <th className="px-4 py-2.5">Ingredient</th>
                    <th className="px-3 py-2.5 text-right">Low Alert</th>
                    {displayedOutlets.map((o) => (
                      <th key={o.id} className="px-4 py-2.5 text-right text-[#202124]">
                        {o.name}
                      </th>
                    ))}
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB] text-sm">
                  {filteredIngredients.map((ing) => (
                    <tr key={ing.id} className="hover:bg-[#FAFAFB]">
                      <td className="px-4 py-2.5">
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-medium text-[#202124]">{ing.name}</span>
                          <span className="font-mono text-[11px] text-[#737780]">
                            · {ing.baseUnit}
                          </span>
                        </div>
                      </td>

                      {/* Editable Low-Stock Alert Threshold (All Outlets or Outlet-Specific) */}
                      <td className="px-3 py-2.5 text-right font-mono text-xs text-[#737780] tabular-nums">
                        {editingThresholdId === ing.id ? (
                          <div className="inline-flex flex-col items-end gap-1">
                            <div className="inline-flex items-center justify-end gap-1">
                              <select
                                aria-label={`Threshold scope for ${ing.name}`}
                                value={thresholdScope}
                                onChange={(e) => {
                                  const nextScope = e.target.value;
                                  setThresholdScope(nextScope);
                                  setThresholdDraft(
                                    String(
                                      nextScope === 'ALL'
                                        ? ing.lowStockThreshold
                                        : getThresholdForOutlet(ing, nextScope),
                                    ),
                                  );
                                }}
                                className="h-7 max-w-[130px] rounded border border-[#D1D5DB] bg-white px-1.5 font-sans text-[11px] font-medium text-[#202124] focus:border-[#E85D35] focus:outline-none"
                              >
                                <option value="ALL">All Outlets</option>
                                {effectiveOutlets.map((o) => (
                                  <option key={o.id} value={o.id}>
                                    {o.name}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={thresholdDraft}
                                onChange={(e) => setThresholdDraft(e.target.value)}
                                className="h-7 w-20 rounded border border-[#E85D35] bg-white px-1.5 text-right font-mono text-xs text-[#202124] focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveThreshold(ing.id)}
                                className="h-7 rounded bg-[#202124] px-2 font-sans text-[11px] font-semibold text-white"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingThresholdId(null)}
                                className="h-7 rounded border border-[#E5E7EB] px-1.5 text-[11px] text-[#737780]"
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              const defaultScope = viewScope === 'ALL' ? 'ALL' : viewScope;
                              setEditingThresholdId(ing.id);
                              setThresholdScope(defaultScope);
                              setThresholdDraft(
                                String(
                                  defaultScope === 'ALL'
                                    ? ing.lowStockThreshold
                                    : getThresholdForOutlet(ing, defaultScope),
                                ),
                              );
                            }}
                            title="Edit low-stock alert threshold (all outlets or per outlet)"
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[#F5F6F8] hover:text-[#202124]"
                          >
                            <span>
                              {(viewScope === 'ALL'
                                ? ing.lowStockThreshold
                                : getThresholdForOutlet(ing, viewScope)
                              ).toLocaleString('en-IN')}{' '}
                              {ing.baseUnit}
                            </span>
                            <Pencil className="h-3 w-3 opacity-60" />
                          </button>
                        )}
                      </td>

                      {/* Separate Stock Column per Restaurant */}
                      {displayedOutlets.map((o) => {
                        const bal = ing.outletBalances[o.id] ?? 0;
                        const outletThreshold = getThresholdForOutlet(ing, o.id);
                        const isOverridden = outletThreshold !== ing.lowStockThreshold;
                        const isZero = bal <= 0;
                        const isLow = bal <= outletThreshold;
                        return (
                          <td key={o.id} className="px-4 py-2.5 text-right">
                            <div className="font-mono text-sm font-semibold text-[#202124] tabular-nums whitespace-nowrap">
                              {bal.toLocaleString('en-IN')} {ing.baseUnit}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingThresholdId(ing.id);
                                  setThresholdScope(o.id);
                                  setThresholdDraft(String(outletThreshold));
                                }}
                                title={`Edit alert threshold for ${o.name}`}
                                className={`rounded px-1 py-0.5 font-mono text-[10px] transition-colors hover:bg-[#ECEEF2] ${
                                  isOverridden
                                    ? 'bg-[#EFF6FF] font-semibold text-[#1D4ED8]'
                                    : 'text-[#737780]'
                                }`}
                              >
                                Min {outletThreshold.toLocaleString('en-IN')} {ing.baseUnit}
                              </button>
                              {isZero ? (
                                <span className="inline-flex rounded border border-[#F5C3B3] bg-[#FFF4F0] px-1.5 py-0.5 text-[10px] font-semibold text-[#E85D35]">
                                  Out of Stock
                                </span>
                              ) : isLow ? (
                                <span className="inline-flex rounded border border-[#F6D79A] bg-[#FFF9ED] px-1.5 py-0.5 text-[10px] font-semibold text-[#B96C08]">
                                  Low Stock
                                </span>
                              ) : (
                                <span className="inline-flex rounded border border-[#B7E4CC] bg-[#F4FBF7] px-1.5 py-0.5 text-[10px] font-semibold text-[#1E8E5A]">
                                  Healthy
                                </span>
                              )}
                            </div>
                          </td>
                        );
                      })}

                      {/* Row Actions: Restock (All or Single) + Adjust */}
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openAdjustModal(ing, 'ADDITION', viewScope)}
                            className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#B7E4CC] bg-[#F4FBF7] px-3 text-xs font-semibold text-[#1E8E5A] transition-colors hover:bg-[#E6F7EE] whitespace-nowrap"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Restock
                          </button>
                          <button
                            type="button"
                            onClick={() => openAdjustModal(ing, 'MANUAL_ADJUSTMENT', viewScope)}
                            className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#202124] transition-colors hover:bg-[#F5F6F8] whitespace-nowrap"
                          >
                            Adjust
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DISH RECIPES */}
      {activeTab === 'recipes' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
          {/* Dish Selector */}
          <div className="flex max-h-[200px] w-full shrink-0 flex-col border-b border-[#E5E7EB] bg-[#F5F6F8] md:max-h-none md:w-[252px] md:border-b-0 md:border-r lg:w-[272px]">
            <div className="border-b border-[#E5E7EB] p-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9AA0A6]" />
                <input
                  type="text"
                  value={recipeSearch}
                  onChange={(e) => setRecipeSearch(e.target.value)}
                  placeholder={`Search ${menuItems.length} dishes...`}
                  className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-white pl-8 pr-2.5 text-xs text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none"
                />
              </div>
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-2 gap-1.5 overflow-y-auto p-2 dine-scroll md:grid-cols-1 md:gap-1">
              {filteredRecipeDishes.map((dish) => {
                const count = (recipesMap[dish.id] ?? []).length;
                const isSelected = selectedDish?.id === dish.id;
                return (
                  <button
                    key={dish.id}
                    type="button"
                    onClick={() => handleSelectDishForRecipe(dish.id)}
                    className={`flex min-h-[48px] w-full items-center justify-between rounded-lg px-3 py-2 text-left transition-all active:scale-[0.98] ${
                      isSelected
                        ? 'border border-[#F5C3B3] bg-[#FFF4F0] text-[#202124]'
                        : 'border border-transparent bg-white text-[#202124] hover:border-[#E5E7EB]'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="truncate text-xs font-semibold">{dish.name}</div>
                      <div className="mt-0.5 text-[11px] text-[#737780]">
                        {count} {count === 1 ? 'item' : 'items'}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        count > 0 ? 'bg-[#F4FBF7] text-[#1E8E5A]' : 'bg-[#F5F6F8] text-[#737780]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Recipe Editor */}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-white">
            {selectedDish ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] px-4 py-3.5 lg:px-6 lg:py-4">
                  <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#202124]">
                    {selectedDish.name}
                  </h2>
                  <button
                    type="button"
                    disabled={!recipeDirty}
                    onClick={handleSaveRecipe}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#D44E28] disabled:cursor-not-allowed disabled:bg-[#E5E7EB] disabled:text-[#9AA0A6]"
                  >
                    <Save className="h-4 w-4" />
                    Save Recipe
                  </button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 lg:px-6 dine-scroll">
                  {recipeDraft.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F5F6F8] p-8 text-center text-xs text-[#737780]">
                      No ingredients linked to {selectedDish.name} yet. Add ingredients below.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {recipeDraft.map((comp) => {
                        const ing = ingredients.find((i) => i.id === comp.ingredientId);
                        if (!ing) return null;
                        return (
                          <div
                            key={comp.ingredientId}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white px-4 py-3"
                          >
                            <div>
                              <div className="text-sm font-semibold text-[#202124]">{ing.name}</div>
                              <div className="mt-0.5 flex flex-wrap gap-2 font-mono text-[11px] text-[#737780]">
                                {effectiveOutlets.map((o) => (
                                  <span key={o.id}>
                                    {o.name}: {(ing.outletBalances[o.id] ?? 0).toLocaleString('en-IN')}{' '}
                                    {ing.baseUnit}
                                  </span>
                                ))}
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateRecipeQty(
                                    comp.ingredientId,
                                    Math.max(1, comp.quantityPerUnit - (ing.baseUnit === 'piece' ? 1 : 10)),
                                  )
                                }
                                className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] text-[#202124] transition-all hover:bg-[#ECEEF2] active:scale-[0.95]"
                              >
                                <Minus className="h-4 w-4" />
                              </button>
                              <div className="flex h-10 items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5">
                                <input
                                  type="number"
                                  min={1}
                                  value={comp.quantityPerUnit}
                                  onChange={(e) =>
                                    handleUpdateRecipeQty(
                                      comp.ingredientId,
                                      Math.max(0, Number(e.target.value)),
                                    )
                                  }
                                  className="w-16 text-right font-mono text-sm font-semibold text-[#202124] focus:outline-none"
                                />
                                <span className="font-mono text-xs text-[#737780]">{ing.baseUnit}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateRecipeQty(
                                    comp.ingredientId,
                                    comp.quantityPerUnit + (ing.baseUnit === 'piece' ? 1 : 10),
                                  )
                                }
                                className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] text-[#202124] transition-all hover:bg-[#ECEEF2] active:scale-[0.95]"
                              >
                                <Plus className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveRecipeComponent(comp.ingredientId)}
                                title="Remove ingredient"
                                className="ml-1 flex h-10 w-10 items-center justify-center rounded-lg text-[#737780] transition-all hover:bg-[#FFF4F0] hover:text-[#E85D35] active:scale-[0.95]"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Add Ingredient to Recipe */}
                  <div className="mt-5 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] p-4">
                    <div className="text-xs font-semibold text-[#202124]">
                      Add Ingredient to Recipe
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <select
                        value={newIngId}
                        onChange={(e) => setNewIngId(e.target.value)}
                        className="h-10 min-w-[200px] flex-1 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs text-[#202124] focus:border-[#E85D35] focus:outline-none"
                      >
                        <option value="">Choose ingredient...</option>
                        {availableIngredientsForRecipe.map((ing) => (
                          <option key={ing.id} value={ing.id}>
                            {ing.name} ({ing.baseUnit})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={1}
                        value={newIngQty}
                        onChange={(e) => setNewIngQty(e.target.value)}
                        placeholder="Qty"
                        className="h-10 w-24 rounded-lg border border-[#E5E7EB] bg-white px-3 font-mono text-xs text-[#202124] focus:border-[#E85D35] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={!newIngId}
                        onClick={handleAddRecipeComponent}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#202124] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#33353A] disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                      </button>
                    </div>
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* TAB 3: MOVEMENT HISTORY */}
      {activeTab === 'ledger' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#E5E7EB] bg-[#F5F6F8] px-4 py-2 lg:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA0A6]" />
                <input
                  type="text"
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="Search ingredient, KOT, reason..."
                  className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-white pl-9 pr-3 text-xs text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              <div className="inline-flex h-9 items-center rounded-lg border border-[#E5E7EB] bg-white p-0.5">
                {(
                  [
                    {id: 'ALL', label: 'All'},
                    {id: 'KOT_CONSUMPTION', label: 'KOT Used'},
                    {id: 'ADDITION', label: 'Restock'},
                    {id: 'MANUAL_ADJUSTMENT', label: 'Adjust'},
                    {id: 'CANCEL_REVERSAL', label: 'Reversal'},
                  ] as Array<{id: 'ALL' | MovementType; label: string}>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLedgerTypeFilter(opt.id)}
                    className={`h-full rounded-md px-2.5 text-xs font-medium transition-colors ${
                      ledgerTypeFilter === opt.id
                        ? 'bg-[#202124] text-white'
                        : 'text-[#737780] hover:text-[#202124]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 lg:px-5 dine-scroll">
            {outletMovements.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F5F6F8] p-8 text-center text-xs text-[#737780]">
                No stock history entries match this filter.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#E5E7EB] bg-white">
                <table className="w-full min-w-[720px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] bg-[#F5F6F8] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                      <th className="px-4 py-2.5">Time</th>
                      <th className="px-4 py-2.5">Restaurant</th>
                      <th className="px-4 py-2.5">Ingredient</th>
                      <th className="px-4 py-2.5">Type</th>
                      <th className="px-4 py-2.5 text-right">Change</th>
                      <th className="px-4 py-2.5 text-right">Balance</th>
                      <th className="px-4 py-2.5">Notes</th>
                      <th className="px-4 py-2.5">Updated By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB] text-xs">
                    {outletMovements.map((mov) => {
                      const meta = MOVEMENT_LABELS[mov.movementType];
                      return (
                        <tr key={mov.id} className="hover:bg-[#FAFAFB]">
                          <td className="px-4 py-2.5 font-mono text-[11px] text-[#737780] tabular-nums whitespace-nowrap">
                            {formatTimeIST(mov.createdAt)}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-[#202124] whitespace-nowrap">
                            {getOutletName(mov.outletId)}
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-[#202124]">
                            {mov.ingredientName}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold ${meta.toneClass}`}
                            >
                              {meta.label}
                            </span>
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                              mov.delta >= 0 ? 'text-[#1E8E5A]' : 'text-[#E85D35]'
                            }`}
                          >
                            {mov.delta > 0 ? '+' : ''}
                            {mov.delta} {mov.baseUnit}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-[#202124] tabular-nums whitespace-nowrap">
                            {mov.balanceAfter !== undefined
                              ? `${mov.balanceAfter} ${mov.baseUnit}`
                              : (mov.referenceCode ?? '—')}
                          </td>
                          <td className="px-4 py-2.5 text-[#737780]">
                            {mov.referenceCode && (
                              <span className="mr-1.5 font-mono font-semibold text-[#202124]">
                                {mov.referenceCode}
                              </span>
                            )}
                            {mov.reason}
                          </td>
                          <td className="px-4 py-2.5 text-[#202124] whitespace-nowrap">
                            {mov.actorName}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Stock Restock / Adjustment Modal (All Restaurants Together OR One Restaurant Only) */}
      {adjustTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmitAdjustment}
            className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#202124]">
                  {adjustMode === 'ADDITION' ? 'Restock Ingredient' : 'Manual Stock Adjustment'}
                </h2>
                <p className="mt-0.5 text-xs text-[#737780]">{adjustTarget.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8] hover:text-[#202124]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Target Restaurant Picker: Together vs Single Restaurant */}
            <div className="mt-4">
              <label className="block text-xs font-semibold text-[#202124]">
                Apply To Restaurant
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setAdjustTargetOutlet('ALL')}
                  className={`h-9 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                    adjustTargetOutlet === 'ALL'
                      ? 'border-[#202124] bg-[#202124] text-white'
                      : 'border-[#E5E7EB] bg-white text-[#202124] hover:bg-[#F5F6F8]'
                  }`}
                >
                  All Restaurants Together
                </button>
                {effectiveOutlets.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setAdjustTargetOutlet(o.id)}
                    className={`h-9 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                      adjustTargetOutlet === o.id
                        ? 'border-[#E85D35] bg-[#FFF4F0] text-[#E85D35]'
                        : 'border-[#E5E7EB] bg-white text-[#202124] hover:bg-[#F5F6F8]'
                    }`}
                  >
                    {o.name} Only
                  </button>
                ))}
              </div>

              {/* Current balance preview for chosen restaurant(s) */}
              <div className="mt-2.5 flex flex-wrap gap-2 rounded-lg border border-[#ECEEF2] bg-[#F5F6F8] px-3 py-2 text-[11px]">
                {(adjustTargetOutlet === 'ALL'
                  ? effectiveOutlets
                  : effectiveOutlets.filter((o) => o.id === adjustTargetOutlet)
                ).map((o) => (
                  <span key={o.id} className="text-[#737780]">
                    {o.name}:{' '}
                    <strong className="font-mono text-[#202124] tabular-nums">
                      {(adjustTarget.outletBalances[o.id] ?? 0).toLocaleString('en-IN')}{' '}
                      {adjustTarget.baseUnit}
                    </strong>
                  </span>
                ))}
              </div>
            </div>

            {adjustMode === 'MANUAL_ADJUSTMENT' && (
              <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-lg bg-[#F5F6F8] p-1">
                <button
                  type="button"
                  onClick={() => setAdjustDirection('out')}
                  className={`h-9 rounded-md text-xs font-semibold transition-colors ${
                    adjustDirection === 'out'
                      ? 'bg-white text-[#E85D35] shadow-xs'
                      : 'text-[#737780] hover:text-[#202124]'
                  }`}
                >
                  Deduct (Spoilage / Audit)
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustDirection('in')}
                  className={`h-9 rounded-md text-xs font-semibold transition-colors ${
                    adjustDirection === 'in'
                      ? 'bg-white text-[#1E8E5A] shadow-xs'
                      : 'text-[#737780] hover:text-[#202124]'
                  }`}
                >
                  Add (Count Correction)
                </button>
              </div>
            )}

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#202124]">
                  Quantity per Selected Restaurant ({adjustTarget.baseUnit})
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] px-3 font-mono text-sm text-[#202124] focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202124]">
                  Reason <span className="text-[#E85D35]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="e.g., Evening vendor delivery or spoilage count"
                  className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] px-3 text-xs text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="h-10 rounded-lg border border-[#E5E7EB] px-4 text-xs font-medium text-[#202124] hover:bg-[#F5F6F8]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white hover:bg-[#D44E28]"
              >
                {adjustTargetOutlet === 'ALL'
                  ? 'Save for All Restaurants'
                  : `Save for ${getOutletName(adjustTargetOutlet)}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add New Ingredient Modal */}
      {isAddIngredientOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateIngredient}
            className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#202124]">
                  Add Ingredient
                </h2>
                <p className="mt-0.5 text-xs text-[#737780]">
                  Tracked separately per restaurant with independent balances.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddIngredientOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#202124]">Ingredient Name</label>
                <input
                  type="text"
                  required
                  value={newIngName}
                  onChange={(e) => setNewIngName(e.target.value)}
                  placeholder="e.g., Fresh Basil or Olives"
                  className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#202124] focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#202124]">Base Unit</label>
                  <select
                    value={newIngUnit}
                    onChange={(e) => setNewIngUnit(e.target.value as BaseUnit)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#202124] focus:border-[#E85D35] focus:outline-none"
                  >
                    <option value="g">Grams (g)</option>
                    <option value="ml">Milliliters (ml)</option>
                    <option value="piece">Pieces (piece)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#202124]">
                    Low-Stock Alert ({newIngUnit})
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={newIngThreshold}
                    onChange={(e) => setNewIngThreshold(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] px-3 font-mono text-sm text-[#202124] focus:border-[#E85D35] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#202124]">
                    Add Opening Stock To
                  </label>
                  <select
                    value={newIngOpeningScope}
                    onChange={(e) => setNewIngOpeningScope(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#202124] focus:border-[#E85D35] focus:outline-none"
                  >
                    <option value="ALL">All Restaurants</option>
                    {effectiveOutlets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name} Only
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#202124]">
                    Opening Qty ({newIngUnit})
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={newIngOpening}
                    onChange={(e) => setNewIngOpening(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] px-3 font-mono text-sm text-[#202124] focus:border-[#E85D35] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsAddIngredientOpen(false)}
                className="h-10 rounded-lg border border-[#E5E7EB] px-4 text-xs font-medium text-[#202124] hover:bg-[#F5F6F8]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white hover:bg-[#D44E28]"
              >
                Create Ingredient
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
