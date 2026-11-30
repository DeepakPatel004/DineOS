import {useCallback, useEffect, useMemo, useState} from 'react';
import {QueryClient, QueryClientProvider, useQueryClient} from '@tanstack/react-query';
import {ToastContainer} from './components/ui/StateViews';
import {LoginScreen} from './features/auth/components/LoginScreen';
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
  DataSourceMode,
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
import {operationsStore} from './features/operations/services/operations.store';
import {ROLE_PERMISSIONS, type StaffUser} from './features/operations/types/operations.types';
import {OrdersPosScreen} from './features/orders/components/OrdersPosScreen';
import {useToast} from './hooks/useToast';
import {AppShell} from './layouts/AppShell';
import {apiClient} from './services/api-client';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const INITIAL_DATA_MODE: DataSourceMode =
  (import.meta.env.VITE_DEFAULT_DATA_MODE as string | undefined) === 'live' && apiClient.isConfigured()
    ? 'live'
    : 'demo';

function DineOSWorkspace() {
  const qc = useQueryClient();
  const {toasts, showToast, dismissToast} = useToast();

  const [storeRevision, setStoreRevision] = useState(0);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string>('user-admin-1');
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [dataSourceMode, setDataSourceMode] = useState<DataSourceMode>(INITIAL_DATA_MODE);
  const [statePreview, setStatePreview] = useState<StatePreviewOverride>('none');

  const [selectedOutletId, setSelectedOutletId] = useState<string>('outlet-chd');
  const [selectedFloorId, setSelectedFloorId] = useState<string>('');
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [focusedOrderId, setFocusedOrderId] = useState<string | null>(null);
  const [recentTakeaways, setRecentTakeaways] = useState<TakeawayOrderResult[]>([]);

  const handleStoreMutated = useCallback(() => {
    setStoreRevision((r) => r + 1);
    void qc.invalidateQueries();
  }, [qc]);

  const staffList = useMemo<StaffUser[]>(
    () => [...operationsStore.staff],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [storeRevision],
  );

  const currentUser = useMemo<StaffUser>(
    () => staffList.find((u) => u.id === currentUserId) ?? staffList[0],
    [staffList, currentUserId],
  );

  const permissions = ROLE_PERMISSIONS[currentUser.role];

  // Queries
  const outletsQuery = useOutlets(dataSourceMode);
  const allOutlets = outletsQuery.data ?? [];

  // Scope visible outlets strictly to assignedOutletIds for non-admin staff
  const accessibleOutlets = useMemo(() => {
    if (permissions.canSwitchOutlet) return allOutlets;
    return allOutlets.filter((o) => currentUser.assignedOutletIds.includes(o.id));
  }, [allOutlets, currentUser.assignedOutletIds, permissions.canSwitchOutlet]);

  const activeOutlet = useMemo(
    () =>
      accessibleOutlets.find((o) => o.id === selectedOutletId) ??
      accessibleOutlets[0] ??
      allOutlets[0] ??
      null,
    [accessibleOutlets, allOutlets, selectedOutletId],
  );

  // Sync outlet ID when outlets or role change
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

  const effectiveOutletId = activeOutlet?.id ?? (dataSourceMode === 'demo' ? selectedOutletId : '');

  const floorsQuery = useFloors(effectiveOutletId, dataSourceMode);
  const floors = floorsQuery.data ?? [];

  // Keep selected floor valid for active outlet
  useEffect(() => {
    if (floors.length > 0 && !floors.some((f) => f.id === selectedFloorId)) {
      setSelectedFloorId(floors[0].id);
    }
  }, [floors, selectedFloorId]);

  const effectiveFloorId =
    floors.find((f) => f.id === selectedFloorId)?.id ?? floors[0]?.id ?? '';

  const tablesQuery = useFloorTables(effectiveOutletId, effectiveFloorId, dataSourceMode);
  const notificationsQuery = useFloorNotifications(effectiveOutletId, dataSourceMode);

  // Mutations
  const startOrderMutation = useStartOrderMutation(dataSourceMode);
  const requestBillMutation = useRequestBillMutation(dataSourceMode);
  const createTakeawayMutation = useCreateTakeawayMutation(dataSourceMode);

  const handleSelectNav = (nav: NavSection) => {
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
        title: `Switched to ${chosen.city}`,
        description: `${chosen.brandName} · ${chosen.name}`,
        tone: 'info',
      });
    }
  };

  const routeUserIntoWorkspace = (nextUser: StaffUser, forceDefaultNav: boolean) => {
    const nextPerms = ROLE_PERMISSIONS[nextUser.role];
    const roleChanged = nextUser.role !== currentUser.role;

    setCurrentUserId(nextUser.id);
    setSelectedTableId(null);
    setFocusedOrderId(null);

    // Enforce strict outlet boundary on login / role switch
    if (!nextUser.assignedOutletIds.includes(selectedOutletId)) {
      setSelectedOutletId(nextUser.assignedOutletIds[0] ?? 'outlet-chd');
      setSelectedFloorId('');
    }

    // Route directly to the role's primary workspace screen on login or role switch
    if (forceDefaultNav || roleChanged || !nextPerms.allowedNav.includes(activeNav)) {
      setActiveNav(nextPerms.defaultNav);
    }

    showToast({
      title: `Signed in as ${nextUser.name}`,
      description: nextUser.roleLabel,
      tone: 'info',
    });
  };

  const handleAuthenticate = (email: string, password: string) => {
    const result = operationsStore.authenticate(email, password);
    if (!result.ok || !result.user) {
      return {ok: false, error: result.error};
    }
    routeUserIntoWorkspace(result.user, true);
    setIsAuthenticated(true);
    return {ok: true};
  };

  const handleQuickSignIn = (userId: string) => {
    const nextUser = operationsStore.staff.find((u) => u.id === userId && u.isActive);
    if (!nextUser) return;
    routeUserIntoWorkspace(nextUser, true);
    setIsAuthenticated(true);
  };

  const handleUpdateLockPin = (currentPin: string, newPin: string) => {
    try {
      operationsStore.updateStaffLockPin({
        userId: currentUser.id,
        currentPin,
        newPin,
      });
      handleStoreMutated();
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

  const handleLogout = () => {
    setIsAuthenticated(false);
    setSelectedTableId(null);
    setFocusedOrderId(null);
    showToast({
      title: 'Signed out',
      description: 'Sign in to open a workspace.',
      tone: 'info',
    });
  };

  const handleChangeDataSourceMode = (mode: DataSourceMode) => {
    setDataSourceMode(mode);
    setStatePreview('none');
    setSelectedTableId(null);
  };

  const handleStartOrder = (payload: {tableId: string; guestCount: number; notes?: string}) => {
    if (!effectiveOutletId || !permissions.canOperatePos) return;
    startOrderMutation.mutate(
      {
        outletId: effectiveOutletId,
        tableId: payload.tableId,
        guestCount: payload.guestCount,
        notes: payload.notes,
      },
      {
        onSuccess: (updatedTable) => {
          handleStoreMutated();
          showToast({
            title: `Table ${updatedTable.tableNumber} opened`,
            description: `${updatedTable.activeOrder?.orderNumber ?? 'Draft order'} · ${payload.guestCount} ${payload.guestCount === 1 ? 'guest' : 'guests'} seated`,
            tone: 'success',
          });
        },
        onError: (err) => {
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
    requestBillMutation.mutate(
      {
        outletId: effectiveOutletId,
        tableId: payload.tableId,
        orderId: payload.orderId,
      },
      {
        onSuccess: (updatedTable) => {
          handleStoreMutated();
          showToast({
            title: `Bill requested for ${updatedTable.tableNumber}`,
            description: `${updatedTable.activeOrder?.orderNumber ?? 'Order'} moved to Billing Pending.`,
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

  const handleCreateTakeaway = (payload: {
    customerLabel: string;
    phone?: string;
    notes?: string;
  }) => {
    if (!permissions.canOperatePos) return;
    if (!effectiveOutletId) {
      showToast({
        title: 'No outlet selected',
        description: 'Select an outlet first.',
        tone: 'error',
      });
      return;
    }

    createTakeawayMutation.mutate(
      {
        outletId: effectiveOutletId,
        customerLabel: payload.customerLabel,
        phone: payload.phone,
        notes: payload.notes,
      },
      {
        onSuccess: (result) => {
          setRecentTakeaways((prev) => [result, ...prev]);
          handleStoreMutated();
          setFocusedOrderId(result.id);
          setActiveNav('orders');
          showToast({
            title: `Takeaway ${result.orderNumber} opened in POS`,
            description: `Add dishes for ${result.customerLabel} and send to kitchen.`,
            tone: 'success',
          });
        },
        onError: (err) => {
          showToast({
            title: 'Could not create takeaway',
            description: err instanceof Error ? err.message : 'Takeaway API request failed.',
            tone: 'error',
          });
        },
      },
    );
  };

  const handleNotificationSelect = (notice: FloorNotification) => {
    if (notice.category === 'inventory' && permissions.canManageInventory) {
      if (notice.outletId && permissions.canSwitchOutlet) {
        setSelectedOutletId(notice.outletId);
      }
      setActiveNav('inventory');
      return;
    }
    if (permissions.canOperatePos && permissions.allowedNav.includes('floor')) {
      setActiveNav('floor');
      if (notice.floorId) {
        setSelectedFloorId(notice.floorId);
      }
      if (notice.tableId) {
        setSelectedTableId(notice.tableId);
      }
    } else if (permissions.canOperateKds && permissions.allowedNav.includes('kitchen')) {
      setActiveNav('kitchen');
    }
  };

  const handleContinueOrder = (table: FloorTable, _intent: 'view' | 'add') => {
    if (!permissions.canOperatePos) return;
    setFocusedOrderId(table.activeOrder?.id ?? null);
    setActiveNav('orders');
  };

  const handleUpdateTableLayout = (payload: {
    tableId: string;
    tableNumber: string;
    capacity: number;
    shape: TableShape;
  }) => {
    if (!effectiveOutletId || !permissions.canManageTables) return;
    try {
      const updated = operationsStore.updateTableCapacity({
        outletId: effectiveOutletId,
        tableId: payload.tableId,
        tableNumber: payload.tableNumber,
        capacity: payload.capacity,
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

  const handleMoveTablePosition = (payload: {tableId: string; x: number; y: number}) => {
    if (!effectiveOutletId || !permissions.canManageTables) return;
    try {
      operationsStore.moveTablePosition({
        outletId: effectiveOutletId,
        tableId: payload.tableId,
        x: payload.x,
        y: payload.y,
      });
      handleStoreMutated();
    } catch (err) {
      showToast({
        title: 'Could not move table',
        description: err instanceof Error ? err.message : 'Unable to save table position.',
        tone: 'error',
      });
    }
  };

  const handleSetFloorTableCount = (payload: {floorId: string; targetCount: number}) => {
    if (!effectiveOutletId || !permissions.canManageTables) return;
    try {
      const nextCount = operationsStore.adjustFloorTableCount({
        outletId: effectiveOutletId,
        floorId: payload.floorId,
        targetCount: payload.targetCount,
      });
      handleStoreMutated();
      setSelectedTableId(null);
      showToast({
        title: `Floor updated to ${nextCount} tables`,
        description: 'Table layout and total seating capacity saved.',
        tone: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Could not change table count',
        description: err instanceof Error ? err.message : 'Unable to adjust number of tables.',
        tone: 'error',
      });
    }
  };

  const handleAddTableToFloor = (payload: {
    floorId: string;
    tableNumber: string;
    capacity: number;
    shape: TableShape;
  }) => {
    if (!effectiveOutletId || !permissions.canManageTables) return;
    try {
      const created = operationsStore.addTableToFloor({
        outletId: effectiveOutletId,
        floorId: payload.floorId,
        tableNumber: payload.tableNumber,
        capacity: payload.capacity,
        shape: payload.shape,
      });
      handleStoreMutated();
      setSelectedTableId(created.id);
      showToast({
        title: `Table ${created.tableNumber} added`,
        description: `${created.capacity} seats added to floor layout.`,
        tone: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Could not add table',
        description: err instanceof Error ? err.message : 'Unable to create table.',
        tone: 'error',
      });
    }
  };

  const handleRemoveTableFromFloor = (tableId: string) => {
    if (!effectiveOutletId || !permissions.canManageTables) return;
    try {
      operationsStore.removeTableFromFloor(effectiveOutletId, tableId);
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

  const handleAddFloorToOutlet = (payload: {name: string; initialTables: number}) => {
    if (!effectiveOutletId || !permissions.canManageTables) return;
    try {
      const created = operationsStore.addFloorToOutlet({
        outletId: effectiveOutletId,
        name: payload.name,
        initialTables: payload.initialTables,
        actorName: currentUser.name,
      });
      handleStoreMutated();
      setSelectedFloorId(created.id);
      setSelectedTableId(null);
      showToast({
        title: `Added floor "${created.name}"`,
        description: `Created with ${payload.initialTables} tables in ${activeOutlet?.name ?? 'outlet'}.`,
        tone: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Could not add floor',
        description: err instanceof Error ? err.message : 'Unable to create floor.',
        tone: 'error',
      });
    }
  };

  const handleRenameFloor = (payload: {floorId: string; name: string}) => {
    if (!effectiveOutletId || !permissions.canManageTables) return;
    try {
      const updated = operationsStore.renameFloor({
        outletId: effectiveOutletId,
        floorId: payload.floorId,
        name: payload.name,
        actorName: currentUser.name,
      });
      handleStoreMutated();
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

  const handleRemoveFloorFromOutlet = (floorId: string) => {
    if (!effectiveOutletId || !permissions.canManageTables) return;
    try {
      operationsStore.removeFloorFromOutlet(effectiveOutletId, floorId, currentUser.name);
      handleStoreMutated();
      const remaining = operationsStore.floors.filter((f) => f.outletId === effectiveOutletId);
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

  // Resolve guaranteed authorized nav section
  const effectiveNav: NavSection = permissions.allowedNav.includes(activeNav)
    ? activeNav
    : permissions.defaultNav;

  const roleNotifications = useMemo<FloorNotification[]>(() => {
    if (currentUser.role === 'BRAND_ADMIN') {
      return operationsStore.getAdminNotifications();
    }
    if (currentUser.role === 'KITCHEN_STAFF') {
      return operationsStore.getKitchenNotifications(effectiveOutletId);
    }
    return notificationsQuery.data ?? [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser.role, effectiveOutletId, notificationsQuery.data, storeRevision]);

  if (!isAuthenticated) {
    return (
      <>
        <LoginScreen
          staffList={staffList}
          onAuthenticate={handleAuthenticate}
          onQuickSignIn={handleQuickSignIn}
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
        onUpdateLockPin={handleUpdateLockPin}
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
            dataSourceMode={dataSourceMode}
            onSwitchToDemoMode={() => handleChangeDataSourceMode('demo')}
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

        {effectiveNav === 'orders' && permissions.canOperatePos && (
          <OrdersPosScreen
            key={`${effectiveOutletId}-${focusedOrderId ?? 'default'}`}
            outletId={effectiveOutletId || 'outlet-chd'}
            outletName={activeOutlet?.name ?? 'Chandigarh'}
            currentUser={currentUser}
            initialOrderId={focusedOrderId}
            revision={storeRevision}
            onMutated={handleStoreMutated}
            onNotify={showToast}
            onReturnToFloor={() => {
              setFocusedOrderId(null);
              setActiveNav('floor');
            }}
          />
        )}

        {effectiveNav === 'kitchen' && permissions.canOperateKds && (
          <KitchenKdsScreen
            outletId={effectiveOutletId || 'outlet-chd'}
            outletName={activeOutlet?.name ?? 'Chandigarh'}
            currentUser={currentUser}
            revision={storeRevision}
            onMutated={handleStoreMutated}
            onNotify={showToast}
          />
        )}

        {effectiveNav === 'menu' && permissions.canManageMenu && (
          <MenuAdminScreen
            outlets={allOutlets.length > 0 ? allOutlets : operationsStore.outlets}
            activeOutletId={effectiveOutletId || 'outlet-chd'}
            revision={storeRevision}
            onMutated={handleStoreMutated}
            onNotify={showToast}
          />
        )}

        {effectiveNav === 'inventory' && permissions.canManageInventory && (
          <InventoryScreen
            outletId={effectiveOutletId || 'outlet-chd'}
            outletName={activeOutlet?.name ?? 'Chandigarh'}
            outlets={accessibleOutlets}
            onSelectOutlet={handleSelectOutlet}
            currentUser={currentUser}
            revision={storeRevision}
            onMutated={handleStoreMutated}
            onNotify={showToast}
          />
        )}

        {effectiveNav === 'dashboard' && permissions.canManageStaff && (
          <DashboardScreen
            outlets={allOutlets.length > 0 ? allOutlets : operationsStore.outlets}
            activeOutletId={effectiveOutletId || 'outlet-chd'}
            currentUser={currentUser}
            revision={storeRevision}
            onMutated={handleStoreMutated}
            onJumpToInventory={(targetOutletId) => {
              if (targetOutletId) {
                setSelectedOutletId(targetOutletId);
              }
              setActiveNav('inventory');
            }}
            onJumpToFloor={(targetOutletId, targetFloorId) => {
              setSelectedOutletId(targetOutletId);
              setSelectedFloorId(targetFloorId);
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
    <QueryClientProvider client={queryClient}>
      <DineOSWorkspace />
    </QueryClientProvider>
  );
}
