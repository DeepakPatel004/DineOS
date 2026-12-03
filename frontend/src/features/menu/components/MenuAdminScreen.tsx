import React, {useMemo, useRef, useState} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {
  Check,
  ChefHat,
  Edit3,
  ImagePlus,
  Link2,
  Percent,
  Plus,
  Power,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {DishImage} from '@/src/components/ui/DishImage';
import {liveApi} from '@/src/features/operations/services/live-api';
import {resolveEffectiveItemPricing} from '@/src/features/operations/services/pricing';
import type {
  DiscountScope,
  MenuCategory,
  MenuItem,
  Outlet,
} from '@/src/features/operations/types/operations.types';
import {apiClient} from '@/src/services/api-client';
import {formatINR} from '@/src/utils/format';

interface MenuAdminScreenProps {
  outlets: Outlet[];
  activeOutletId: string;
  revision: number;
  onMutated: () => void;
  onNotify: (toast: {
    title: string;
    description?: string;
    tone: 'success' | 'info' | 'warning' | 'error';
  }) => void;
}

interface CategoryDiscountDraft {
  percentText: string;
  scope: DiscountScope;
}

export const MenuAdminScreen: React.FC<MenuAdminScreenProps> = ({
  outlets,
  activeOutletId,
  onMutated,
  onNotify,
}) => {
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [showDisabled, setShowDisabled] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingCategoryName, setEditingCategoryName] = useState('');
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);
  const [isSavingDish, setIsSavingDish] = useState(false);
  const [busyToggleKeys, setBusyToggleKeys] = useState<Record<string, boolean>>({});
  const [recipeModalItem, setRecipeModalItem] = useState<MenuItem | null>(null);
  const [recipeDraftRows, setRecipeDraftRows] = useState<
    Array<{ingredientId: string; quantityText: string}>
  >([]);
  const [isSavingRecipe, setIsSavingRecipe] = useState(false);
  const queryClient = useQueryClient();

  // Per-category discount draft editor (open when Admin turns Discount On or clicks Edit)
  const [catDiscountDrafts, setCatDiscountDrafts] = useState<
    Record<string, CategoryDiscountDraft>
  >({});

  // Dish form state
  const [dishName, setDishName] = useState('');
  const [dishDesc, setDishDesc] = useState('');
  const [dishCat, setDishCat] = useState('');
  const [dishPrice, setDishPrice] = useState('299');
  const [dishGst, setDishGst] = useState('5');
  const [dishDiscountEnabled, setDishDiscountEnabled] = useState(false);
  const [dishDiscount, setDishDiscount] = useState('10');
  const [dishDiscountScope, setDishDiscountScope] = useState<DiscountScope>('ALL');
  const [dishVeg, setDishVeg] = useState(true);
  const [dishImageUrl, setDishImageUrl] = useState('');
  const [imageInputMode, setImageInputMode] = useState<'upload' | 'link'>('upload');
  const [imageError, setImageError] = useState<string | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const categoriesQuery = useQuery({
    queryKey: ['menu-categories'],
    queryFn: () => liveApi.listCategories(true),
    staleTime: 30_000,
  });

  const itemsQuery = useQuery({
    queryKey: ['menu-items-brand'],
    queryFn: () => liveApi.listBrandMenuItems(true),
    staleTime: 20_000,
  });

  const ingredientsQuery = useQuery({
    queryKey: ['inventory-ingredients'],
    queryFn: () => liveApi.listIngredients(),
    staleTime: 15_000,
  });

  const recipesQuery = useQuery({
    queryKey: ['inventory-recipes'],
    queryFn: () => liveApi.listAllRecipes(),
    staleTime: 20_000,
  });

  const defaultPricingOutletId = activeOutletId || outlets[0]?.id || '';

  const categories = useMemo(
    () => [...(categoriesQuery.data ?? [])].sort((a, b) => a.displayOrder - b.displayOrder),
    [categoriesQuery.data],
  );

  const allMenuItems = useMemo(() => itemsQuery.data ?? [], [itemsQuery.data]);
  const ingredientsById = useMemo(
    () => new Map((ingredientsQuery.data ?? []).map((ing) => [ing.id, ing])),
    [ingredientsQuery.data],
  );
  const recipesByItem = useMemo(() => recipesQuery.data ?? {}, [recipesQuery.data]);

  const getShortageIngredientsForOutlet = (dishId: string, targetOutletId: string): string[] => {
    const components = recipesByItem[dishId] ?? [];
    if (components.length === 0 || !targetOutletId) return [];
    const missing: string[] = [];
    for (const comp of components) {
      const ing = ingredientsById.get(comp.ingredientId);
      if (!ing) continue;
      const free = Math.max(0, (ing.outletBalances[targetOutletId] ?? 0) - (ing.outletQueued?.[targetOutletId] ?? 0));
      if (free < comp.quantityPerUnit) {
        missing.push(ing.name);
      }
    }
    return missing;
  };

  const disabledCount = useMemo(
    () => allMenuItems.filter((item) => !item.isActive).length,
    [allMenuItems],
  );

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allMenuItems.filter((item) => {
      if (!showDisabled && !item.isActive) return false;
      if (selectedCategoryId !== 'ALL' && item.categoryId !== selectedCategoryId) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allMenuItems, selectedCategoryId, search, showDisabled]);

  const formatScopeLabel = (scope: DiscountScope): string => {
    if (scope === 'ALL') return 'All Restaurants';
    const names = scope
      .map((id) => outlets.find((o) => o.id === id)?.name)
      .filter((n): n is string => Boolean(n));
    return names.length > 0 ? names.join(', ') : 'Selected';
  };

  const toggleOutletInScope = (currentScope: DiscountScope, targetOutletId: string): DiscountScope => {
    if (currentScope === 'ALL') {
      // Switching from "All" to choosing specific restaurant(s): start with the tapped restaurant
      return [targetOutletId];
    }
    if (currentScope.includes(targetOutletId)) {
      return currentScope.filter((id) => id !== targetOutletId);
    }
    const next = [...currentScope, targetOutletId];
    if (outlets.length > 0 && next.length >= outlets.length) {
      return 'ALL';
    }
    return next;
  };

  const handleToggleCategory = async (cat: MenuCategory) => {
    const busyKey = `cat:${cat.id}`;
    if (busyToggleKeys[busyKey]) return;
    setBusyToggleKeys((prev) => ({...prev, [busyKey]: true}));
    try {
      await liveApi.updateCategory(cat.id, {isActive: !cat.isActive});
      await Promise.all([categoriesQuery.refetch(), itemsQuery.refetch()]);
      syncMenuQueries();
      onMutated();
      onNotify({
        title: `${cat.name} ${!cat.isActive ? 'enabled' : 'disabled'}`,
        description: !cat.isActive
          ? 'Dishes in this category are available for new orders again.'
          : 'Dishes in this category are blocked for new orders. Earlier KOTs remain unchanged.',
        tone: !cat.isActive ? 'success' : 'warning',
      });
    } catch (err) {
      onNotify({
        title: 'Could not update category',
        description: err instanceof Error ? err.message : 'Try again.',
        tone: 'error',
      });
    } finally {
      setBusyToggleKeys((prev) => ({...prev, [busyKey]: false}));
    }
  };

  const handleRenameCategory = async (cat: MenuCategory) => {
    const trimmed = editingCategoryName.trim();
    if (!trimmed || trimmed === cat.name) {
      setEditingCategoryId(null);
      return;
    }
    const busyKey = `cat-rename:${cat.id}`;
    if (busyToggleKeys[busyKey]) return;
    setBusyToggleKeys((prev) => ({...prev, [busyKey]: true}));
    try {
      await liveApi.updateCategory(cat.id, {name: trimmed});
      setEditingCategoryId(null);
      await Promise.all([categoriesQuery.refetch(), itemsQuery.refetch()]);
      syncMenuQueries();
      onMutated();
      onNotify({
        title: `Category renamed to "${trimmed}"`,
        tone: 'success',
      });
    } catch (err) {
      onNotify({
        title: 'Could not rename category',
        description: err instanceof Error ? err.message : 'Check category name.',
        tone: 'error',
      });
    } finally {
      setBusyToggleKeys((prev) => ({...prev, [busyKey]: false}));
    }
  };

  const handleDeleteCategory = async (cat: MenuCategory, dishCount: number) => {
    if (dishCount > 0) {
      onNotify({
        title: `Cannot delete "${cat.name}" yet`,
        description: `Move or delete all ${dishCount} dish${dishCount === 1 ? '' : 'es'} in this category first.`,
        tone: 'warning',
      });
      return;
    }
    if (!window.confirm(`Delete empty category "${cat.name}"?`)) return;
    const busyKey = `cat-del:${cat.id}`;
    if (busyToggleKeys[busyKey]) return;
    setBusyToggleKeys((prev) => ({...prev, [busyKey]: true}));
    try {
      await liveApi.deleteCategory(cat.id);
      if (selectedCategoryId === cat.id) setSelectedCategoryId('ALL');
      await Promise.all([categoriesQuery.refetch(), itemsQuery.refetch()]);
      syncMenuQueries();
      onMutated();
      onNotify({
        title: `Category "${cat.name}" deleted`,
        tone: 'info',
      });
    } catch (err) {
      onNotify({
        title: 'Could not delete category',
        description: err instanceof Error ? err.message : 'Remove dishes in this category first.',
        tone: 'error',
      });
    } finally {
      setBusyToggleKeys((prev) => ({...prev, [busyKey]: false}));
    }
  };

  const handleTurnCategoryDiscountOff = async (cat: MenuCategory) => {
    setCatDiscountDrafts((prev) => {
      const next = {...prev};
      delete next[cat.id];
      return next;
    });
    if (cat.discountPercent > 0) {
      try {
        await liveApi.updateCategory(cat.id, {
          discountPercent: 0,
          discountScope: 'ALL',
        });
        await Promise.all([categoriesQuery.refetch(), itemsQuery.refetch()]);
        syncMenuQueries();
        onMutated();
        onNotify({
          title: `${cat.name} discount turned off`,
          description: 'Regular prices apply to new orders. Earlier KOTs are unchanged.',
          tone: 'info',
        });
      } catch (err) {
        onNotify({
          title: 'Could not turn off discount',
          description: err instanceof Error ? err.message : 'Try again.',
          tone: 'error',
        });
      }
    }
  };

  const handleOpenCategoryDiscountEditor = (cat: MenuCategory) => {
    setCatDiscountDrafts((prev) => ({
      ...prev,
      [cat.id]: {
        percentText: cat.discountPercent > 0 ? String(cat.discountPercent) : '10',
        scope: cat.discountPercent > 0 ? cat.discountScope : 'ALL',
      },
    }));
  };

  const handleSetCategoryDiscount = async (cat: MenuCategory) => {
    const draft = catDiscountDrafts[cat.id];
    if (!draft) return;

    const parsed = Number(draft.percentText);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 90) {
      onNotify({
        title: 'Enter a valid discount %',
        description: 'Discount must be between 1% and 90%.',
        tone: 'error',
      });
      return;
    }

    if (draft.scope !== 'ALL' && draft.scope.length === 0) {
      onNotify({
        title: 'Select at least one restaurant',
        description: 'Choose one or more restaurants, or tap All Restaurants.',
        tone: 'error',
      });
      return;
    }

    const clamped = Math.round(parsed * 100) / 100;
    const normalizedScope: DiscountScope =
      draft.scope !== 'ALL' && outlets.length > 0 && draft.scope.length >= outlets.length
        ? 'ALL'
        : draft.scope;

    try {
      await liveApi.updateCategory(cat.id, {
        discountPercent: clamped,
        discountScope: normalizedScope,
      });

      setCatDiscountDrafts((prev) => {
        const next = {...prev};
        delete next[cat.id];
        return next;
      });

      await Promise.all([categoriesQuery.refetch(), itemsQuery.refetch()]);
      syncMenuQueries();
      onMutated();
      onNotify({
        title: `${cat.name}: ${clamped}% off (${formatScopeLabel(normalizedScope)})`,
        description: 'New discounted prices apply to future order lines only. Earlier KOTs are unchanged.',
        tone: 'success',
      });
    } catch (err) {
      onNotify({
        title: 'Could not apply discount',
        description: err instanceof Error ? err.message : 'Check discount values.',
        tone: 'error',
      });
    }
  };

  const handleToggleItemGlobal = async (item: MenuItem) => {
    const busyKey = `item:${item.id}`;
    if (busyToggleKeys[busyKey]) return;
    setBusyToggleKeys((prev) => ({...prev, [busyKey]: true}));
    const nextActive = !item.isActive;
    try {
      await liveApi.updateMenuItem(item.id, {isActive: nextActive});
      await itemsQuery.refetch();
      syncMenuQueries();
      onMutated();
      const cat = categories.find((c) => c.id === item.categoryId);
      const anyOutletOn = outlets.some((o) => Boolean(item.outletAvailability[o.id]));
      let nextHint: string | undefined;
      let tone: 'success' | 'info' | 'warning' = nextActive ? 'success' : 'warning';
      if (nextActive) {
        if (cat && !cat.isActive) {
          nextHint = `Note: Category "${cat.name}" is still disabled — enable that category for this dish to appear on POS.`;
          tone = 'info';
        } else if (!anyOutletOn) {
          nextHint = 'Toggle at least one restaurant On below so POS staff can add this dish.';
          tone = 'info';
        }
      } else {
        nextHint = 'Hidden from POS across all outlets. Open KOTs remain unaffected.';
      }
      onNotify({
        title: `${item.name} ${nextActive ? 'activated' : 'disabled'}`,
        description: nextHint,
        tone,
      });
    } catch (err) {
      onNotify({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Could not update item.',
        tone: 'error',
      });
    } finally {
      setBusyToggleKeys((prev) => ({...prev, [busyKey]: false}));
    }
  };

  const handleToggleOutletAvailability = async (item: MenuItem, targetOutletId: string, outletName: string) => {
    const busyKey = `avail:${item.id}:${targetOutletId}`;
    if (busyToggleKeys[busyKey]) return;
    setBusyToggleKeys((prev) => ({...prev, [busyKey]: true}));
    const next = !item.outletAvailability[targetOutletId];
    try {
      await liveApi.setItemAvailability(targetOutletId, item.id, next);
      await itemsQuery.refetch();
      syncMenuQueries();
      onMutated();
      const cat = categories.find((c) => c.id === item.categoryId);
      const blockedNote =
        next && (!item.isActive || (cat && !cat.isActive))
          ? `Saved for ${outletName}, but ${!item.isActive ? 'dish is globally disabled' : `category "${cat?.name}" is disabled`}.`
          : undefined;
      onNotify({
        title: `${item.name} ${next ? 'available' : 'unavailable'} in ${outletName}`,
        description: blockedNote,
        tone: blockedNote ? 'warning' : 'info',
      });
    } catch (err) {
      onNotify({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Could not update outlet availability.',
        tone: 'error',
      });
    } finally {
      setBusyToggleKeys((prev) => ({...prev, [busyKey]: false}));
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    try {
      const created = await liveApi.createCategory({
        name: newCategoryName.trim(),
        displayOrder: categories.length + 1,
      });
      await categoriesQuery.refetch();
      syncMenuQueries();
      setNewCategoryName('');
      setSelectedCategoryId(created.id);
      onMutated();
      onNotify({
        title: `Category "${created.name}" created`,
        description: 'Ready for new dishes across your outlets.',
        tone: 'success',
      });
    } catch (err) {
      onNotify({
        title: 'Could not create category',
        description: err instanceof Error ? err.message : 'Check category name.',
        tone: 'error',
      });
    }
  };

  const openEditModal = (item: MenuItem) => {
    setEditingItem(item);
    setDishName(item.name);
    setDishDesc(item.description);
    setDishCat(item.categoryId);
    setDishPrice(String(item.basePrice));
    setDishGst(String(item.gstRate));
    const hasDiscount = (item.discountPercent ?? 0) > 0;
    setDishDiscountEnabled(hasDiscount);
    setDishDiscount(hasDiscount ? String(item.discountPercent) : '10');
    setDishDiscountScope(item.discountScope ?? 'ALL');
    setDishVeg(item.isVeg);
    setDishImageUrl(item.imageUrl ?? '');
    setImageInputMode(
      item.imageUrl && !item.imageUrl.includes('res.cloudinary.com') ? 'link' : 'upload',
    );
    setImageError(null);
  };

  const openCreateModal = () => {
    setEditingItem(null);
    setDishName('');
    setDishDesc('');
    setDishCat(selectedCategoryId === 'ALL' ? (categories[0]?.id ?? '') : selectedCategoryId);
    setDishPrice('320');
    setDishGst('5');
    setDishDiscountEnabled(false);
    setDishDiscount('10');
    setDishDiscountScope('ALL');
    setDishVeg(true);
    setDishImageUrl('');
    setImageInputMode('upload');
    setImageError(null);
    setIsAddModalOpen(true);
  };

  const handleDeleteDish = async (item: MenuItem) => {
    setDeletingItemId(item.id);
    try {
      const res = await liveApi.deleteMenuItem(item.id, true);
      await itemsQuery.refetch();
      syncMenuQueries();
      if (editingItem?.id === item.id) {
        setEditingItem(null);
      }
      onMutated();
      onNotify({
        title: res.deleted ? `${item.name} removed` : `${item.name} archived`,
        description: res.deleted
          ? 'Dish permanently removed from menu.'
          : 'Dish has past orders, so it was disabled and hidden from active menus.',
        tone: 'info',
      });
    } catch (err) {
      onNotify({
        title: 'Could not remove dish',
        description: err instanceof Error ? err.message : 'Unable to remove dish.',
        tone: 'error',
      });
    } finally {
      setDeletingItemId(null);
    }
  };

  const handleImageFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageError(null);

    const allowedTypes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']);
    if (!allowedTypes.has(file.type.toLowerCase())) {
      setImageError('Please select a valid JPG, PNG, WebP, or GIF image file.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setImageError('Image exceeds 2 MB limit. Choose a smaller dish photo.');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      const dataUrl = reader.result;

      if (!apiClient.isConfigured()) {
        setDishImageUrl(dataUrl);
        return;
      }

      setIsUploadingImage(true);
      try {
        const res = await apiClient.post<{
          data?: {imageUrl?: string};
          imageUrl?: string;
        }>('/api/menu/images/upload', {
          imageDataUrl: dataUrl,
          fileName: file.name,
        });
        const uploadedUrl = res?.data?.imageUrl ?? res?.imageUrl;
        if (!uploadedUrl) {
          throw new Error('Upload succeeded but no image URL was returned.');
        }
        setDishImageUrl(uploadedUrl);
        onNotify({
          title: 'Dish photo uploaded',
          description: 'Image hosted on Cloudinary CDN and ready to save.',
          tone: 'success',
        });
      } catch (err) {
        setImageError(
          err instanceof Error ? err.message : 'Failed to upload image to Cloudinary.',
        );
      } finally {
        setIsUploadingImage(false);
      }
    };
    reader.onerror = () => {
      setImageError('Could not read the selected image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleSaveDish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingDish || isUploadingImage) return;
    const priceNum = Number(dishPrice);
    const gstNum = Number(dishGst);
    if (Number.isNaN(priceNum) || priceNum < 0) return;

    let finalDiscPercent = 0;
    let finalDiscScope: DiscountScope = 'ALL';

    if (dishDiscountEnabled) {
      const parsed = Number(dishDiscount);
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 90) {
        onNotify({
          title: 'Enter a valid discount %',
          description: 'Dish discount must be between 1% and 90%.',
          tone: 'error',
        });
        return;
      }
      if (dishDiscountScope !== 'ALL' && dishDiscountScope.length === 0) {
        onNotify({
          title: 'Select at least one restaurant',
          description: 'Choose one or more restaurants, or tap All Restaurants.',
          tone: 'error',
        });
        return;
      }
      finalDiscPercent = Math.round(parsed * 100) / 100;
      finalDiscScope =
        dishDiscountScope !== 'ALL' && outlets.length > 0 && dishDiscountScope.length >= outlets.length
          ? 'ALL'
          : dishDiscountScope;
    }

    setIsSavingDish(true);
    try {
      if (editingItem) {
        await liveApi.updateMenuItem(editingItem.id, {
          name: dishName,
          description: dishDesc,
          categoryId: dishCat,
          basePrice: priceNum,
          taxRate: gstNum,
          isVeg: dishVeg,
          discountPercent: finalDiscPercent,
          discountScope: finalDiscScope,
          imageUrl: dishImageUrl.trim() ? dishImageUrl.trim() : null,
        });
        await itemsQuery.refetch();
        syncMenuQueries();
        setEditingItem(null);
        onMutated();
        const effectivePreview = Math.round(priceNum * (1 - finalDiscPercent / 100) * 100) / 100;
        onNotify({
          title: `${dishName} updated`,
          description:
            finalDiscPercent > 0
              ? `New price ${formatINR(effectivePreview)} (${finalDiscPercent}% off · ${formatScopeLabel(finalDiscScope)}). Earlier KOTs unaffected.`
              : `Price ${formatINR(priceNum)} and ${gstNum}% tax saved for new orders.`,
          tone: 'success',
        });
      } else {
        await liveApi.createMenuItem({
          name: dishName,
          description: dishDesc,
          categoryId: dishCat,
          basePrice: priceNum,
          taxRate: gstNum,
          discountPercent: finalDiscPercent,
          discountScope: finalDiscScope,
          imageUrl: dishImageUrl.trim() ? dishImageUrl.trim() : null,
          isVeg: dishVeg,
          availableOutletIds: outlets.map((o) => o.id),
        });
        await itemsQuery.refetch();
        syncMenuQueries();
        setIsAddModalOpen(false);
        onMutated();
        onNotify({
          title: `${dishName} added to menu`,
          description: `Enabled across all ${outlets.length} outlets.`,
          tone: 'success',
        });
      }
    } catch (err) {
      onNotify({
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Check input values.',
        tone: 'error',
      });
    } finally {
      setIsSavingDish(false);
    }
  };

  const syncMenuQueries = () => {
    void queryClient.invalidateQueries({queryKey: ['menu-items-brand']});
    void queryClient.invalidateQueries({queryKey: ['menu-categories']});
    void queryClient.invalidateQueries({queryKey: ['outlet-menu']});
    void queryClient.invalidateQueries({queryKey: ['kitchen-pantry']});
    void queryClient.invalidateQueries({queryKey: ['inventory-recipes']});
    void queryClient.invalidateQueries({queryKey: ['inventory-ingredients']});
  };

  const modalPreviewPrice = useMemo(() => {
    const p = Number(dishPrice) || 0;
    const d = dishDiscountEnabled ? Math.max(0, Math.min(90, Number(dishDiscount) || 0)) : 0;
    return Math.round(p * (1 - d / 100) * 100) / 100;
  }, [dishPrice, dishDiscountEnabled, dishDiscount]);

  const openRecipeModal = (item: MenuItem) => {
    const existing = recipesByItem[item.id] ?? [];
    setRecipeDraftRows(
      existing.map((c) => ({
        ingredientId: c.ingredientId,
        quantityText: String(c.quantityPerUnit),
      })),
    );
    setRecipeModalItem(item);
  };

  const handleAddRecipeRow = () => {
    const allIngs = ingredientsQuery.data ?? [];
    if (allIngs.length === 0) {
      onNotify({
        title: 'No ingredients available',
        description: 'Create ingredients in Stock before linking dish recipes.',
        tone: 'warning',
      });
      return;
    }
    const usedIds = new Set(recipeDraftRows.map((r) => r.ingredientId));
    const nextIng = allIngs.find((i) => !usedIds.has(i.id)) ?? allIngs[0];
    setRecipeDraftRows((prev) => [
      ...prev,
      {ingredientId: nextIng.id, quantityText: '50'},
    ]);
  };

  const handleSaveRecipeModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipeModalItem || isSavingRecipe) return;

    const seen = new Set<string>();
    const parsedComponents: Array<{ingredientId: string; quantityPerUnit: number}> = [];
    for (const row of recipeDraftRows) {
      if (!row.ingredientId) continue;
      if (seen.has(row.ingredientId)) {
        const dupName = ingredientsById.get(row.ingredientId)?.name ?? 'ingredient';
        onNotify({
          title: 'Duplicate ingredient in recipe',
          description: `${dupName} is listed more than once. Combine quantities into a single row.`,
          tone: 'error',
        });
        return;
      }
      const qty = Number(row.quantityText);
      if (!Number.isFinite(qty) || qty <= 0) {
        onNotify({
          title: 'Invalid recipe quantity',
          description: 'Every ingredient quantity must be greater than zero.',
          tone: 'error',
        });
        return;
      }
      seen.add(row.ingredientId);
      parsedComponents.push({ingredientId: row.ingredientId, quantityPerUnit: qty});
    }

    setIsSavingRecipe(true);
    try {
      await liveApi.saveItemRecipe(recipeModalItem.id, parsedComponents);
      await Promise.all([
        queryClient.invalidateQueries({queryKey: ['inventory-recipes']}),
        queryClient.invalidateQueries({queryKey: ['outlet-menu']}),
        queryClient.invalidateQueries({queryKey: ['kitchen-pantry']}),
      ]);
      await recipesQuery.refetch();
      onMutated();
      onNotify({
        title: `${recipeModalItem.name} recipe updated`,
        description:
          parsedComponents.length === 0
            ? 'No recipe linked (stock check bypassed like bottled items).'
            : `${parsedComponents.length} ingredient(s) saved. Earlier sent KOT snapshots remain locked.`,
        tone: 'success',
      });
      setRecipeModalItem(null);
    } catch (err) {
      onNotify({
        title: 'Could not save recipe',
        description: err instanceof Error ? err.message : 'Unable to update recipe.',
        tone: 'error',
      });
    } finally {
      setIsSavingRecipe(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#E5E7EB] px-4 py-2 lg:px-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-[family-name:var(--font-display)] text-base font-bold tracking-[-0.02em] text-[#202124]">
            Menu
          </h1>
          <span className="hidden text-xs text-[#737780] sm:inline">
            Brand catalog & per-outlet availability
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(disabledCount > 0 || showDisabled) && (
            <button
              type="button"
              onClick={() => setShowDisabled((prev) => !prev)}
              className={`h-10 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                showDisabled
                  ? 'border-[#202124] bg-[#202124] text-white'
                  : 'border-[#E5E7EB] bg-white text-[#737780] hover:text-[#202124]'
              }`}
            >
              {showDisabled ? `Showing Disabled (${disabledCount})` : `Disabled (${disabledCount})`}
            </button>
          )}
          <div className="relative w-44 sm:w-52">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA0A6]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes..."
              className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] pl-9 pr-3 text-xs focus:border-[#E85D35] focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white transition-all hover:bg-[#D44E28] active:scale-[0.97] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Add Dish
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        {/* Categories Panel */}
        <aside className="flex max-h-[260px] w-full shrink-0 flex-col border-b border-[#E5E7EB] bg-[#F5F6F8]/60 p-3 overflow-y-auto dine-scroll md:h-full md:max-h-none md:w-[278px] md:border-b-0 md:border-r lg:w-[304px]">
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-[#737780]">
              Categories ({categories.length})
            </span>
            <button
              type="button"
              onClick={() => setSelectedCategoryId('ALL')}
              className={`text-xs font-medium ${
                selectedCategoryId === 'ALL'
                  ? 'text-[#E85D35]'
                  : 'text-[#737780] hover:text-[#202124]'
              }`}
            >
              Show All
            </button>
          </div>

          <form onSubmit={handleCreateCategory} className="mb-3 flex gap-1.5">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="New category name..."
              className="h-9 min-w-0 flex-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newCategoryName.trim()}
              title="Add menu category"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#202124] text-white transition-colors hover:bg-[#35373B] disabled:opacity-40"
            >
              <Plus className="h-4 w-4" />
            </button>
          </form>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-1">
            {categories.map((cat) => {
              const isSelected = selectedCategoryId === cat.id;
              const dishCount = allMenuItems.filter(
                (i) => i.categoryId === cat.id,
              ).length;
              const draft = catDiscountDrafts[cat.id];
              const isDiscountOn = Boolean(draft) || cat.discountPercent > 0;

              return (
                <div
                  key={cat.id}
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                    isSelected
                      ? 'border-[#E85D35] bg-white shadow-2xs'
                      : 'border-[#E5E7EB] bg-white hover:border-[#D1D5DB]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {editingCategoryId === cat.id ? (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center gap-1"
                        >
                          <input
                            type="text"
                            autoFocus
                            value={editingCategoryName}
                            onChange={(e) => setEditingCategoryName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleRenameCategory(cat);
                              } else if (e.key === 'Escape') {
                                setEditingCategoryId(null);
                              }
                            }}
                            className="h-8 min-w-0 flex-1 rounded-md border border-[#E85D35] bg-white px-2 text-xs font-semibold text-[#202124] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleRenameCategory(cat)}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#202124] text-white"
                            title="Save category name"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCategoryId(null)}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E5E7EB] text-[#737780]"
                            title="Cancel rename"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div
                            className={`text-sm font-semibold ${
                              cat.isActive ? 'text-[#202124]' : 'text-[#9AA0A6] line-through'
                            }`}
                          >
                            {cat.name}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#737780]">
                            {dishCount} {dishCount === 1 ? 'dish' : 'dishes'} · {cat.isActive ? 'Active' : 'Disabled'}
                          </div>
                        </>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingCategoryId(cat.id);
                          setEditingCategoryName(cat.name);
                        }}
                        title={`Rename ${cat.name}`}
                        aria-label={`Rename ${cat.name}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#737780] transition-colors hover:bg-[#F5F6F8] hover:text-[#202124]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyToggleKeys[`cat-del:${cat.id}`])}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteCategory(cat, dishCount);
                        }}
                        title={
                          dishCount > 0
                            ? `Move or remove ${dishCount} dish(es) to delete`
                            : `Delete ${cat.name}`
                        }
                        aria-label={`Delete ${cat.name}`}
                        className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                          dishCount === 0
                            ? 'border-[#E5E7EB] bg-white text-[#737780] hover:border-[#F5C3B3] hover:bg-[#FFF4F0] hover:text-[#E85D35]'
                            : 'border-[#E5E7EB] bg-[#F5F6F8] text-[#9AA0A6]'
                        }`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyToggleKeys[`cat:${cat.id}`])}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleCategory(cat);
                        }}
                        title={cat.isActive ? `Disable all ${cat.name}` : `Enable ${cat.name}`}
                        className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-all active:scale-[0.95] disabled:opacity-50 ${
                          cat.isActive
                            ? 'border-[#B7E4CC] bg-[#F4FBF7] text-[#1E8E5A]'
                            : 'border-[#F5C3B3] bg-[#FFF4F0] text-[#E85D35]'
                        }`}
                      >
                        <Power className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Category Discount: Off / On -> Multi-Restaurant + All Restaurants -> Set */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="mt-2.5 space-y-2 border-t border-[#ECEEF2] pt-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#737780]">
                        <Percent className="h-3 w-3 text-[#E85D35]" />
                        Discount
                      </span>

                      <div className="inline-flex rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] p-0.5">
                        <button
                          type="button"
                          onClick={() => handleTurnCategoryDiscountOff(cat)}
                          className={`h-7 min-w-[40px] rounded-md px-2 text-[11px] font-semibold transition-all ${
                            !isDiscountOn
                              ? 'bg-[#202124] text-white shadow-2xs'
                              : 'text-[#737780] hover:text-[#202124]'
                          }`}
                        >
                          Off
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenCategoryDiscountEditor(cat)}
                          className={`h-7 min-w-[40px] rounded-md px-2 text-[11px] font-semibold transition-all ${
                            isDiscountOn
                              ? 'bg-[#1E8E5A] text-white shadow-2xs'
                              : 'text-[#737780] hover:text-[#202124]'
                          }`}
                        >
                          On
                        </button>
                      </div>
                    </div>

                    {/* Active Saved Summary (when On and not currently editing draft) */}
                    {!draft && cat.discountPercent > 0 && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-[#B7E4CC] bg-[#F4FBF7] px-2.5 py-1.5">
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-bold text-[#156D44]">
                            {cat.discountPercent}% off
                          </div>
                          <div className="truncate text-[10px] font-medium text-[#1E8E5A]">
                            {formatScopeLabel(cat.discountScope)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOpenCategoryDiscountEditor(cat)}
                          className="h-7 shrink-0 rounded-md border border-[#B7E4CC] bg-white px-2 text-[11px] font-semibold text-[#156D44] hover:bg-[#E6F7EE]"
                        >
                          Edit
                        </button>
                      </div>
                    )}

                    {/* Expanded Draft Editor when turned On or Editing */}
                    {draft && (
                      <div className="space-y-2 rounded-lg border border-[#E5E7EB] bg-[#F5F6F8]/80 p-2.5">
                        {/* Quick presets + manual % */}
                        <div className="flex items-center gap-1">
                          {[10, 15, 20].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() =>
                                setCatDiscountDrafts((prev) => ({
                                  ...prev,
                                  [cat.id]: {...draft, percentText: String(pct)},
                                }))
                              }
                              className={`h-8 rounded-md px-2 font-mono text-[11px] font-semibold transition-all active:scale-[0.95] ${
                                Number(draft.percentText) === pct
                                  ? 'bg-[#202124] text-white'
                                  : 'border border-[#E5E7EB] bg-white text-[#737780] hover:text-[#202124]'
                              }`}
                            >
                              {pct}%
                            </button>
                          ))}
                          <div className="flex h-8 min-w-0 flex-1 items-center rounded-md border border-[#D1D5DB] bg-white px-2">
                            <input
                              type="number"
                              min={1}
                              max={90}
                              step="0.5"
                              aria-label={`Discount percent for ${cat.name}`}
                              value={draft.percentText}
                              onChange={(e) =>
                                setCatDiscountDrafts((prev) => ({
                                  ...prev,
                                  [cat.id]: {...draft, percentText: e.target.value},
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSetCategoryDiscount(cat);
                                }
                              }}
                              placeholder="13"
                              className="w-full bg-transparent font-mono text-xs font-semibold text-[#202124] focus:outline-none"
                            />
                            <span className="font-mono text-[11px] font-semibold text-[#737780]">
                              %
                            </span>
                          </div>
                        </div>

                        {/* Multi-Restaurant Picker + All Restaurants */}
                        <div className="space-y-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setCatDiscountDrafts((prev) => ({
                                ...prev,
                                [cat.id]: {...draft, scope: 'ALL'},
                              }))
                            }
                            className={`flex min-h-[34px] w-full items-center justify-between rounded-md border px-2.5 text-[11px] font-semibold transition-all active:scale-[0.98] ${
                              draft.scope === 'ALL'
                                ? 'border-[#202124] bg-[#202124] text-white'
                                : 'border-[#E5E7EB] bg-white text-[#202124] hover:border-[#9AA0A6]'
                            }`}
                          >
                            <span>All Restaurants</span>
                            {draft.scope === 'ALL' && <Check className="h-3.5 w-3.5" />}
                          </button>

                          <div className="flex flex-wrap gap-1.5">
                            {outlets.map((o) => {
                              const isPicked =
                                draft.scope !== 'ALL' && draft.scope.includes(o.id);
                              return (
                                <button
                                  key={o.id}
                                  type="button"
                                  onClick={() =>
                                    setCatDiscountDrafts((prev) => ({
                                      ...prev,
                                      [cat.id]: {
                                        ...draft,
                                        scope: toggleOutletInScope(draft.scope, o.id),
                                      },
                                    }))
                                  }
                                  className={`inline-flex min-h-[34px] items-center gap-1 rounded-md border px-2.5 text-[11px] font-medium transition-all active:scale-[0.96] ${
                                    isPicked
                                      ? 'border-[#E85D35] bg-[#FFF4F0] text-[#E85D35]'
                                      : 'border-[#E5E7EB] bg-white text-[#737780] hover:text-[#202124]'
                                  }`}
                                >
                                  {isPicked && <Check className="h-3 w-3" />}
                                  <span>{o.name}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Set / Cancel Actions */}
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setCatDiscountDrafts((prev) => {
                                const next = {...prev};
                                delete next[cat.id];
                                return next;
                              })
                            }
                            className="flex min-h-[38px] items-center justify-center rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#737780] hover:text-[#202124]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetCategoryDiscount(cat)}
                            className="flex min-h-[38px] flex-1 items-center justify-center rounded-lg bg-[#E85D35] text-xs font-semibold text-white transition-all hover:bg-[#D44E28] active:scale-[0.98]"
                          >
                            Set Discount
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right: Dish Table with Effective Price, Scoped Discounts, Tax, & Dynamic Outlet Toggles */}
        <div className="min-w-0 flex-1 overflow-auto dine-scroll">
          <table className="w-full min-w-[700px] border-collapse text-left">
            <thead className="sticky top-0 z-10 border-b border-[#E5E7EB] bg-[#F5F6F8] text-xs font-semibold text-[#737780]">
              <tr>
                <th className="py-3 pl-5 pr-3">Dish</th>
                <th className="px-3 py-3 text-right">Price</th>
                <th className="px-3 py-3 text-right">Tax</th>
                <th className="px-3 py-3 text-center">Global</th>
                {outlets.map((o) => (
                  <th key={o.id} className="px-3 py-3 text-center whitespace-nowrap">
                    {o.name}
                  </th>
                ))}
                <th className="py-3 pl-3 pr-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEEF2] text-sm">
              {items.map((item) => {
                const cat = categories.find((c) => c.id === item.categoryId);
                const catDisabled = !cat?.isActive;
                const pricing = resolveEffectiveItemPricing(
                  item,
                  categories,
                  defaultPricingOutletId,
                );
                const anyOutletAvailable = outlets.some((o) => Boolean(item.outletAvailability[o.id]));
                const itemRecipe = recipesByItem[item.id] ?? [];
                const outletShortageAlerts =
                  item.isActive && !catDisabled
                    ? outlets
                        .filter((o) => Boolean(item.outletAvailability[o.id]))
                        .map((o) => ({
                          outletName: o.name,
                          missing: getShortageIngredientsForOutlet(item.id, o.id),
                        }))
                        .filter((entry) => entry.missing.length > 0)
                    : [];

                return (
                  <tr key={item.id} className="bg-white hover:bg-[#F5F6F8]/60">
                    <td className="py-3 pl-5 pr-3">
                      <div className="flex items-center gap-3">
                        <DishImage
                          src={item.imageUrl}
                          alt={item.name}
                          disabled={!item.isActive || catDisabled}
                          className="h-11 w-14 shrink-0 rounded-lg border border-[#E5E7EB]"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`h-2.5 w-2.5 shrink-0 rounded-xs border ${
                                item.isVeg
                                  ? 'border-[#1E8E5A] bg-[#1E8E5A]/20'
                                  : 'border-[#E85D35] bg-[#E85D35]/20'
                              }`}
                            />
                            <span
                              className={`truncate font-semibold ${
                                item.isActive && !catDisabled
                                  ? 'text-[#202124]'
                                  : 'text-[#9AA0A6] line-through'
                              }`}
                            >
                              {item.name}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#737780]">
                            <span>{cat?.name}</span>
                            <button
                              type="button"
                              onClick={() => openRecipeModal(item)}
                              title={
                                itemRecipe.length > 0
                                  ? itemRecipe
                                      .map((c) => `${c.ingredientName}: ${c.quantityPerUnit}${c.baseUnit}`)
                                      .join(', ')
                                  : 'Click to link ingredients for this dish'
                              }
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                                itemRecipe.length > 0
                                  ? 'bg-[#EEF4FF] text-[#1D4ED8] hover:bg-[#DBEAFE]'
                                  : 'bg-[#F5F6F8] text-[#737780] hover:bg-[#ECEEF2] hover:text-[#202124]'
                              }`}
                            >
                              <ChefHat className="h-3 w-3" />
                              {itemRecipe.length > 0
                                ? `${itemRecipe.length} ingredient${itemRecipe.length === 1 ? '' : 's'}`
                                : 'No recipe'}
                            </button>
                            {item.discountPercent > 0 && (
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                  pricing.discountSource === 'ITEM'
                                    ? 'bg-[#FFF4F0] text-[#E85D35]'
                                    : 'bg-[#F5F6F8] text-[#737780]'
                                }`}
                              >
                                Dish -{item.discountPercent}% ({formatScopeLabel(item.discountScope)})
                              </span>
                            )}
                            {pricing.discountSource !== 'ITEM' && cat && cat.discountPercent > 0 && (
                              <span className="rounded bg-[#F5F6F8] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#202124]">
                                Cat -{cat.discountPercent}% ({formatScopeLabel(cat.discountScope)})
                              </span>
                            )}
                            {catDisabled && (
                              <span className="rounded bg-[#FFF4F0] px-1.5 py-0.5 text-[10px] font-semibold text-[#B84220]">
                                Category off
                              </span>
                            )}
                            {!catDisabled && !item.isActive && (
                              <span className="rounded bg-[#F5F6F8] px-1.5 py-0.5 text-[10px] font-semibold text-[#737780]">
                                Disabled globally
                              </span>
                            )}
                            {!catDisabled && item.isActive && !anyOutletAvailable && (
                              <span className="rounded bg-[#FFF9ED] px-1.5 py-0.5 text-[10px] font-semibold text-[#B96C08]">
                                Off in all outlets
                              </span>
                            )}
                            {outletShortageAlerts.map((alert) => (
                              <span
                                key={alert.outletName}
                                title={`Missing stock in ${alert.outletName}: ${alert.missing.join(', ')}`}
                                className="rounded border border-[#F5C3B3] bg-[#FFF4F0] px-1.5 py-0.5 text-[10px] font-semibold text-[#B84220]"
                              >
                                Stock low in {alert.outletName}: {alert.missing[0]}
                                {alert.missing.length > 1 ? ` +${alert.missing.length - 1}` : ''}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {pricing.discountPercent > 0 ? (
                        <div className="flex flex-col items-end">
                          <span className="font-bold text-[#1E8E5A]">
                            {formatINR(pricing.effectivePrice)}
                          </span>
                          <span className="text-[11px] text-[#9AA0A6] line-through">
                            {formatINR(pricing.basePrice)}
                          </span>
                        </div>
                      ) : (
                        <span className="font-semibold text-[#202124]">
                          {formatINR(item.basePrice)}
                        </span>
                      )}
                    </td>

                    <td className="px-3 py-3.5 text-right font-mono text-xs text-[#737780] tabular-nums">
                      {item.gstRate}%
                    </td>

                    <td className="px-3 py-3 text-center">
                      <button
                        type="button"
                        disabled={Boolean(busyToggleKeys[`item:${item.id}`])}
                        onClick={() => handleToggleItemGlobal(item)}
                        className={`min-h-[40px] min-w-[66px] rounded-lg border px-3 text-xs font-semibold transition-all active:scale-[0.96] disabled:opacity-50 ${
                          item.isActive
                            ? 'border-[#B7E4CC] bg-[#F4FBF7] text-[#156D44]'
                            : 'border-[#F5C3B3] bg-[#FFF4F0] text-[#B84220]'
                        }`}
                      >
                        {item.isActive ? 'Active' : 'Disabled'}
                      </button>
                    </td>

                    {outlets.map((o) => {
                      const isAvailable = Boolean(item.outletAvailability[o.id]);
                      const isDimmed = !item.isActive || catDisabled;
                      const isBusy = Boolean(busyToggleKeys[`avail:${item.id}:${o.id}`]);
                      return (
                        <td key={o.id} className="px-3 py-3 text-center">
                          <button
                            type="button"
                            disabled={isBusy}
                            title={
                              isDimmed
                                ? `${o.name}: ${isAvailable ? 'On' : 'Off'} (hidden on POS while ${!item.isActive ? 'dish' : 'category'} is disabled)`
                                : `${o.name}: ${isAvailable ? 'Live on POS' : 'Paused on POS'}`
                            }
                            onClick={() => handleToggleOutletAvailability(item, o.id, o.name)}
                            className={`min-h-[40px] min-w-[52px] rounded-lg border px-3 text-xs font-medium transition-all active:scale-[0.96] disabled:opacity-50 ${
                              isAvailable
                                ? isDimmed
                                  ? 'border-[#9AA0A6] bg-[#9AA0A6] text-white opacity-70'
                                  : 'border-[#202124] bg-[#202124] text-white'
                                : 'border-[#E5E7EB] bg-white text-[#737780]'
                            }`}
                          >
                            {isAvailable ? 'On' : 'Off'}
                          </button>
                        </td>
                      );
                    })}

                    <td className="py-3 pl-3 pr-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openRecipeModal(item)}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#737780] transition-all hover:border-[#BFDBFE] hover:bg-[#EEF4FF] hover:text-[#1D4ED8] active:scale-[0.95]"
                          aria-label={`Recipe for ${item.name}`}
                          title="View or edit recipe"
                        >
                          <ChefHat className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#737780] transition-all hover:bg-[#F5F6F8] hover:text-[#202124] active:scale-[0.95]"
                          aria-label={`Edit ${item.name}`}
                          title="Edit dish"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={deletingItemId === item.id}
                          onClick={() => handleDeleteDish(item)}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#737780] transition-all hover:border-[#F5C3B3] hover:bg-[#FFF4F0] hover:text-[#B84220] active:scale-[0.95] disabled:opacity-50"
                          aria-label={`Remove ${item.name}`}
                          title="Remove dish"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Dish Modal */}
      {(editingItem || isAddModalOpen) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveDish}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-xl dine-scroll"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#202124]">
                {editingItem ? `Edit ${editingItem.name}` : 'Add New Menu Dish'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setEditingItem(null);
                  setIsAddModalOpen(false);
                }}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              {/* Shared Dish Photo (Upload Photo or Paste Image Link) */}
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/60 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#202124]">
                    <ImagePlus className="h-3.5 w-3.5 text-[#E85D35]" />
                    Dish Photo
                  </span>
                  <div
                    role="group"
                    aria-label="Dish photo source"
                    className="inline-flex rounded-lg border border-[#E5E7EB] bg-white p-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => setImageInputMode('upload')}
                      className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition-colors ${
                        imageInputMode === 'upload'
                          ? 'bg-[#202124] text-white'
                          : 'text-[#737780] hover:text-[#202124]'
                      }`}
                    >
                      <Upload className="h-3 w-3" />
                      Upload Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageInputMode('link')}
                      className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition-colors ${
                        imageInputMode === 'link'
                          ? 'bg-[#202124] text-white'
                          : 'text-[#737780] hover:text-[#202124]'
                      }`}
                    >
                      <Link2 className="h-3 w-3" />
                      Image Link
                    </button>
                  </div>
                </div>

                <div className="mt-2.5 flex items-start gap-3">
                  <DishImage
                    src={dishImageUrl}
                    alt={dishName || 'Dish preview'}
                    className="h-20 w-28 shrink-0 rounded-lg border border-[#E5E7EB] bg-white"
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      onChange={handleImageFileSelect}
                      className="hidden"
                    />
                    {imageInputMode === 'upload' ? (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            disabled={isUploadingImage}
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 text-xs font-medium text-[#202124] hover:bg-[#F5F6F8] disabled:opacity-60"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            {isUploadingImage ? 'Uploading...' : 'Choose Photo'}
                          </button>
                          {dishImageUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setDishImageUrl('');
                                setImageError(null);
                                if (fileInputRef.current) fileInputRef.current.value = '';
                              }}
                              className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-medium text-[#737780] hover:border-[#F5C3B3] hover:text-[#E85D35]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Clear Photo
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-[#737780]">
                          Upload JPG, PNG, WebP or GIF (max 2 MB), or switch to{' '}
                          <button
                            type="button"
                            onClick={() => setImageInputMode('link')}
                            className="font-semibold text-[#E85D35] hover:underline"
                          >
                            Image Link
                          </button>{' '}
                          to paste a URL.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <label htmlFor="dish-image-link" className="block text-[11px] font-medium text-[#737780]">
                          Paste Image URL (https://...)
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            id="dish-image-link"
                            type="url"
                            value={dishImageUrl}
                            onChange={(e) => {
                              setDishImageUrl(e.target.value);
                              setImageError(null);
                            }}
                            placeholder="https://images.unsplash.com/..."
                            className="h-9 min-w-0 flex-1 rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none"
                          />
                          {dishImageUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setDishImageUrl('');
                                setImageError(null);
                              }}
                              title="Clear image link"
                              className="inline-flex h-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-medium text-[#737780] hover:border-[#F5C3B3] hover:text-[#E85D35]"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                {imageError && (
                  <p className="mt-1.5 text-[11px] font-medium text-[#E85D35]">{imageError}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#202124]">Dish Name</label>
                <input
                  type="text"
                  required
                  value={dishName}
                  onChange={(e) => setDishName(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-[#D1D5DB] px-3 text-sm focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#202124]">Category</label>
                <select
                  value={dishCat}
                  onChange={(e) => setDishCat(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 text-sm focus:border-[#E85D35] focus:outline-none"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#202124]">
                    Base Price (₹, tax excl.)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="1"
                    value={dishPrice}
                    onChange={(e) => setDishPrice(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#D1D5DB] px-3 font-mono text-sm focus:border-[#E85D35] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#202124]">
                    Tax Rate (%)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={28}
                    step="0.5"
                    value={dishGst}
                    onChange={(e) => setDishGst(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#D1D5DB] px-3 font-mono text-sm focus:border-[#E85D35] focus:outline-none"
                  />
                </div>
              </div>

              {/* Dish Discount: Off / On -> Manual % + Multi-Restaurant / All Restaurants */}
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/70 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#202124]">
                      <Percent className="h-3.5 w-3.5 text-[#E85D35]" />
                      Dish Discount
                    </span>
                    {dishDiscountEnabled && Number(dishDiscount) > 0 && (
                      <span className="font-mono text-xs font-bold text-[#1E8E5A] tabular-nums">
                        {formatINR(modalPreviewPrice)}
                      </span>
                    )}
                  </div>

                  <div className="inline-flex rounded-lg border border-[#E5E7EB] bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setDishDiscountEnabled(false)}
                      className={`h-8 min-w-[46px] rounded-md px-2.5 text-xs font-semibold transition-all ${
                        !dishDiscountEnabled
                          ? 'bg-[#202124] text-white'
                          : 'text-[#737780] hover:text-[#202124]'
                      }`}
                    >
                      Off
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDishDiscountEnabled(true);
                        if (!dishDiscount || Number(dishDiscount) <= 0) {
                          setDishDiscount('10');
                        }
                      }}
                      className={`h-8 min-w-[46px] rounded-md px-2.5 text-xs font-semibold transition-all ${
                        dishDiscountEnabled
                          ? 'bg-[#1E8E5A] text-white'
                          : 'text-[#737780] hover:text-[#202124]'
                      }`}
                    >
                      On
                    </button>
                  </div>
                </div>

                {dishDiscountEnabled && (
                  <div className="mt-3 space-y-3 border-t border-[#E5E7EB] pt-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[#737780]">
                        Discount Percentage
                      </label>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        {[10, 15, 20].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => setDishDiscount(String(pct))}
                            className={`h-10 min-w-[48px] rounded-lg px-2.5 font-mono text-xs font-semibold transition-all active:scale-[0.95] ${
                              Number(dishDiscount) === pct
                                ? 'bg-[#202124] text-white'
                                : 'border border-[#D1D5DB] bg-white text-[#737780] hover:text-[#202124]'
                            }`}
                          >
                            {pct}%
                          </button>
                        ))}
                        <div className="flex h-10 flex-1 items-center rounded-lg border border-[#D1D5DB] bg-white px-3">
                          <input
                            type="number"
                            min={1}
                            max={90}
                            step="0.5"
                            value={dishDiscount}
                            onChange={(e) => setDishDiscount(e.target.value)}
                            placeholder="e.g. 13"
                            className="w-full bg-transparent font-mono text-sm font-semibold text-[#202124] focus:outline-none"
                          />
                          <span className="font-mono text-xs font-semibold text-[#737780]">%</span>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-[#737780]">
                        Apply On Restaurants
                      </label>
                      <div className="mt-1.5 space-y-1.5">
                        <button
                          type="button"
                          onClick={() => setDishDiscountScope('ALL')}
                          className={`flex min-h-[38px] w-full items-center justify-between rounded-lg border px-3 text-xs font-semibold transition-all active:scale-[0.98] ${
                            dishDiscountScope === 'ALL'
                              ? 'border-[#202124] bg-[#202124] text-white'
                              : 'border-[#D1D5DB] bg-white text-[#202124] hover:border-[#9AA0A6]'
                          }`}
                        >
                          <span>All Restaurants</span>
                          {dishDiscountScope === 'ALL' && <Check className="h-4 w-4" />}
                        </button>

                        <div className="flex flex-wrap gap-1.5">
                          {outlets.map((o) => {
                            const isPicked =
                              dishDiscountScope !== 'ALL' && dishDiscountScope.includes(o.id);
                            return (
                              <button
                                key={o.id}
                                type="button"
                                onClick={() =>
                                  setDishDiscountScope((prev) => toggleOutletInScope(prev, o.id))
                                }
                                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-all active:scale-[0.96] ${
                                  isPicked
                                    ? 'border-[#E85D35] bg-[#FFF4F0] text-[#E85D35]'
                                    : 'border-[#D1D5DB] bg-white text-[#737780] hover:text-[#202124]'
                                }`}
                              >
                                {isPicked && <Check className="h-3.5 w-3.5" />}
                                <span>{o.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <p className="text-[11px] text-[#737780]">
                      Applies to new order items only. Earlier KOTs keep their original price.
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#202124]">Description</label>
                <textarea
                  rows={2}
                  value={dishDesc}
                  onChange={(e) => setDishDesc(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D1D5DB] px-3 py-2 text-sm focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-[#202124]">
                <input
                  type="checkbox"
                  checked={dishVeg}
                  onChange={(e) => setDishVeg(e.target.checked)}
                  className="h-4 w-4 accent-[#1E8E5A]"
                />
                Vegetarian dish
              </label>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              <div>
                {editingItem && (
                  <button
                    type="button"
                    disabled={deletingItemId === editingItem.id || isSavingDish}
                    onClick={() => handleDeleteDish(editingItem)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#F5C3B3] bg-[#FFF4F0] px-3.5 text-xs font-semibold text-[#B84220] hover:bg-[#FEE2E2] disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {deletingItemId === editingItem.id ? 'Removing...' : 'Remove Dish'}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSavingDish}
                  onClick={() => {
                    setEditingItem(null);
                    setIsAddModalOpen(false);
                  }}
                  className="min-h-[42px] rounded-lg border border-[#D1D5DB] px-4 text-xs font-medium text-[#202124] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingDish || isUploadingImage}
                  className="min-h-[42px] rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white hover:bg-[#D44E28] disabled:opacity-50"
                >
                  {isUploadingImage
                    ? 'Uploading Photo...'
                    : isSavingDish
                      ? 'Saving...'
                      : editingItem
                        ? 'Save Changes'
                        : 'Create Dish'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Dish Recipe View & Editor Modal */}
      {recipeModalItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Recipe for ${recipeModalItem.name}`}
        >
          <form
            onSubmit={handleSaveRecipeModal}
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#ECEEF2] px-5 py-4">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold text-[#202124]">
                  <ChefHat className="h-4 w-4 text-[#E85D35]" />
                  Recipe · {recipeModalItem.name}
                </h2>
                <p className="mt-0.5 text-xs text-[#737780]">
                  Ingredients deducted automatically per portion when kitchen accepts a KOT.
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingRecipe}
                onClick={() => setRecipeModalItem(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8]"
                aria-label="Close recipe editor"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4 dine-scroll">
              <div className="rounded-xl border border-[#F2E6DE] bg-[#FFF8F4] px-3.5 py-2.5 text-[11px] text-[#8B3A1D]">
                Changes take effect immediately for outlet stock limits & upcoming KOTs. Earlier sent KOT snapshots remain locked as ordered.
              </div>

              {recipeDraftRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-4 py-6 text-center text-xs text-[#737780]">
                  No ingredients linked yet (e.g. bottled items). Click <strong>Add Ingredient</strong> below to track consumption per portion.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {recipeDraftRows.map((row, idx) => {
                    const selectedIng = ingredientsById.get(row.ingredientId);
                    const unit = selectedIng?.baseUnit ?? 'unit';
                    return (
                      <div
                        key={`${idx}-${row.ingredientId}`}
                        className="rounded-xl border border-[#E5E7EB] bg-white p-3"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={row.ingredientId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setRecipeDraftRows((prev) =>
                                prev.map((r, rIdx) => (rIdx === idx ? {...r, ingredientId: nextId} : r)),
                              );
                            }}
                            className="h-10 min-w-[180px] flex-1 rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-xs font-medium text-[#202124] focus:border-[#E85D35] focus:outline-none"
                          >
                            {(ingredientsQuery.data ?? []).map((ing) => (
                              <option key={ing.id} value={ing.id}>
                                {ing.name} ({ing.baseUnit})
                              </option>
                            ))}
                          </select>

                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              step="0.001"
                              min="0.001"
                              required
                              value={row.quantityText}
                              onChange={(e) => {
                                const val = e.target.value;
                                setRecipeDraftRows((prev) =>
                                  prev.map((r, rIdx) => (rIdx === idx ? {...r, quantityText: val} : r)),
                                );
                              }}
                              className="h-10 w-24 rounded-lg border border-[#D1D5DB] px-2.5 text-right font-mono text-xs font-semibold text-[#202124] focus:border-[#E85D35] focus:outline-none"
                            />
                            <span className="w-10 text-xs font-medium text-[#737780]">{unit}</span>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setRecipeDraftRows((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                            }
                            aria-label="Remove ingredient row"
                            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#737780] hover:border-[#F5C3B3] hover:bg-[#FFF4F0] hover:text-[#B84220]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        {selectedIng && outlets.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#737780]">
                            {outlets.map((o) => {
                              const onHand = selectedIng.outletBalances[o.id] ?? 0;
                              const queued = selectedIng.outletQueued?.[o.id] ?? 0;
                              const free = Math.max(0, onHand - queued);
                              const qtyNum = Number(row.quantityText) || 0;
                              const portions = qtyNum > 0 ? Math.floor(free / qtyNum) : 0;
                              return (
                                <span key={o.id}>
                                  {o.name}: <strong className="text-[#202124]">{free}{unit}</strong> free ({portions} portions)
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                onClick={handleAddRecipeRow}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-dashed border-[#D1D5DB] px-3.5 text-xs font-semibold text-[#202124] hover:border-[#E85D35] hover:text-[#E85D35]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Ingredient
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#ECEEF2] px-5 py-3.5">
              <button
                type="button"
                disabled={isSavingRecipe}
                onClick={() => setRecipeModalItem(null)}
                className="min-h-[40px] rounded-lg border border-[#D1D5DB] px-4 text-xs font-medium text-[#202124] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingRecipe}
                className="min-h-[40px] rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white hover:bg-[#D44E28] disabled:opacity-50"
              >
                {isSavingRecipe ? 'Saving Recipe...' : 'Save Recipe'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
