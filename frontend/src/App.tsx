import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {QueryClient, QueryClientProvider, useQuery, useQueryClient} from '@tanstack/react-query';
import {MotionConfig} from 'motion/react';
import {ToastContainer} from './components/ui/StateViews';
import {LoginScreen} from './features/auth/components/LoginScreen';
import {SuperAdminHub} from './features/auth/components/SuperAdminHub';
import {DashboardScreen} from './features/dashboard/components/DashboardScreen';
import {FloorScreen} from './features/floor/components/FloorScreen';
import {
  useCreateTakeawayMutation,
  useFloorNotifications,
  useFloors,
  useFloorTables,
  useOutlets,
  useRequestBillMutation,
  useStartOrderMutation,
} from './features/floor/hooks/useFloorData';
import type {
  FloorNotification,
  FloorTable,
  NavSection,
  StatePreviewOverride,
  TableShape,
  TakeawayOrderResult,
} from './features/floor/types/floor.types';
import {InventoryScreen} from './features/inventory/components/InventoryScreen';
import {KitchenKdsScreen} from './features/kitchen/components/KitchenKdsScreen';
import {MenuAdminScreen} from './features/menu/components/MenuAdminScreen';
import {liveApi} from './features/operations/services/live-api';
import {ROLE_PERMISSIONS, type StaffUser} from './features/operations/types/operations.types';
import {OrdersPosScreen} from './features/orders/components/OrdersPosScreen';
import {useToast} from './hooks/useToast';
import {AppShell} from './layouts/AppShell';
import {ApiError, apiClient} from './services/api-client';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: (failureCount, error) =>
        failureCount < 1 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
  },
});

