import React, {useEffect, useMemo, useRef, useState} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {
  AlertTriangle,
  BookOpen,
  Boxes,
  Building2,
  History,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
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
  requestedScope?: {scope: 'ALL' | string; nonce: number} | null;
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
  requestedScope,
  onSelectOutlet,
  onMutated,
  onNotify,
}) => {
  const queryClient = useQueryClient();
  const effectiveOutlets = useMemo<Outlet[]>(() => outlets, [outlets]);

  // 'ALL' shows every restaurant's stock separately side-by-side; or select a single restaurant
  const [viewScope, setViewScope] = useState<'ALL' | string>(() => requestedScope?.scope ?? 'ALL');
  const [activeTab, setActiveTab] = useState<InventoryTab>('stock');
  const [search, setSearch] = useState('');
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  const lastSyncedNonceRef = useRef<number | null>(requestedScope?.nonce ?? null);
  useEffect(() => {
    if (requestedScope && requestedScope.nonce !== lastSyncedNonceRef.current) {
      lastSyncedNonceRef.current = requestedScope.nonce;
      setViewScope(requestedScope.scope);
    }
  }, [requestedScope]);

  // Stock restock / manual adjustment modal state
  const [adjustTarget, setAdjustTarget] = useState<Ingredient | null>(null);
  const [adjustMode, setAdjustMode] = useState<'ADDITION' | 'MANUAL_ADJUSTMENT'>('ADDITION');
  const [adjustTargetOutlet, setAdjustTargetOutlet] = useState<'ALL' | string>('ALL');
  const [adjustDirection, setAdjustDirection] = useState<'in' | 'out' | 'exact'>('in');
  const [adjustQty, setAdjustQty] = useState('500');
  const [adjustReason, setAdjustReason] = useState('');
  const [isAdjustSubmitting, setIsAdjustSubmitting] = useState(false);

  // Add ingredient modal state
  const [isAddIngredientOpen, setIsAddIngredientOpen] = useState(false);
  const [newIngName, setNewIngName] = useState('');
  const [newIngUnit, setNewIngUnit] = useState<BaseUnit>('g');
  const [newIngThreshold, setNewIngThreshold] = useState('300');
  const [newIngOpeningScope, setNewIngOpeningScope] = useState<'ALL' | string>('ALL');
  const [newIngOpening, setNewIngOpening] = useState('1000');
  const [isCreatingIng, setIsCreatingIng] = useState(false);

  // Unified Per-Outlet & Global Threshold Editor Modal
  const [thresholdModalIng, setThresholdModalIng] = useState<Ingredient | null>(null);
  const [thresholdFocusOutletId, setThresholdFocusOutletId] = useState<string | null>(null);
  const [defaultThresholdDraft, setDefaultThresholdDraft] = useState('');
  const [outletThresholdDrafts, setOutletThresholdDrafts] = useState<Record<string, string>>({});
  const [applyDefaultToAll, setApplyDefaultToAll] = useState(false);
  const [isSavingThresholds, setIsSavingThresholds] = useState(false);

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
    staleTime: 10_000,
    refetchInterval: 15_000,
  });

  const menuItemsQuery = useQuery({
    queryKey: ['menu-items-brand'],
    queryFn: () => liveApi.listBrandMenuItems(true),
    staleTime: 20_000,
  });

  const recipesQuery = useQuery({
    queryKey: ['inventory-recipes'],
    queryFn: () => liveApi.listAllRecipes(),
    staleTime: 20_000,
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
    staleTime: 8_000,
    refetchInterval: 15_000,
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
    if (selectedDishId && !recipeDirty) {
      setRecipeDraft([...(recipesMap[selectedDishId] ?? [])]);
    }
  }, [recipesMap, selectedDishId, recipeDirty]);

  const getThresholdForOutlet = (ing: Ingredient, outletId: string): number =>
    ing.outletThresholds?.[outletId] ?? ing.lowStockThreshold;

  const getFreeForOutlet = (ing: Ingredient, outletId: string): number =>
    Math.max(0, Number(((ing.outletBalances[outletId] ?? 0) - (ing.outletQueued?.[outletId] ?? 0)).toFixed(3)));

  const syncCrossScreenStockQueries = () => {
    void queryClient.invalidateQueries({queryKey: ['inventory-ingredients']});
    void queryClient.invalidateQueries({queryKey: ['inventory-recipes']});
    void queryClient.invalidateQueries({queryKey: ['outlet-menu']});
    void queryClient.invalidateQueries({queryKey: ['kitchen-pantry']});
  };

  const lowStockCount = useMemo(() => {
    return ingredients.filter((ing) =>
      displayedOutlets.some((o) => getFreeForOutlet(ing, o.id) <= getThresholdForOutlet(ing, o.id)),
    ).length;
  }, [ingredients, displayedOutlets]);

  const filteredIngredients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ingredients.filter((ing) => {
      const hasLow = displayedOutlets.some(
        (o) => getFreeForOutlet(ing, o.id) <= getThresholdForOutlet(ing, o.id),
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

  const openThresholdModal = (ing: Ingredient, focusOutlet: string | null = null) => {
    setThresholdModalIng(ing);
    setThresholdFocusOutletId(focusOutlet);
    setDefaultThresholdDraft(String(ing.lowStockThreshold));
    const initialOverrides: Record<string, string> = {};
    for (const o of effectiveOutlets) {
      const overrideVal = ing.outletThresholdOverrides?.[o.id];
      initialOverrides[o.id] = overrideVal !== undefined ? String(overrideVal) : '';
    }
    setOutletThresholdDrafts(initialOverrides);
    setApplyDefaultToAll(false);
  };

  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget || isAdjustSubmitting) return;
    const numericQty = Number(adjustQty);
    if (!Number.isFinite(numericQty) || (adjustDirection === 'exact' ? numericQty < 0 : numericQty <= 0)) {
      onNotify({
        title: 'Invalid quantity',
        description:
          adjustDirection === 'exact'
            ? 'Exact stock count cannot be negative.'
            : 'Enter a positive numeric quantity.',
        tone: 'error',
      });
      return;
    }

    const targetOutlets =
      adjustTargetOutlet === 'ALL'
        ? effectiveOutlets
        : effectiveOutlets.filter((o) => o.id === adjustTargetOutlet);

    if (targetOutlets.length === 0) return;

    setIsAdjustSubmitting(true);
    let appliedCount = 0;
    let lastDelta = 0;
    try {
      for (const target of targetOutlets) {
        const currentBal = adjustTarget.outletBalances[target.id] ?? 0;
        const deltaForOutlet =
          adjustMode === 'ADDITION'
            ? numericQty
            : adjustDirection === 'exact'
              ? Number((numericQty - currentBal).toFixed(3))
              : adjustDirection === 'in'
                ? numericQty
                : -numericQty;

        if (deltaForOutlet === 0) continue;
        lastDelta = deltaForOutlet;

        await liveApi.adjustStock({
          outletId: target.id,
          ingredientId: adjustTarget.id,
          quantityDelta: deltaForOutlet,
          movementType: adjustMode,
          reason:
            adjustReason.trim() ||
            (adjustMode === 'ADDITION'
              ? 'Vendor restock delivery'
              : adjustDirection === 'exact'
                ? 'Physical stock audit recount'
                : 'Manual adjustment'),
        });
        appliedCount++;
      }
      await Promise.all([ingredientsQuery.refetch(), ledgerQuery.refetch()]);
      syncCrossScreenStockQueries();
      onMutated();
      const targetLabel =
        adjustTargetOutlet === 'ALL'
          ? `all ${targetOutlets.length} restaurants`
          : targetOutlets[0].name;
      onNotify({
        title: appliedCount === 0 ? 'No stock change needed' : `${adjustTarget.name} updated`,
        description:
          appliedCount === 0
            ? `Balance already matches ${numericQty} ${adjustTarget.baseUnit}.`
            : adjustDirection === 'exact'
              ? `Balance set to ${numericQty} ${adjustTarget.baseUnit} for ${targetLabel}.`
              : `${lastDelta > 0 ? '+' : ''}${lastDelta} ${adjustTarget.baseUnit} recorded for ${targetLabel}.`,
        tone: appliedCount === 0 ? 'info' : 'success',
      });
      setAdjustTarget(null);
    } catch (err) {
      if (appliedCount > 0) {
        await Promise.all([ingredientsQuery.refetch(), ledgerQuery.refetch()]);
        onMutated();
      }
      onNotify({
        title: 'Stock adjustment rejected',
        description: err instanceof Error ? err.message : 'Unable to adjust stock.',
        tone: 'error',
      });
    } finally {
      setIsAdjustSubmitting(false);
    }
  };

  const handleCreateIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreatingIng) return;
    const openingQty = Math.max(0, Number(newIngOpening) || 0);
    const thresholdVal = Math.max(0, Number(newIngThreshold) || 100);
    setIsCreatingIng(true);
    try {
      const openingBalances =
        newIngOpeningScope === 'ALL'
          ? effectiveOutlets.map((o) => ({outletId: o.id, quantity: openingQty}))
          : [{outletId: newIngOpeningScope || outletId, quantity: openingQty}];

      const created = await liveApi.createIngredient({
        name: newIngName,
        baseUnit: newIngUnit,
        lowStockThreshold: thresholdVal,
        openingBalances,
      });

      await Promise.all([ingredientsQuery.refetch(), ledgerQuery.refetch()]);
      syncCrossScreenStockQueries();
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
    } finally {
      setIsCreatingIng(false);
    }
  };

  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!thresholdModalIng || isSavingThresholds) return;
    const parsedDefault = Number(defaultThresholdDraft);
    if (!Number.isFinite(parsedDefault) || parsedDefault < 0 || defaultThresholdDraft.trim() === '') {
      onNotify({
        title: 'Invalid default threshold',
        description: 'Enter a valid number (0 or higher) for All Outlets default.',
        tone: 'error',
      });
      return;
    }

    const outletOverridesPayload: Array<{outletId: string; lowStockThreshold: number | null}> = [];
    if (!applyDefaultToAll) {
      for (const o of effectiveOutlets) {
        const raw = (outletThresholdDrafts[o.id] ?? '').trim();
        if (raw === '') {
          outletOverridesPayload.push({outletId: o.id, lowStockThreshold: null});
        } else {
          const val = Number(raw);
          if (!Number.isFinite(val) || val < 0) {
            onNotify({
              title: `Invalid threshold for ${o.name}`,
              description: 'Leave blank to use default, or enter 0 or higher.',
              tone: 'error',
            });
            return;
          }
          outletOverridesPayload.push({outletId: o.id, lowStockThreshold: val});
        }
      }
    }

    setIsSavingThresholds(true);
    try {
      const updated = await liveApi.updateIngredient(thresholdModalIng.id, {
        lowStockThreshold: parsedDefault,
        preserveOutletOverrides: !applyDefaultToAll,
        ...(applyDefaultToAll ? {} : {outletThresholds: outletOverridesPayload}),
      });
      setThresholdModalIng(null);
      await ingredientsQuery.refetch();
      syncCrossScreenStockQueries();
      onMutated();
      const customCount = Object.keys(updated.outletThresholdOverrides ?? {}).length;
      onNotify({
        title: `${updated.name} alert thresholds saved`,
        description: applyDefaultToAll
          ? `Applied ${parsedDefault} ${updated.baseUnit} uniformly across all outlets.`
          : `Default ${parsedDefault} ${updated.baseUnit}${customCount > 0 ? ` · ${customCount} outlet override(s) active` : ''}.`,
        tone: 'success',
      });
    } catch (err) {
      onNotify({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to save thresholds.',
        tone: 'error',
      });
    } finally {
      setIsSavingThresholds(false);
    }
  };

  const handleSelectDishForRecipe = (dishId: string) => {
    if (recipeDirty && dishId !== selectedDish?.id) {
      const discard = window.confirm('You have unsaved recipe changes for the current dish. Discard them?');
      if (!discard) return;
    }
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
      syncCrossScreenStockQueries();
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

                      {/* Low-Stock Alert Threshold (Global + Per-Outlet Modal Trigger) */}
                      <td className="px-3 py-2.5 text-right font-mono text-xs text-[#737780] tabular-nums">
                        <button
                          type="button"
                          onClick={() =>
                            openThresholdModal(ing, viewScope === 'ALL' ? null : viewScope)
                          }
                          title="Configure global & per-outlet low-stock alert thresholds"
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-[#F5F6F8] hover:text-[#202124]"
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
                        {viewScope === 'ALL' &&
                          Object.keys(ing.outletThresholdOverrides ?? {}).length > 0 && (
                            <div className="mt-0.5 text-[10px] font-sans font-medium text-[#1D4ED8]">
                              {Object.keys(ing.outletThresholdOverrides ?? {}).length} custom outlet(s)
                            </div>
                          )}
                      </td>

                      {/* Separate Stock Column per Restaurant */}
                      {displayedOutlets.map((o) => {
                        const bal = ing.outletBalances[o.id] ?? 0;
                        const queued = ing.outletQueued?.[o.id] ?? 0;
                        const netFree = getFreeForOutlet(ing, o.id);
                        const outletThreshold = getThresholdForOutlet(ing, o.id);
                        const isOverridden =
                          ing.outletThresholdOverrides?.[o.id] !== undefined ||
                          outletThreshold !== ing.lowStockThreshold;
                        const isZero = netFree <= 0;
                        const isLow = netFree <= outletThreshold;
                        return (
                          <td key={o.id} className="px-4 py-2.5 text-right">
                            <div className="font-mono text-sm font-semibold text-[#202124] tabular-nums whitespace-nowrap">
                              {bal.toLocaleString('en-IN')} {ing.baseUnit}
                            </div>
                            {queued > 0 && (
                              <div className="font-mono text-[10px] font-medium text-[#B96C08] tabular-nums whitespace-nowrap">
                                Queued −{queued.toLocaleString('en-IN')} · Free {netFree.toLocaleString('en-IN')} {ing.baseUnit}
                              </div>
                            )}
                            <div className="mt-0.5 flex flex-wrap items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openThresholdModal(ing, o.id)}
                                title={`Edit alert threshold for ${o.name}`}
                                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors hover:bg-[#ECEEF2] ${
                                  isOverridden
                                    ? 'bg-[#EFF6FF] font-semibold text-[#1D4ED8]'
                                    : 'text-[#737780]'
                                }`}
                              >
                                <span>
                                  Min {outletThreshold.toLocaleString('en-IN')} {ing.baseUnit}
                                </span>
                                <Pencil className="h-2.5 w-2.5 opacity-60" />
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
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold">{dish.name}</span>
                        {!dish.isActive && (
                          <span className="shrink-0 rounded border border-[#E5E7EB] bg-[#F5F6F8] px-1 py-0.2 text-[9px] font-semibold text-[#737780]">
                            Disabled
                          </span>
                        )}
                      </div>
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
                                onClick={() => {
                                  const step = ing.baseUnit === 'piece' ? 0.5 : 10;
                                  const next =
                                    comp.quantityPerUnit <= step
                                      ? Math.max(0.001, Number((comp.quantityPerUnit / 2).toFixed(3)))
                                      : Number((comp.quantityPerUnit - step).toFixed(3));
                                  handleUpdateRecipeQty(comp.ingredientId, next);
                                }}
                                aria-label={`Decrease ${ing.name} quantity`}
                                className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] text-[#202124] transition-all hover:bg-[#ECEEF2] active:scale-[0.95]"
                              >
                                <Minus className="h-4 w-4" />
                              </button>
                              <div className="flex h-10 items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5">
                                <input
                                  type="number"
                                  min={0.001}
                                  step="any"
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
                                onClick={() => {
                                  const step = ing.baseUnit === 'piece' ? 1 : 10;
                                  handleUpdateRecipeQty(
                                    comp.ingredientId,
                                    Number((comp.quantityPerUnit + step).toFixed(3)),
                                  );
                                }}
                                aria-label={`Increase ${ing.name} quantity`}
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
                        min={0.001}
                        step="any"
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
                    {id: 'OPENING', label: 'Opening'},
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
              <div className="mt-4 grid grid-cols-3 gap-1.5 rounded-lg bg-[#F5F6F8] p-1">
                <button
                  type="button"
                  onClick={() => setAdjustDirection('out')}
                  className={`h-9 rounded-md px-2 text-xs font-semibold transition-colors ${
                    adjustDirection === 'out'
                      ? 'bg-white text-[#E85D35] shadow-xs'
                      : 'text-[#737780] hover:text-[#202124]'
                  }`}
                >
                  Deduct (-)
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustDirection('in')}
                  className={`h-9 rounded-md px-2 text-xs font-semibold transition-colors ${
                    adjustDirection === 'in'
                      ? 'bg-white text-[#1E8E5A] shadow-xs'
                      : 'text-[#737780] hover:text-[#202124]'
                  }`}
                >
                  Add (+)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdjustDirection('exact');
                    if (adjustTargetOutlet !== 'ALL') {
                      setAdjustQty(String(adjustTarget.outletBalances[adjustTargetOutlet] ?? 0));
                    }
                  }}
                  className={`h-9 rounded-md px-2 text-xs font-semibold transition-colors ${
                    adjustDirection === 'exact'
                      ? 'bg-white text-[#202124] shadow-xs'
                      : 'text-[#737780] hover:text-[#202124]'
                  }`}
                >
                  Set Exact Count
                </button>
              </div>
            )}

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#202124]">
                  {adjustDirection === 'exact'
                    ? `Target Exact Balance per Selected Restaurant (${adjustTarget.baseUnit})`
                    : `Quantity per Selected Restaurant (${adjustTarget.baseUnit})`}
                </label>
                <input
                  type="number"
                  min={adjustDirection === 'exact' ? 0 : 0.001}
                  step="any"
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
                disabled={isAdjustSubmitting}
                onClick={() => setAdjustTarget(null)}
                className="h-10 rounded-lg border border-[#E5E7EB] px-4 text-xs font-medium text-[#202124] hover:bg-[#F5F6F8] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isAdjustSubmitting}
                className="h-10 rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white hover:bg-[#D44E28] disabled:opacity-50"
              >
                {isAdjustSubmitting
                  ? 'Saving...'
                  : adjustTargetOutlet === 'ALL'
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
                    min={0}
                    step="any"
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
                    step="any"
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
                disabled={isCreatingIng}
                onClick={() => setIsAddIngredientOpen(false)}
                className="h-10 rounded-lg border border-[#E5E7EB] px-4 text-xs font-medium text-[#202124] hover:bg-[#F5F6F8] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isCreatingIng}
                className="h-10 rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white hover:bg-[#D44E28] disabled:opacity-50"
              >
                {isCreatingIng ? 'Creating...' : 'Create Ingredient'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Unified Per-Outlet & Global Low-Stock Thresholds Modal */}
      {thresholdModalIng && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveThresholds}
            className="w-full max-w-lg rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#E85D35]">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Low-Stock Alert Thresholds
                </div>
                <h2 className="mt-0.5 font-[family-name:var(--font-display)] text-base font-bold text-[#202124]">
                  {thresholdModalIng.name} ({thresholdModalIng.baseUnit})
                </h2>
                <p className="mt-0.5 text-xs text-[#737780]">
                  Set a brand-wide default and customize individual restaurants independently.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setThresholdModalIng(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#202124]">
                    All Outlets Default ({thresholdModalIng.baseUnit})
                  </label>
                  <p className="text-[11px] text-[#737780]">
                    Used by any restaurant without a custom threshold.
                  </p>
                </div>
                <input
                  type="number"
                  min={0}
                  step="any"
                  required
                  value={defaultThresholdDraft}
                  onChange={(e) => setDefaultThresholdDraft(e.target.value)}
                  className="h-9 w-28 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-right font-mono text-sm font-semibold text-[#202124] focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-xs text-[#202124]">
                <input
                  type="checkbox"
                  checked={applyDefaultToAll}
                  onChange={(e) => setApplyDefaultToAll(e.target.checked)}
                  className="h-4 w-4 rounded border-[#D1D5DB] text-[#E85D35] focus:ring-[#E85D35]"
                />
                <span>Apply this default uniformly to all restaurants (clear custom overrides)</span>
              </label>
            </div>

            {!applyDefaultToAll && effectiveOutlets.length > 0 && (
              <div className="mt-4 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                  Per-Outlet Custom Thresholds (Optional)
                </div>
                <div className="max-h-60 space-y-2 overflow-y-auto pr-1 dine-scroll">
                  {effectiveOutlets.map((o) => {
                    const customDraft = outletThresholdDrafts[o.id] ?? '';
                    const bal = thresholdModalIng.outletBalances[o.id] ?? 0;
                    const isFocused = thresholdFocusOutletId === o.id;
                    const hasCustom = customDraft.trim() !== '';
                    return (
                      <div
                        key={o.id}
                        className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${
                          isFocused
                            ? 'border-[#E85D35] bg-[#FFF8F5]'
                            : 'border-[#E5E7EB] bg-white'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#202124]">
                            <span>{o.name}</span>
                            {hasCustom && (
                              <span className="rounded bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8]">
                                Custom
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-[#737780]">
                            Current stock: {bal.toLocaleString('en-IN')} {thresholdModalIng.baseUnit}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            autoFocus={isFocused}
                            value={customDraft}
                            placeholder={`Default (${defaultThresholdDraft || thresholdModalIng.lowStockThreshold})`}
                            onChange={(e) =>
                              setOutletThresholdDrafts((prev) => ({
                                ...prev,
                                [o.id]: e.target.value,
                              }))
                            }
                            className="h-9 w-28 rounded-lg border border-[#E5E7EB] px-2.5 text-right font-mono text-xs text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={!hasCustom}
                            onClick={() =>
                              setOutletThresholdDrafts((prev) => ({
                                ...prev,
                                [o.id]: '',
                              }))
                            }
                            title="Use All Outlets default"
                            className="flex h-9 items-center gap-1 rounded-lg border border-[#E5E7EB] px-2 text-[11px] font-medium text-[#737780] hover:bg-[#F5F6F8] hover:text-[#202124] disabled:opacity-40"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Default
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={isSavingThresholds}
                onClick={() => setThresholdModalIng(null)}
                className="h-10 rounded-lg border border-[#E5E7EB] px-4 text-xs font-medium text-[#202124] hover:bg-[#F5F6F8] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingThresholds}
                className="h-10 rounded-lg bg-[#202124] px-4 text-xs font-semibold text-white hover:bg-[#33353A] disabled:opacity-50"
              >
                {isSavingThresholds ? 'Saving...' : 'Save Thresholds'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