function DineOSWorkspace() {
  const qc = useQueryClient();
  const {toasts, showToast, dismissToast} = useToast();

  const [storeRevision, setStoreRevision] = useState(0);
  const [isCheckingSession, setIsCheckingSession] = useState<boolean>(() =>
    Boolean(apiClient.getAuthToken()),
  );
  const [currentUser, setCurrentUser] = useState<StaffUser | null>(null);
  const [showSuperAdminHub, setShowSuperAdminHub] = useState(false);
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [statePreview, setStatePreview] = useState<StatePreviewOverride>('none');

  const [selectedOutletId, setSelectedOutletId] = useState<string>('');
  const [selectedFloorId, setSelectedFloorId] = useState<string>('');
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [focusedOrderId, setFocusedOrderId] = useState<string | null>(null);
  const [orderOpenIntent, setOrderOpenIntent] = useState<'view' | 'add' | 'bill'>('view');
  const [inventoryScopeRequest, setInventoryScopeRequest] = useState<{
    scope: 'ALL' | string;
    nonce: number;
  } | null>(null);
  const [recentTakeaways, setRecentTakeaways] = useState<TakeawayOrderResult[]>([]);
  const floorBulkBusyRef = useRef(false);
  const hasActiveSessionRef = useRef(false);
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  const handleStoreMutated = useCallback(() => {
    setStoreRevision((r) => r + 1);
    void qc.invalidateQueries({refetchType: 'active'});
  }, [qc]);

  const routeUserIntoWorkspace = useCallback(
    (nextUser: StaffUser, preferredOutletIds?: string[]) => {
      hasActiveSessionRef.current = true;
      const nextPerms = ROLE_PERMISSIONS[nextUser.role];
      setCurrentUser(nextUser);
      setSelectedTableId(null);
      setFocusedOrderId(null);
      setOrderOpenIntent('view');
      setStatePreview('none');
      setInventoryScopeRequest(null);

      const candidateOutlets =
        preferredOutletIds && preferredOutletIds.length > 0
          ? preferredOutletIds
          : nextUser.accessibleOutletIds && nextUser.accessibleOutletIds.length > 0
            ? nextUser.accessibleOutletIds
            : nextUser.assignedOutletIds;

      setSelectedOutletId((prev) =>
        prev && candidateOutlets.includes(prev) ? prev : (candidateOutlets[0] ?? ''),
      );
      setSelectedFloorId('');
      setActiveNav(nextPerms.defaultNav);
    },
    [],
  );

  // Restore session from stored JWT cleanly on mount
  useEffect(() => {
    let cancelled = false;

    apiClient.setOnUnauthorized(() => {
      if (cancelled) return;
      const wasSignedIn = hasActiveSessionRef.current;
      hasActiveSessionRef.current = false;
      void qc.cancelQueries();
      qc.clear();
      setCurrentUser(null);
      setShowSuperAdminHub(false);
      setSelectedOutletId('');
      setSelectedFloorId('');
      setSelectedTableId(null);
      setFocusedOrderId(null);
      setOrderOpenIntent('view');
      setRecentTakeaways([]);
      setStatePreview('none');
      setInventoryScopeRequest(null);
      if (wasSignedIn) {
        showToastRef.current({
          title: 'Session ended',
          description: 'Your account was deactivated, modified, or signed out. Sign in again.',
          tone: 'warning',
        });
      }
    });

    const token = apiClient.getAuthToken();
    if (!token) {
      setIsCheckingSession(false);
      return () => {
        cancelled = true;
      };
    }

    liveApi
      .me()
      .then(({user, outlets}) => {
        if (cancelled) return;
        routeUserIntoWorkspace(
          user,
          outlets.map((o) => o.id),
        );
        setShowSuperAdminHub(user.role === 'SUPER_ADMIN');
      })
      .catch(() => {
        if (cancelled) return;
        apiClient.setAuthToken(null);
        setCurrentUser(null);
      })
      .finally(() => {
        if (!cancelled) setIsCheckingSession(false);
      });

    return () => {
      cancelled = true;
      apiClient.setOnUnauthorized(null);
    };
  }, [qc, routeUserIntoWorkspace]);

  const permissions = currentUser ? ROLE_PERMISSIONS[currentUser.role] : ROLE_PERMISSIONS.OUTLET_STAFF;

  // Outlets Query (fetched once authenticated and not in Super Admin hub)
  const workspaceActive = Boolean(currentUser && !showSuperAdminHub);
  const outletsQuery = useOutlets(workspaceActive);

  // Live session heartbeat: detects account deactivation (401 auto-logout), role edits, or outlet reassignments
  const sessionSyncQuery = useQuery({
    queryKey: ['auth-session-sync', currentUser?.id],
    queryFn: () => liveApi.me(),
    enabled: workspaceActive,
    staleTime: 8_000,
    refetchInterval: 10_000,
  });

  useEffect(() => {
    const syncedUser = sessionSyncQuery.data?.user;
    if (!syncedUser || !currentUser || syncedUser.id !== currentUser.id) return;
    const prevKey = `${currentUser.role}|${currentUser.accessibleOutletIds?.join(',') ?? ''}`;
    const nextKey = `${syncedUser.role}|${syncedUser.accessibleOutletIds?.join(',') ?? ''}`;
    if (prevKey !== nextKey) {
      routeUserIntoWorkspace(
        syncedUser,
        (sessionSyncQuery.data?.outlets ?? []).map((o) => o.id),
      );
      showToastRef.current({
        title: 'Account permissions updated',
        description: 'Synced your assigned outlets and workspace access.',
        tone: 'info',
      });
    }
  }, [sessionSyncQuery.data, currentUser, routeUserIntoWorkspace]);
  const allOutlets = outletsQuery.data ?? [];

  const accessibleOutlets = useMemo(() => {
    if (!currentUser) return [];
    if (permissions.canSwitchOutlet) return allOutlets;
    const allowed = new Set(
      currentUser.accessibleOutletIds?.length
        ? currentUser.accessibleOutletIds
        : currentUser.assignedOutletIds,
    );
    return allOutlets.filter((o) => allowed.has(o.id));
  }, [allOutlets, currentUser, permissions.canSwitchOutlet]);

  const activeOutlet = useMemo(
    () =>
      accessibleOutlets.find((o) => o.id === selectedOutletId) ??
      accessibleOutlets[0] ??
      allOutlets[0] ??
      null,
    [accessibleOutlets, allOutlets, selectedOutletId],
  );

  useEffect(() => {
    if (
      accessibleOutlets.length > 0 &&
      !accessibleOutlets.some((o) => o.id === selectedOutletId)
    ) {
      setSelectedOutletId(accessibleOutlets[0].id);
      setSelectedFloorId('');
      setSelectedTableId(null);
    }
  }, [accessibleOutlets, selectedOutletId]);

  const effectiveOutletId = activeOutlet?.id ?? '';
  const queryOutletId = workspaceActive ? effectiveOutletId : '';

  const floorsQuery = useFloors(queryOutletId);
  const floors = floorsQuery.data ?? [];

  useEffect(() => {
    if (floors.length > 0 && !floors.some((f) => f.id === selectedFloorId)) {
      setSelectedFloorId(floors[0].id);
    }
  }, [floors, selectedFloorId]);

  const effectiveFloorId =
    floors.find((f) => f.id === selectedFloorId)?.id ?? floors[0]?.id ?? '';

  const isAdminLayoutMode = permissions.canManageTables && !permissions.canOperatePos;
  const tablesQuery = useFloorTables(
    queryOutletId,
    workspaceActive ? effectiveFloorId : '',
    isAdminLayoutMode ? false : 10_000,
  );
  const notificationsQuery = useFloorNotifications(queryOutletId, permissions.canOperatePos);

  // Role-specific live notification sources
  const adminLowStockQuery = useQuery({
    queryKey: ['admin-notifications', effectiveOutletId],
    queryFn: async () => {
      const rows = await apiClient.get<any[]>('/api/inventory/low-stock');
      return rows.map((r) => ({
        id: `notif-low-${r.outletId}-${r.ingredientId}`,
        title: `${r.ingredientName} low in ${r.outletName}`,
        detail: `${r.balance} ${r.baseUnit} left (threshold ${r.lowStockThreshold} ${r.baseUnit})`,
        timeAgo: 'Low Stock',
        category: 'inventory' as const,
        outletId: r.outletId,
      }));
    },
    enabled: Boolean(
      workspaceActive &&
        currentUser &&
        (currentUser.role === 'BRAND_ADMIN' || currentUser.role === 'SUPER_ADMIN'),
    ),
    staleTime: 15_000,
    refetchInterval: 15_000,
  });

  // Shares ['kitchen-tickets', effectiveOutletId] cache key with KitchenKdsScreen so zero duplicate polls occur
  const kitchenTicketsNotifQuery = useQuery({
    queryKey: ['kitchen-tickets', effectiveOutletId],
    queryFn: () => liveApi.listKitchenTickets(effectiveOutletId),
    select: (tickets) => liveApi.buildKitchenNotifications(tickets),
    enabled: Boolean(workspaceActive && currentUser && currentUser.role === 'KITCHEN_STAFF' && effectiveOutletId),
    staleTime: 4_000,
    refetchInterval: 5_000,
  });

  // Floor Mutations
  const startOrderMutation = useStartOrderMutation();
  const requestBillMutation = useRequestBillMutation();
  const createTakeawayMutation = useCreateTakeawayMutation();

  const handleAuthenticate = async (email: string, password: string) => {
    try {
      const {user, outlets} = await liveApi.login(email, password);
      await qc.cancelQueries();
      qc.clear();
      setRecentTakeaways([]);
      routeUserIntoWorkspace(
        user,
        outlets.map((o) => o.id),
      );
      setShowSuperAdminHub(user.role === 'SUPER_ADMIN');
      showToast({
        title: `Signed in as ${user.name}`,
        description: user.roleLabel,
        tone: 'info',
      });
      return {ok: true};
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid email or password.',
      };
    }
  };

  const handleImpersonateAccount = async (userId: string) => {
    const {user, outlets} = await liveApi.impersonateUser(userId);
    await qc.cancelQueries();
    qc.clear();
    setRecentTakeaways([]);
    routeUserIntoWorkspace(
      user,
      outlets.map((o) => o.id),
    );
    setShowSuperAdminHub(false);
    showToast({
      title: `Switched to ${user.name}`,
      description:
        user.role === 'SUPER_ADMIN'
          ? 'Returned to Super Admin session'
          : `${user.roleLabel} · Direct testing session`,
      tone: 'info',
    });
  };

  const handleVerifyLockPin = async (pin: string) => {
    try {
      const res = await liveApi.verifyPin(pin);
      return {ok: Boolean(res.verified)};
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Incorrect lock PIN.',
      };
    }
  };

  const handleUpdateLockPin = async (currentPin: string, newPin: string) => {
    try {
      const res = await liveApi.updateLockPin({
        currentPin: currentPin || undefined,
        newPin,
      });
      setCurrentUser((prev) =>
        prev ? {...prev, hasPin: res.hasPin, pinChangedByUser: true} : prev,
      );
      showToast({
        title: 'Lock PIN updated',
        description: 'Use your new 4-digit PIN next time you lock the screen.',
        tone: 'success',
      });
      return {ok: true};
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Could not update lock PIN.',
      };
    }
  };

  const handleLogout = async () => {
    await qc.cancelQueries();
    await liveApi.logout();
    qc.clear();
    setCurrentUser(null);
    setShowSuperAdminHub(false);
    setSelectedOutletId('');
    setSelectedFloorId('');
    setSelectedTableId(null);
    setFocusedOrderId(null);
    setOrderOpenIntent('view');
    setRecentTakeaways([]);
    setStatePreview('none');
    setInventoryScopeRequest(null);
    showToast({
      title: 'Signed out',
      description: 'Sign in to open a workspace.',
      tone: 'info',
    });
  };

  const handleSelectNav = (nav: NavSection) => {
    if (!currentUser) return;
    if (!permissions.allowedNav.includes(nav)) {
      showToast({
        title: 'Access restricted',
        description: `${currentUser.roleLabel} does not have permission for this module.`,
        tone: 'warning',
      });
      return;
    }
    setActiveNav(nav);
    if (nav === 'floor') {
      setFocusedOrderId(null);
    }
  };

  const handleSelectOutlet = (outletId: string) => {
    if (!currentUser) return;
    if (!permissions.canSwitchOutlet) {
      showToast({
        title: 'Outlet access locked',
        description: `${currentUser.name} is restricted strictly to their assigned outlet.`,
        tone: 'warning',
      });
      return;
    }
    setSelectedOutletId(outletId);
    setSelectedFloorId('');
    setSelectedTableId(null);
    setFocusedOrderId(null);
    const chosen = allOutlets.find((o) => o.id === outletId);
    if (chosen) {
      showToast({
        title: `Switched to ${chosen.name}`,
        description: `${chosen.brandName} · ${chosen.city}`,
        tone: 'info',
      });
    }
  };

  const handleStartOrder = (payload: {tableId: string; guestCount: number; notes?: string}) => {
    if (!effectiveOutletId || !permissions.canOperatePos) return;
    const tableNum = (tablesQuery.data ?? []).find((t) => t.id === payload.tableId)?.tableNumber ?? 'Table';
    startOrderMutation.mutate(
      {
        outletId: effectiveOutletId,
        tableId: payload.tableId,
        guestCount: payload.guestCount,
        notes: payload.notes,
      },
      {
        onSuccess: () => {
          handleStoreMutated();
          showToast({
            title: `${tableNum} opened`,
            description: `${payload.guestCount} ${payload.guestCount === 1 ? 'guest' : 'guests'} seated`,
            tone: 'success',
          });
        },
        onError: (err) => {
          void tablesQuery.refetch();
          showToast({
            title: 'Could not open table',
            description: err instanceof Error ? err.message : 'Unexpected error starting order.',
            tone: 'error',
          });
        },
      },
    );
  };

  const handleRequestBill = (payload: {tableId: string; orderId: string}) => {
    if (!effectiveOutletId || !permissions.canOperatePos) return;
    const tableNum = (tablesQuery.data ?? []).find((t) => t.id === payload.tableId)?.tableNumber ?? 'Table';
    requestBillMutation.mutate(
      {
        outletId: effectiveOutletId,
        tableId: payload.tableId,
        orderId: payload.orderId,
      },
      {
        onSuccess: () => {
          handleStoreMutated();
          showToast({
            title: `Bill generated for ${tableNum}`,
            description: 'Table moved to Billing Pending.',
            tone: 'warning',
          });
        },
        onError: (err) => {
          showToast({
            title: 'Could not request bill',
            description: err instanceof Error ? err.message : 'Unexpected billing state error.',
            tone: 'error',
          });
        },
      },
    );
  };

  const handleCreateTakeaway = async (payload: {
    customerLabel: string;
    phone?: string;
    notes?: string;
  }): Promise<boolean> => {
    if (!permissions.canOperatePos) return false;
    if (!effectiveOutletId) {
      showToast({
        title: 'No outlet selected',
        description: 'Select an outlet first.',
        tone: 'error',
      });
      return false;
    }

    try {
      const result = await createTakeawayMutation.mutateAsync({
        outletId: effectiveOutletId,
        customerLabel: payload.customerLabel,
        phone: payload.phone,
        notes: payload.notes,
      });
      setRecentTakeaways((prev) => [result, ...prev]);
      handleStoreMutated();
      setFocusedOrderId(result.id);
      setOrderOpenIntent('add');
      setActiveNav('orders');
      showToast({
        title: `Takeaway ${result.orderNumber} opened in POS`,
        description: `Add dishes for ${result.customerLabel} and send to kitchen.`,
        tone: 'success',
      });
      return true;
    } catch (err) {
      showToast({
        title: 'Could not create takeaway',
        description: err instanceof Error ? err.message : 'Takeaway API request failed.',
        tone: 'error',
      });
      return false;
    }
  };

  const handleNotificationSelect = (notice: FloorNotification) => {
    if (notice.category === 'inventory' && permissions.canManageInventory) {
      if (notice.outletId && permissions.canSwitchOutlet) {
        setSelectedOutletId(notice.outletId);
      }
      setInventoryScopeRequest({scope: notice.outletId ?? 'ALL', nonce: Date.now()});
      setActiveNav('inventory');
      return;
    }
    if (permissions.canOperatePos && permissions.allowedNav.includes('floor')) {
      setActiveNav('floor');
      if (notice.floorId) setSelectedFloorId(notice.floorId);
      if (notice.tableId) setSelectedTableId(notice.tableId);
    } else if (permissions.canOperateKds && permissions.allowedNav.includes('kitchen')) {
      setActiveNav('kitchen');
    }
  };

  const handleContinueOrder = (table: FloorTable, intent: 'view' | 'add' | 'bill' = 'view') => {
    if (!permissions.canOperatePos) return;
    setFocusedOrderId(table.activeOrder?.id ?? null);
    setOrderOpenIntent(intent);
    setActiveNav('orders');
  };

  // --- ADMIN FLOOR & TABLE LAYOUT LIVE MUTATIONS ---
  const handleUpdateTableLayout = async (payload: {
    tableId: string;
    tableNumber: string;
    capacity: number;
    shape: TableShape;
  }) => {
    if (!effectiveOutletId || !permissions.canManageTables) return;
    try {
      const updated = await liveApi.updateTable(payload.tableId, {
        tableNumber: payload.tableNumber,
        seatingCapacity: payload.capacity,
        shape: payload.shape,
      });
      handleStoreMutated();
      showToast({
        title: `Table ${updated.tableNumber} updated`,
        description: `Seating capacity set to ${updated.capacity} seats.`,
        tone: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Could not update table',
        description: err instanceof Error ? err.message : 'Unable to save layout changes.',
        tone: 'error',
      });
    }
  };

  const handleMoveTablePosition = async (payload: {tableId: string; x: number; y: number}) => {
    if (!effectiveOutletId || !permissions.canManageTables) return;
    // Optimistically update table coordinates in React Query cache for zero snap-back flicker
    qc.setQueriesData<FloorTable[]>(
      {queryKey: ['tables', effectiveOutletId]},
      (old) =>
        Array.isArray(old)
          ? old.map((t) => (t.id === payload.tableId ? {...t, x: payload.x, y: payload.y} : t))
          : old,
    );
    try {
      await liveApi.updateTable(payload.tableId, {
        posX: payload.x,
        posY: payload.y,
      });
      handleStoreMutated();
    } catch (err) {
      void tablesQuery.refetch();
      showToast({
        title: 'Could not move table',
        description: err instanceof Error ? err.message : 'Unable to save table position.',
        tone: 'error',
      });
    }
  };

  const handleSetFloorTableCount = async (payload: {floorId: string; targetCount: number}) => {
    if (!effectiveOutletId || !permissions.canManageTables || floorBulkBusyRef.current) return;
    const floor = floors.find((f) => f.id === payload.floorId);
    const floorName = floor?.name ?? 'Main Dining';
    const currentTables = tablesQuery.data ?? [];
    const currentCount = currentTables.length;
    if (payload.targetCount === currentCount || payload.targetCount < 1) return;

    floorBulkBusyRef.current = true;
    try {
      if (payload.targetCount > currentCount) {
        const existingNums = new Set(currentTables.map((t) => t.tableNumber.trim().toUpperCase()));
        let maxSeq = 0;
        for (const t of currentTables) {
          const match = /^T(\d+)$/i.exec(t.tableNumber.trim());
          if (match) maxSeq = Math.max(maxSeq, Number(match[1]));
        }
        let seq = Math.max(maxSeq + 1, 1);
        const needed = payload.targetCount - currentCount;
        for (let i = 0; i < needed; i += 1) {
          let label = `T${String(seq).padStart(2, '0')}`;
          while (existingNums.has(label)) {
            seq += 1;
            label = `T${String(seq).padStart(2, '0')}`;
          }
          existingNums.add(label);
          await liveApi.createTable(effectiveOutletId, {
            tableNumber: label,
            floorName,
            seatingCapacity: 4,
            shape: 'square',
          });
        }
      } else {
        const toRemoveCount = currentCount - payload.targetCount;
        const removable = [...currentTables]
          .reverse()
          .filter((t) => t.derivedStatus === 'AVAILABLE')
          .slice(0, toRemoveCount);
        if (removable.length < toRemoveCount) {
          throw new Error('Cannot remove occupied tables. Wait until orders are closed.');
        }
        for (const tbl of removable) {
          await liveApi.deleteTable(tbl.id);
        }
      }

      handleStoreMutated();
      setSelectedTableId(null);
      showToast({
        title: `Floor updated to ${payload.targetCount} tables`,
        description: 'Table layout and total seating capacity saved.',
        tone: 'success',
      });
    } catch (err) {
      handleStoreMutated();
      showToast({
        title: 'Could not change table count',
        description: err instanceof Error ? err.message : 'Unable to adjust number of tables.',
        tone: 'error',
      });
    } finally {
      floorBulkBusyRef.current = false;
    }
  };

  const handleAddTableToFloor = async (payload: {
    floorId: string;
    tableNumber: string;
    capacity: number;
    shape: TableShape;
  }): Promise<boolean> => {
    if (!effectiveOutletId || !permissions.canManageTables) return false;
    const floorName = floors.find((f) => f.id === payload.floorId)?.name ?? 'Main Dining';
    try {
      const created = await liveApi.createTable(effectiveOutletId, {
        tableNumber: payload.tableNumber,
        floorName,
        seatingCapacity: payload.capacity,
        shape: payload.shape,
      });
      handleStoreMutated();
      setSelectedTableId(created.id);
      showToast({
        title: `Table ${created.tableNumber} added`,
        description: `${created.capacity} seats added to floor layout.`,
        tone: 'success',
      });
      return true;
    } catch (err) {
      showToast({
        title: 'Could not add table',
        description: err instanceof Error ? err.message : 'Unable to create table.',
        tone: 'error',
      });
      return false;
    }
  };

  const handleRemoveTableFromFloor = async (tableId: string) => {
    if (!effectiveOutletId || !permissions.canManageTables) return;
    try {
      await liveApi.deleteTable(tableId);
      handleStoreMutated();
      setSelectedTableId(null);
      showToast({
        title: 'Table removed',
        description: 'Floor layout and seating capacity updated.',
        tone: 'info',
      });
    } catch (err) {
      showToast({
        title: 'Cannot remove table',
        description: err instanceof Error ? err.message : 'Table is currently occupied.',
        tone: 'error',
      });
    }
  };

  const handleAddFloorToOutlet = async (payload: {name: string; initialTables: number}) => {
    if (!effectiveOutletId || !permissions.canManageTables) return;
    try {
      const cleanNewFloorName = payload.name.trim();
      const matchingExistingFloor = floors.find(
        (f) => f.name.trim().toLowerCase() === cleanNewFloorName.toLowerCase(),
      );
      const sameFloorTables = matchingExistingFloor
        ? (await liveApi.listAllOutletTables(effectiveOutletId)).filter(
            (t) => t.floorId === matchingExistingFloor.id,
          )
        : [];
      const existingNums = new Set(sameFloorTables.map((t) => t.tableNumber.trim().toUpperCase()));
      let maxSeq = 0;
      for (const t of sameFloorTables) {
        const match = /^T(\d+)$/i.exec(t.tableNumber.trim());
        if (match) maxSeq = Math.max(maxSeq, Number(match[1]));
      }
      let seq = Math.max(maxSeq + 1, 1);
      const count = Math.max(1, payload.initialTables || 2);
      let firstCreatedFloorId = '';

      for (let i = 0; i < count; i += 1) {
        let label = `T${String(seq).padStart(2, '0')}`;
        while (existingNums.has(label)) {
          seq += 1;
          label = `T${String(seq).padStart(2, '0')}`;
        }
        existingNums.add(label);
        const created = await liveApi.createTable(effectiveOutletId, {
          tableNumber: label,
          floorName: cleanNewFloorName,
          seatingCapacity: 4,
          shape: 'square',
        });
        if (!firstCreatedFloorId) firstCreatedFloorId = created.floorId;
      }

      handleStoreMutated();
      if (firstCreatedFloorId) setSelectedFloorId(firstCreatedFloorId);
      setSelectedTableId(null);
      showToast({
        title: `Added floor "${payload.name.trim()}"`,
        description: `Created with ${count} tables in ${activeOutlet?.name ?? 'outlet'}.`,
        tone: 'success',
      });
    } catch (err) {
      handleStoreMutated();
      showToast({
        title: 'Could not add floor',
        description: err instanceof Error ? err.message : 'Unable to create floor.',
        tone: 'error',
      });
    }
  };

  const handleRenameFloor = async (payload: {floorId: string; name: string}) => {
    if (!effectiveOutletId || !permissions.canManageTables) return;
    try {
      const updated = await liveApi.renameFloor(effectiveOutletId, payload.floorId, payload.name);
      handleStoreMutated();
      setSelectedFloorId(updated.id);
      showToast({
        title: `Floor renamed to "${updated.name}"`,
        description: 'Updated across layout and staff floor views.',
        tone: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Could not rename floor',
        description: err instanceof Error ? err.message : 'Unable to rename floor.',
        tone: 'error',
      });
    }
  };

  const handleRemoveFloorFromOutlet = async (floorId: string) => {
    if (!effectiveOutletId || !permissions.canManageTables) return;
    try {
      await liveApi.deleteFloor(effectiveOutletId, floorId);
      handleStoreMutated();
      const remaining = floors.filter((f) => f.id !== floorId);
      setSelectedFloorId(remaining[0]?.id ?? '');
      setSelectedTableId(null);
      showToast({
        title: 'Floor removed',
        description: 'Outlet floor list and seating capacity updated.',
        tone: 'info',
      });
    } catch (err) {
      showToast({
        title: 'Cannot remove floor',
        description: err instanceof Error ? err.message : 'Floor has active tables.',
        tone: 'error',
      });
    }
  };

  const combinedError =
    (outletsQuery.error as Error | null) ??
    (floorsQuery.error as Error | null) ??
    (tablesQuery.error as Error | null);

  const isLoadingFloor =
    outletsQuery.isLoading || floorsQuery.isLoading || tablesQuery.isLoading;

  const isFetchingFloor =
    outletsQuery.isFetching || floorsQuery.isFetching || tablesQuery.isFetching;

  const handleRetryFloor = () => {
    void outletsQuery.refetch();
    void floorsQuery.refetch();
    void tablesQuery.refetch();
    void notificationsQuery.refetch();
  };

  const outletTakeaways = useMemo(
    () => recentTakeaways.filter((tw) => tw.outletId === effectiveOutletId),
    [recentTakeaways, effectiveOutletId],
  );

  const effectiveNav: NavSection = permissions.allowedNav.includes(activeNav)
    ? activeNav
    : permissions.defaultNav;

  const roleNotifications = useMemo<FloorNotification[]>(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'BRAND_ADMIN' || currentUser.role === 'SUPER_ADMIN') {
      return adminLowStockQuery.data ?? [];
    }
    if (currentUser.role === 'KITCHEN_STAFF') {
      return kitchenTicketsNotifQuery.data ?? [];
    }
    return notificationsQuery.data ?? [];
  }, [
    currentUser,
    adminLowStockQuery.data,
    kitchenTicketsNotifQuery.data,
    notificationsQuery.data,
  ]);

  if (isCheckingSession) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-[#F5F6F8] text-xs font-medium text-[#737780]">
        Restoring DineOS session...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <LoginScreen onAuthenticate={handleAuthenticate} />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const isSuperAdminCapable =
    currentUser.role === 'SUPER_ADMIN' || Boolean(currentUser.superAdminSession);

  if (showSuperAdminHub && isSuperAdminCapable) {
    return (
      <>
        <SuperAdminHub
          currentUser={currentUser}
          onSelectAccount={handleImpersonateAccount}
          onContinueAsAdmin={() => setShowSuperAdminHub(false)}
          onLogout={handleLogout}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <>
      <AppShell
        activeNav={effectiveNav}
        onSelectNav={handleSelectNav}
        outlets={accessibleOutlets}
        selectedOutlet={activeOutlet}
        onSelectOutlet={handleSelectOutlet}
        staff={currentUser}
        notifications={roleNotifications}
        onNotificationSelect={handleNotificationSelect}
        onVerifyLockPin={handleVerifyLockPin}
        onUpdateLockPin={handleUpdateLockPin}
        onOpenRoleSwitcher={isSuperAdminCapable ? () => setShowSuperAdminHub(true) : undefined}
        onLogout={handleLogout}
      >
        {effectiveNav === 'floor' && (
          <FloorScreen
            outlet={activeOutlet}
            outlets={accessibleOutlets}
            onSelectOutlet={handleSelectOutlet}
            floors={floors}
            selectedFloorId={effectiveFloorId}
            onSelectFloor={setSelectedFloorId}
            tables={tablesQuery.data ?? []}
            isLoading={isLoadingFloor}
            isFetching={isFetchingFloor}
            error={combinedError}
            onRetry={handleRetryFloor}
            selectedTableId={selectedTableId}
            onSelectTable={setSelectedTableId}
            dataSourceMode="live"
            onSwitchToDemoMode={() => undefined}
            statePreview={statePreview}
            onClearStatePreview={() => setStatePreview('none')}
            isLayoutAdminMode={permissions.canManageTables && !permissions.canOperatePos}
            onAddFloor={handleAddFloorToOutlet}
            onRenameFloor={handleRenameFloor}
            onRemoveFloor={handleRemoveFloorFromOutlet}
            onUpdateTableLayout={handleUpdateTableLayout}
            onMoveTable={handleMoveTablePosition}
            onAddTable={handleAddTableToFloor}
            onRemoveTable={handleRemoveTableFromFloor}
            onSetFloorTableCount={handleSetFloorTableCount}
            isStartingOrder={startOrderMutation.isPending}
            isRequestingBill={requestBillMutation.isPending}
            isCreatingTakeaway={createTakeawayMutation.isPending}
            recentTakeaways={outletTakeaways}
            onStartOrder={handleStartOrder}
            onRequestBill={handleRequestBill}
            onCreateTakeaway={handleCreateTakeaway}
            onContinueOrder={handleContinueOrder}
          />
        )}

        {effectiveNav === 'orders' && permissions.canOperatePos && effectiveOutletId && (
          <OrdersPosScreen
            key={`${effectiveOutletId}-${focusedOrderId ?? 'default'}`}
            outletId={effectiveOutletId}
            outletName={activeOutlet?.name ?? 'Outlet'}
            currentUser={currentUser}
            initialOrderId={focusedOrderId}
            initialIntent={orderOpenIntent}
            revision={storeRevision}
            onMutated={handleStoreMutated}
            onNotify={showToast}
            onReturnToFloor={() => {
              setFocusedOrderId(null);
              setOrderOpenIntent('view');
              setActiveNav('floor');
            }}
          />
        )}

        {effectiveNav === 'kitchen' && permissions.canOperateKds && effectiveOutletId && (
          <KitchenKdsScreen
            outletId={effectiveOutletId}
            outletName={activeOutlet?.name ?? 'Outlet'}
            currentUser={currentUser}
            revision={storeRevision}
            onMutated={handleStoreMutated}
            onNotify={showToast}
          />
        )}

        {effectiveNav === 'menu' && permissions.canManageMenu && (
          <MenuAdminScreen
            outlets={allOutlets}
            activeOutletId={effectiveOutletId}
            revision={storeRevision}
            onMutated={handleStoreMutated}
            onNotify={showToast}
          />
        )}

        {effectiveNav === 'inventory' && permissions.canManageInventory && effectiveOutletId && (
          <InventoryScreen
            outletId={effectiveOutletId}
            outletName={activeOutlet?.name ?? 'Outlet'}
            outlets={accessibleOutlets}
            requestedScope={inventoryScopeRequest}
            onSelectOutlet={handleSelectOutlet}
            currentUser={currentUser}
            revision={storeRevision}
            onMutated={handleStoreMutated}
            onNotify={showToast}
          />
        )}

        {effectiveNav === 'dashboard' && permissions.canManageStaff && (
          <DashboardScreen
            outlets={allOutlets}
            activeOutletId={effectiveOutletId}
            currentUser={currentUser}
            revision={storeRevision}
            onMutated={handleStoreMutated}
            onJumpToInventory={(targetOutletId) => {
              if (targetOutletId) {
                setSelectedOutletId(targetOutletId);
              }
              setInventoryScopeRequest({scope: targetOutletId ?? 'ALL', nonce: Date.now()});
              setActiveNav('inventory');
            }}
            onJumpToFloor={(targetOutletId, targetFloorId) => {
              setSelectedOutletId(targetOutletId);
              setSelectedFloorId(targetFloorId);
              setSelectedTableId(null);
              setActiveNav('floor');
            }}
            onNotify={showToast}
          />
        )}
      </AppShell>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
        <DineOSWorkspace />
      </QueryClientProvider>
    </MotionConfig>
  );
}
