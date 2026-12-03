import React, {useEffect, useMemo, useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {motion} from 'motion/react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Boxes,
  Building2,
  Calendar,
  ChefHat,
  Clock,
  CreditCard,
  Edit3,
  History,
  LayoutGrid,
  Plus,
  Receipt,
  Shield,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {liveApi} from '@/src/features/operations/services/live-api';
import type {
  AuditLogEntry,
  FloorZone,
  Outlet,
  PaymentMethod,
  StaffPerformanceEntry,
  StaffUser,
  UserRole,
} from '@/src/features/operations/types/operations.types';
import {formatINR, formatTimeIST} from '@/src/utils/format';

interface DashboardScreenProps {
  outlets: Outlet[];
  activeOutletId: string;
  currentUser: StaffUser;
  revision: number;
  onMutated: () => void;
  onJumpToInventory: (outletId?: string) => void;
  onJumpToFloor: (outletId: string, floorId: string) => void;
  onNotify: (toast: {
    title: string;
    description?: string;
    tone: 'success' | 'info' | 'warning' | 'error';
  }) => void;
}

type DashboardTab = 'overview' | 'outlets' | 'staff' | 'settings';
type DateRangeFilter = 'TODAY' | 'YESTERDAY' | 'LAST_7_DAYS' | 'ALL';
type AuditCategoryFilter = 'ALL' | AuditLogEntry['category'];
type AuditRangeFilter = 'TODAY' | 'LAST_7_DAYS' | 'LAST_30_DAYS' | 'ALL';

const ROLE_META: Record<UserRole, {label: string; badgeClass: string}> = {
  SUPER_ADMIN: {
    label: 'Super Admin',
    badgeClass: 'border-[#202124]/25 bg-[#202124] text-white',
  },
  BRAND_ADMIN: {
    label: 'Brand Admin',
    badgeClass: 'border-[#F5C3B3] bg-[#FFF4F0] text-[#E85D35]',
  },
  OUTLET_STAFF: {
    label: 'Outlet Staff',
    badgeClass: 'border-[#B7E4CC] bg-[#F4FBF7] text-[#1E8E5A]',
  },
  KITCHEN_STAFF: {
    label: 'Kitchen Staff',
    badgeClass: 'border-[#F6D79A] bg-[#FFF9ED] text-[#B96C08]',
  },
};

const AUDIT_CATEGORY_META: Record<
  AuditLogEntry['category'],
  {label: string; badgeClass: string}
> = {
  OUTLET: {label: 'Outlet', badgeClass: 'border-[#F5C3B3] bg-[#FFF4F0] text-[#E85D35]'},
  FLOOR: {label: 'Floor', badgeClass: 'border-[#D1D5DB] bg-[#F5F6F8] text-[#202124]'},
  MENU: {label: 'Menu', badgeClass: 'border-[#F6D79A] bg-[#FFF9ED] text-[#B96C08]'},
  INVENTORY: {label: 'Stock', badgeClass: 'border-[#B7E4CC] bg-[#F4FBF7] text-[#1E8E5A]'},
  STAFF: {label: 'Staff', badgeClass: 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]'},
  ORDER: {label: 'Order', badgeClass: 'border-[#E5E7EB] bg-white text-[#737780]'},
};

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  outlets,
  activeOutletId,
  currentUser,
  revision,
  onMutated,
  onJumpToInventory,
  onJumpToFloor,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [revenueScope, setRevenueScope] = useState<'ALL' | string>('ALL');
  const [dateRange, setDateRange] = useState<DateRangeFilter>('TODAY');

  // Create Staff Form State
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('DineOS@2026');
  const [staffRole, setStaffRole] = useState<UserRole>('OUTLET_STAFF');
  const [staffOutletId, setStaffOutletId] = useState<string>(activeOutletId || outlets[0]?.id || '');
  const [staffPin, setStaffPin] = useState('5555');

  // Create / Edit Outlet Form State
  const [newOutletName, setNewOutletName] = useState('');
  const [newOutletCity, setNewOutletCity] = useState('');
  const [newOutletCode, setNewOutletCode] = useState('');
  const [editingOutlet, setEditingOutlet] = useState<Outlet | null>(null);
  const [editOutletName, setEditOutletName] = useState('');
  const [editOutletCity, setEditOutletCity] = useState('');
  const [editOutletCode, setEditOutletCode] = useState('');
  const [editOutletActive, setEditOutletActive] = useState(true);
  const [deleteOutletTarget, setDeleteOutletTarget] = useState<Outlet | null>(null);
  const [deleteStaffTarget, setDeleteStaffTarget] = useState<StaffUser | null>(null);
  const [isDeletingStaff, setIsDeletingStaff] = useState(false);

  // Activity History Filters
  const [historyOutletFilter, setHistoryOutletFilter] = useState<'ALL' | string>('ALL');
  const [historyCategoryFilter, setHistoryCategoryFilter] = useState<AuditCategoryFilter>('ALL');
  const [historyScopeMode, setHistoryScopeMode] = useState<'IMPORTANT' | 'ALL'>('IMPORTANT');
  const [historyRange, setHistoryRange] = useState<AuditRangeFilter>('TODAY');

  // Employee Performance State
  const [staffViewMode, setStaffViewMode] = useState<'accounts' | 'performance'>('accounts');
  const [perfOutletScope, setPerfOutletScope] = useState<'ALL' | string>('ALL');
  const [perfRange, setPerfRange] = useState<DateRangeFilter>('TODAY');

  // Edit Staff Modal State
  const [editingStaff, setEditingStaff] = useState<StaffUser | null>(null);
  const [editStaffName, setEditStaffName] = useState('');
  const [editStaffRole, setEditStaffRole] = useState<UserRole>('OUTLET_STAFF');
  const [editStaffOutletIds, setEditStaffOutletIds] = useState<string[]>([]);
  const [editStaffPassword, setEditStaffPassword] = useState('');
  const [editStaffPin, setEditStaffPin] = useState('');
  const [isSavingStaff, setIsSavingStaff] = useState(false);

  // Sync default outlet selector when outlets load or change
  useEffect(() => {
    if (outlets.length > 0 && !outlets.some((o) => o.id === staffOutletId)) {
      setStaffOutletId(activeOutletId || outlets[0].id);
    }
  }, [outlets, activeOutletId, staffOutletId]);

  // Live Backend Queries
  const metricsQuery = useQuery({
    queryKey: ['dashboard-metrics', revenueScope, dateRange],
    queryFn: () => liveApi.getDashboardMetrics(revenueScope, dateRange),
    staleTime: 10_000,
    refetchInterval: 15_000,
  });

  const usersQuery = useQuery({
    queryKey: ['dashboard-users'],
    queryFn: () => liveApi.listUsers(),
    staleTime: 15_000,
  });

  const brandOutletsQuery = useQuery({
    queryKey: ['dashboard-outlets-all'],
    queryFn: () => liveApi.listOutlets(true),
    staleTime: 15_000,
  });

  const auditLogsQuery = useQuery({
    queryKey: ['dashboard-audit-logs', historyOutletFilter, historyRange],
    queryFn: () => liveApi.listAuditLogs({outletId: historyOutletFilter, range: historyRange, limit: 150}),
    staleTime: 10_000,
    refetchInterval: 15_000,
  });

  const staffPerfQuery = useQuery<StaffPerformanceEntry[]>({
    queryKey: ['dashboard-staff-performance', perfOutletScope, perfRange],
    queryFn: () => liveApi.getStaffPerformance(perfOutletScope, perfRange),
    staleTime: 10_000,
    refetchInterval: 20_000,
  });

  useEffect(() => {
    if (revision > 0) {
      void metricsQuery.refetch();
      void auditLogsQuery.refetch();
      void brandOutletsQuery.refetch();
      void usersQuery.refetch();
      void staffPerfQuery.refetch();
    }
  }, [revision]);

  const menuItemsQuery = useQuery({
    queryKey: ['menu-items-brand'],
    queryFn: () => liveApi.listBrandMenuItems(true),
    staleTime: 30_000,
  });

  const floorsByOutletQuery = useQuery<Record<string, FloorZone[]>>({
    queryKey: ['dashboard-floors-map', outlets.map((o) => o.id).join(',')],
    queryFn: async () => {
      const entries = await Promise.all(
        outlets.map(async (o): Promise<[string, FloorZone[]]> => {
          try {
            const list = await liveApi.listFloors(o.id);
            return [o.id, list];
          } catch {
            return [o.id, []];
          }
        }),
      );
      return Object.fromEntries(entries);
    },
    enabled: outlets.length > 0,
    staleTime: 30_000,
  });

  const metrics = metricsQuery.data ?? {
    collectedRevenue: 0,
    closedOrderCount: 0,
    averageOrderValue: 0,
    paymentBreakdown: {CASH: 0, UPI: 0, CARD: 0},
    openOrdersCount: 0,
    pendingKotsCount: 0,
    lowStockCount: 0,
    outletBreakdown: [],
  };

  const staffList = useMemo<StaffUser[]>(() => usersQuery.data ?? [], [usersQuery.data]);
  const allBrandOutlets = useMemo<Outlet[]>(
    () => (brandOutletsQuery.data?.length ? brandOutletsQuery.data : outlets),
    [brandOutletsQuery.data, outlets],
  );
  const allMenuItems = useMemo(() => menuItemsQuery.data ?? [], [menuItemsQuery.data]);

  const outletCards = useMemo(() => {
    const floorsMap = floorsByOutletQuery.data ?? {};
    const breakdownMap = new Map(
      (metrics.outletBreakdown ?? []).map((b: any) => [b.outletId, b]),
    );
    return allBrandOutlets.map((o) => {
      const outletFloors = floorsMap[o.id] ?? [];
      const b: any = breakdownMap.get(o.id);
      const assignedStaff = staffList.filter(
        (s) => s.role !== 'BRAND_ADMIN' && s.assignedOutletIds.includes(o.id),
      ).length;
      return {
        outlet: o,
        floors: outletFloors,
        tableCount: b?.tableCount ?? 0,
        totalSeats: b?.totalSeats ?? 0,
        assignedStaff,
        lowStock: b?.lowStockCount ?? 0,
      };
    });
  }, [allBrandOutlets, floorsByOutletQuery.data, metrics.outletBreakdown, staffList]);

  const filteredAuditLogs = useMemo(() => {
    return (auditLogsQuery.data ?? []).filter((entry) => {
      if (historyScopeMode === 'IMPORTANT' && entry.importance === 'ROUTINE') {
        return false;
      }
      if (historyOutletFilter !== 'ALL') {
        if (entry.outletId !== historyOutletFilter && entry.outletId !== 'ALL') return false;
      }
      if (historyCategoryFilter !== 'ALL' && entry.category !== historyCategoryFilter) {
        return false;
      }
      return true;
    });
  }, [auditLogsQuery.data, historyScopeMode, historyOutletFilter, historyCategoryFilter]);

  const openEditStaffModal = (member: StaffUser) => {
    setEditingStaff(member);
    setEditStaffName(member.name);
    setEditStaffRole(member.role === 'SUPER_ADMIN' ? 'BRAND_ADMIN' : member.role);
    setEditStaffOutletIds(member.assignedOutletIds.length > 0 ? [...member.assignedOutletIds] : (outlets[0] ? [outlets[0].id] : []));
    setEditStaffPassword('');
    setEditStaffPin('');
  };

  const handleSaveStaffEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaff || isSavingStaff) return;
    if (editStaffRole !== 'BRAND_ADMIN' && editStaffOutletIds.length === 0) {
      onNotify({
        title: 'Assign at least one outlet',
        description: 'Outlet Staff and Kitchen Staff must be assigned to at least one restaurant.',
        tone: 'error',
      });
      return;
    }
    setIsSavingStaff(true);
    try {
      const payload: {
        fullName?: string;
        role?: 'BRAND_ADMIN' | 'OUTLET_STAFF' | 'KITCHEN_STAFF';
        assignedOutletIds?: string[];
        password?: string;
        pin?: string;
      } = {
        fullName: editStaffName.trim(),
        role: editStaffRole as 'BRAND_ADMIN' | 'OUTLET_STAFF' | 'KITCHEN_STAFF',
        assignedOutletIds: editStaffRole === 'BRAND_ADMIN' ? [] : editStaffOutletIds,
      };
      if (editStaffPassword.trim()) payload.password = editStaffPassword.trim();
      if (editStaffRole !== 'BRAND_ADMIN' && editStaffPin.trim().length === 4) {
        payload.pin = editStaffPin.trim();
      }
      const updated = await liveApi.updateUser(editingStaff.id, payload);
      setEditingStaff(null);
      await Promise.all([usersQuery.refetch(), auditLogsQuery.refetch()]);
      onMutated();
      onNotify({
        title: `Updated ${updated.name}`,
        description: `${updated.roleLabel}${updated.role !== 'BRAND_ADMIN' ? ` · ${updated.assignedOutletIds.length} outlet(s)` : ''}`,
        tone: 'success',
      });
    } catch (err) {
      onNotify({
        title: 'Could not update staff',
        description: err instanceof Error ? err.message : 'Check staff fields.',
        tone: 'error',
      });
    } finally {
      setIsSavingStaff(false);
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await liveApi.createUser({
        fullName: staffName,
        email: staffEmail,
        password: staffPassword,
        role: staffRole,
        assignedOutletIds: staffRole === 'BRAND_ADMIN' ? [] : [staffOutletId || activeOutletId],
        pin: staffRole === 'BRAND_ADMIN' ? undefined : staffPin,
      });
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('DineOS@2026');
      setStaffPin(String(Math.floor(1000 + Math.random() * 9000)));
      await Promise.all([usersQuery.refetch(), auditLogsQuery.refetch()]);
      onMutated();
      onNotify({
        title: `Staff account created: ${created.name}`,
        description:
          created.role === 'BRAND_ADMIN'
            ? `${created.roleLabel} · Sign in via ${created.email}.`
            : `${created.roleLabel} · ${created.email} · Initial Lock PIN set.`,
        tone: 'success',
      });
    } catch (err) {
      onNotify({
        title: 'Could not create staff',
        description: err instanceof Error ? err.message : 'Check form inputs.',
        tone: 'error',
      });
    }
  };

  const handleToggleStaffActive = async (member: StaffUser) => {
    try {
      const updated = await liveApi.updateUser(member.id, {isActive: !member.isActive});
      await Promise.all([usersQuery.refetch(), auditLogsQuery.refetch()]);
      onMutated();
      onNotify({
        title: `${updated.name} ${updated.isActive ? 'activated' : 'deactivated'}`,
        description: updated.isActive
          ? 'This account can now sign in to its assigned workspace.'
          : 'Sign-in blocked immediately for this staff account.',
        tone: updated.isActive ? 'success' : 'warning',
      });
    } catch (err) {
      onNotify({
        title: 'Action blocked',
        description: err instanceof Error ? err.message : 'Could not update staff status.',
        tone: 'error',
      });
    }
  };

  const handleCreateOutlet = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await liveApi.createOutlet({
        name: newOutletName,
        city: newOutletCity || newOutletName,
        code: newOutletCode,
      });
      setNewOutletName('');
      setNewOutletCity('');
      setNewOutletCode('');
      await Promise.all([
        brandOutletsQuery.refetch(),
        metricsQuery.refetch(),
        floorsByOutletQuery.refetch(),
        auditLogsQuery.refetch(),
      ]);
      onMutated();
      onNotify({
        title: `Outlet added: ${created.name}`,
        description: `Code ${created.code} · Main Dining starter tables and stock ledger initialized.`,
        tone: 'success',
      });
    } catch (err) {
      onNotify({
        title: 'Could not add outlet',
        description: err instanceof Error ? err.message : 'Check outlet details.',
        tone: 'error',
      });
    }
  };

  const openEditOutlet = (outlet: Outlet) => {
    setEditingOutlet(outlet);
    setEditOutletName(outlet.name);
    setEditOutletCity(outlet.city);
    setEditOutletCode(outlet.code);
    setEditOutletActive(outlet.isActive !== false);
  };

  const handleSaveOutletEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOutlet) return;
    try {
      const updated = await liveApi.updateOutlet(editingOutlet.id, {
        name: editOutletName,
        city: editOutletCity,
        code: editOutletCode,
        isActive: editOutletActive,
      });
      setEditingOutlet(null);
      await Promise.all([
        brandOutletsQuery.refetch(),
        floorsByOutletQuery.refetch(),
        metricsQuery.refetch(),
        auditLogsQuery.refetch(),
      ]);
      onMutated();
      onNotify({
        title: `Outlet updated: ${updated.name}`,
        description: `Code ${updated.code} · ${updated.isActive === false ? 'Inactive' : 'Active'}`,
        tone: 'success',
      });
    } catch (err) {
      onNotify({
        title: 'Could not update outlet',
        description: err instanceof Error ? err.message : 'Check outlet details.',
        tone: 'error',
      });
    }
  };

  const handleConfirmDeleteOutlet = async () => {
    if (!deleteOutletTarget) return;
    const target = deleteOutletTarget;
    try {
      const res = await liveApi.deleteOutlet(target.id);
      if (revenueScope === target.id) setRevenueScope('ALL');
      if (historyOutletFilter === target.id) setHistoryOutletFilter('ALL');
      if (staffOutletId === target.id) {
        const remaining = allBrandOutlets.find((o) => o.id !== target.id);
        if (remaining) setStaffOutletId(remaining.id);
      }
      setDeleteOutletTarget(null);
      await Promise.all([brandOutletsQuery.refetch(), metricsQuery.refetch(), auditLogsQuery.refetch()]);
      onMutated();
      onNotify({
        title: res.deactivated ? `Outlet deactivated: ${target.name}` : `Outlet deleted: ${target.name}`,
        description: res.deactivated
          ? 'Historical orders preserved; outlet marked inactive.'
          : 'Floors, tables, and outlet stock removed.',
        tone: 'warning',
      });
    } catch (err) {
      setDeleteOutletTarget(null);
      onNotify({
        title: 'Cannot delete outlet',
        description: err instanceof Error ? err.message : 'Unable to delete outlet.',
        tone: 'error',
      });
    }
  };

  const handleConfirmDeleteStaff = async () => {
    if (!deleteStaffTarget || isDeletingStaff) return;
    const target = deleteStaffTarget;
    setIsDeletingStaff(true);
    try {
      const res = await liveApi.deleteUser(target.id);
      setDeleteStaffTarget(null);
      await Promise.all([
        usersQuery.refetch(),
        auditLogsQuery.refetch(),
        staffPerfQuery.refetch(),
      ]);
      onMutated();
      onNotify({
        title: res.deactivated ? `Staff deactivated: ${target.name}` : `Staff deleted: ${target.name}`,
        description: res.deactivated
          ? `${target.email} preserved in historical logs and deactivated.`
          : `${target.email} has been permanently deleted. Past orders and bills remain intact.`,
        tone: 'warning',
      });
    } catch (err) {
      setDeleteStaffTarget(null);
      onNotify({
        title: 'Cannot delete staff',
        description: err instanceof Error ? err.message : 'Unable to delete staff member.',
        tone: 'error',
      });
    } finally {
      setIsDeletingStaff(false);
    }
  };

  const paymentMethods: Array<{key: PaymentMethod; label: string; barClass: string}> = [
    {key: 'UPI', label: 'UPI', barClass: 'bg-[#E85D35]'},
    {key: 'CASH', label: 'Cash', barClass: 'bg-[#1E8E5A]'},
    ...(metrics.paymentBreakdown.CARD > 0
      ? [{key: 'CARD' as PaymentMethod, label: 'Card', barClass: 'bg-[#202124]'}]
      : []),
  ];

  const getOutletLabel = (id: string) => {
    if (id === 'ALL') return 'All Outlets';
    return outlets.find((o) => o.id === id)?.name ?? id;
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#E5E7EB] bg-white px-4 py-2 lg:px-5">
        <h1 className="font-[family-name:var(--font-display)] text-base font-bold leading-tight tracking-[-0.02em] text-[#202124]">
          Overview
        </h1>

        <div
          role="tablist"
          aria-label="Dashboard sections"
          className="inline-flex h-11 max-w-full items-center overflow-x-auto rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] p-1 dine-scroll"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'overview'}
            onClick={() => setActiveTab('overview')}
            className={`flex h-full items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'overview'
                ? 'bg-white text-[#202124] shadow-xs'
                : 'text-[#737780] hover:text-[#202124]'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>Revenue</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'outlets'}
            onClick={() => setActiveTab('outlets')}
            className={`flex h-full items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'outlets'
                ? 'bg-white text-[#202124] shadow-xs'
                : 'text-[#737780] hover:text-[#202124]'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            <span>Outlets</span>
            <span className="font-mono text-[11px] text-[#737780] tabular-nums">
              ({outlets.length})
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'staff'}
            onClick={() => setActiveTab('staff')}
            className={`flex h-full items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'staff'
                ? 'bg-white text-[#202124] shadow-xs'
                : 'text-[#737780] hover:text-[#202124]'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Staff</span>
            <span className="font-mono text-[11px] text-[#737780] tabular-nums">
              ({staffList.length})
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'settings'}
            onClick={() => setActiveTab('settings')}
            className={`flex h-full items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'settings'
                ? 'bg-white text-[#202124] shadow-xs'
                : 'text-[#737780] hover:text-[#202124]'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>Tax & History</span>
          </button>
        </div>
      </div>

      {/* TAB 1: REVENUE & OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 lg:px-5 dine-scroll">
          {/* Outlet Scope & Date Range Filter */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex h-10 max-w-full items-center overflow-x-auto rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] p-1 dine-scroll">
              <button
                type="button"
                onClick={() => setRevenueScope('ALL')}
                className={`h-full rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                  revenueScope === 'ALL'
                    ? 'bg-white text-[#202124] shadow-xs'
                    : 'text-[#737780] hover:text-[#202124]'
                }`}
              >
                All Outlets
              </button>
              {outlets.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setRevenueScope(o.id)}
                  className={`h-full rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                    revenueScope === o.id
                      ? 'bg-white text-[#202124] shadow-xs'
                      : 'text-[#737780] hover:text-[#202124]'
                  }`}
                >
                  {o.name}
                </button>
              ))}
            </div>

            <div className="inline-flex h-10 items-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] p-1">
              <Calendar className="ml-2 mr-1 h-3.5 w-3.5 text-[#737780]" />
              {(
                [
                  {id: 'TODAY', label: 'Today'},
                  {id: 'YESTERDAY', label: 'Yesterday'},
                  {id: 'LAST_7_DAYS', label: '7 Days'},
                  {id: 'ALL', label: 'All'},
                ] as Array<{id: DateRangeFilter; label: string}>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDateRange(opt.id)}
                  className={`h-full rounded-md px-3 text-xs font-medium transition-colors ${
                    dateRange === opt.id
                      ? 'bg-white text-[#202124] shadow-xs'
                      : 'text-[#737780] hover:text-[#202124]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* KPI Strip */}
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <motion.div
              initial={{opacity: 0, y: 6}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.18}}
              className="rounded-xl border border-[#E5E7EB] bg-white p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                  Revenue
                </span>
                <TrendingUp className="h-4 w-4 text-[#1E8E5A]" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-[#202124] tabular-nums">
                {formatINR(metrics.collectedRevenue)}
              </div>
              <div className="mt-1 text-xs text-[#737780]">
                {metrics.closedOrderCount} settled · {metrics.openOrdersCount} open
                {metrics.pendingKotsCount > 0 ? ` · ${metrics.pendingKotsCount} in kitchen` : ''}
              </div>
            </motion.div>

            <motion.div
              initial={{opacity: 0, y: 6}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.22}}
              className="rounded-xl border border-[#E5E7EB] bg-white p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                  Avg. Order
                </span>
                <Receipt className="h-4 w-4 text-[#E85D35]" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-[#202124] tabular-nums">
                {formatINR(metrics.averageOrderValue)}
              </div>
              <div className="mt-1 text-xs text-[#737780]">Per settled bill</div>
            </motion.div>

            <motion.div
              initial={{opacity: 0, y: 6}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.26}}
              className="rounded-xl border border-[#E5E7EB] bg-white p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                  Capacity
                </span>
                <LayoutGrid className="h-4 w-4 text-[#737780]" />
              </div>
              {(() => {
                const scopedRows = (metrics.outletBreakdown ?? []).filter(
                  (b: any) => revenueScope === 'ALL' || b.outletId === revenueScope,
                );
                const scopedSeats = scopedRows.reduce((sum: number, b: any) => sum + (b.totalSeats ?? 0), 0);
                const scopedTablesCount = scopedRows.reduce((sum: number, b: any) => sum + (b.tableCount ?? 0), 0);
                return (
                  <>
                    <div className="mt-1.5 flex items-baseline gap-1.5">
                      <span className="font-mono text-2xl font-bold text-[#202124] tabular-nums">
                        {scopedSeats}
                      </span>
                      <span className="text-xs text-[#737780]">seats</span>
                    </div>
                    <div className="mt-1 text-xs text-[#737780]">
                      {scopedTablesCount} tables
                    </div>
                  </>
                );
              })()}
            </motion.div>

            <motion.div
              initial={{opacity: 0, y: 6}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.3}}
              className="rounded-xl border border-[#E5E7EB] bg-white p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                  Low Stock
                </span>
                <AlertTriangle className="h-4 w-4 text-[#C97A10]" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-[#B96C08] tabular-nums">
                {metrics.lowStockCount}
              </div>
              <button
                type="button"
                onClick={() =>
                  onJumpToInventory(revenueScope === 'ALL' ? undefined : revenueScope)
                }
                className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#E85D35] hover:underline"
              >
                Inventory
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          </div>

          {/* Middle Grid: Payment Breakdown + Outlet Comparison */}
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Payment Method Breakdown */}
            <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 lg:col-span-5">
              <div className="flex items-center justify-between">
                <h2 className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
                  Payments
                </h2>
                <CreditCard className="h-4 w-4 text-[#737780]" />
              </div>

              <div className="mt-4 space-y-3.5">
                {paymentMethods.map((pm) => {
                  const amt = metrics.paymentBreakdown[pm.key];
                  const pct =
                    metrics.collectedRevenue > 0
                      ? Math.round((amt / metrics.collectedRevenue) * 100)
                      : 0;
                  return (
                    <div key={pm.key}>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#202124]">{pm.label}</span>
                        <span className="font-mono font-semibold text-[#202124] tabular-nums">
                          {formatINR(amt)}{' '}
                          <span className="font-normal text-[#737780]">({pct}%)</span>
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#F5F6F8]">
                        <div
                          className={`h-full rounded-full transition-all ${pm.barClass}`}
                          style={{width: `${pct}%`}}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Outlet Comparison Table */}
            <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 lg:col-span-7">
              <div className="flex items-center justify-between">
                <h2 className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
                  By Outlet
                </h2>
                <Building2 className="h-4 w-4 text-[#737780]" />
              </div>

              <div className="mt-3 overflow-x-auto rounded-lg border border-[#E5E7EB]">
                <table className="w-full min-w-[460px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] bg-[#F5F6F8] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                      <th className="px-3 py-2">Outlet</th>
                      <th className="px-3 py-2 text-right">Collected</th>
                      <th className="px-3 py-2 text-right">Closed</th>
                      <th className="px-3 py-2 text-right">Open</th>
                      <th className="px-3 py-2 text-right">Low Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {metrics.outletBreakdown.map((row) => (
                      <tr key={row.outletId} className="hover:bg-[#FAFAFB]">
                        <td className="px-3 py-2.5 font-semibold text-[#202124]">
                          {row.outletName}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#202124] tabular-nums">
                          {formatINR(row.collectedRevenue)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-[#202124] tabular-nums">
                          {row.closedOrders}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-[#E85D35] tabular-nums">
                          {row.openOrders}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => onJumpToInventory(row.outletId)}
                            className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                              row.lowStockCount > 0
                                ? 'border-[#F6D79A] bg-[#FFF9ED] text-[#B96C08]'
                                : 'border-[#B7E4CC] bg-[#F4FBF7] text-[#1E8E5A]'
                            }`}
                          >
                            {row.lowStockCount}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: OUTLETS MANAGEMENT */}
      {activeTab === 'outlets' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto dine-scroll md:flex-row md:overflow-hidden">
          {/* Left: Outlets Directory */}
          <div className="min-w-0 flex-1 px-4 py-3.5 md:overflow-y-auto lg:px-5 dine-scroll">
            <h2 className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
              Outlets
            </h2>

            <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
              {outletCards.map(
                ({outlet, floors, tableCount, totalSeats, assignedStaff, lowStock}) => {
                  const isActive = outlet.isActive !== false;
                  const firstFloorId = floors[0]?.id ?? '';
                  return (
                    <div
                      key={outlet.id}
                      className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                        isActive
                          ? 'border-[#E5E7EB] bg-white'
                          : 'border-[#E5E7EB] bg-[#F5F6F8] opacity-80'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="truncate font-[family-name:var(--font-display)] text-base font-bold text-[#202124]">
                              {outlet.name}
                            </h3>
                            <div className="mt-0.5 text-xs text-[#737780]">{outlet.city}</div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span
                              className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                                isActive
                                  ? 'border-[#B7E4CC] bg-[#F4FBF7] text-[#1E8E5A]'
                                  : 'border-[#D1D5DB] bg-white text-[#737780]'
                              }`}
                            >
                              {isActive ? 'Active' : 'Inactive'}
                            </span>
                            <button
                              type="button"
                              onClick={() => openEditOutlet(outlet)}
                              aria-label={`Edit ${outlet.name}`}
                              title={`Edit ${outlet.name}`}
                              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#737780] hover:border-[#202124] hover:text-[#202124]"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={isActive && outlets.length <= 1}
                              onClick={() => setDeleteOutletTarget(outlet)}
                              aria-label={`Delete ${outlet.name}`}
                              title={
                                isActive && outlets.length <= 1
                                  ? 'At least one active outlet must remain'
                                  : `Delete ${outlet.name}`
                              }
                              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#737780] transition-colors hover:border-[#F5C3B3] hover:bg-[#FFF4F0] hover:text-[#E85D35] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        {/* Architectural & Stock Metrics */}
                        <div className="mt-3 grid grid-cols-4 gap-2 rounded-lg border border-[#ECEEF2] bg-[#F5F6F8]/70 p-2.5 text-center">
                          <div>
                            <div className="font-mono text-sm font-bold text-[#202124] tabular-nums">
                              {floors.length}
                            </div>
                            <div className="text-[10px] text-[#737780]">
                              {floors.length === 1 ? 'Floor' : 'Floors'}
                            </div>
                          </div>
                          <div>
                            <div className="font-mono text-sm font-bold text-[#202124] tabular-nums">
                              {tableCount}
                            </div>
                            <div className="text-[10px] text-[#737780]">Tables</div>
                          </div>
                          <div>
                            <div className="font-mono text-sm font-bold text-[#202124] tabular-nums">
                              {totalSeats}
                            </div>
                            <div className="text-[10px] text-[#737780]">Seats</div>
                          </div>
                          <div>
                            <div className="font-mono text-sm font-bold text-[#202124] tabular-nums">
                              {assignedStaff}
                            </div>
                            <div className="text-[10px] text-[#737780]">Staff</div>
                          </div>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#737780]">
                          <span>Floors:</span>
                          {floors.map((fl) => (
                            <span
                              key={fl.id}
                              className="rounded border border-[#E5E7EB] bg-white px-2 py-0.5 text-[11px] font-medium text-[#202124]"
                            >
                              {fl.name}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#ECEEF2] pt-3">
                        <button
                          type="button"
                          onClick={() => onJumpToFloor(outlet.id, firstFloorId)}
                          className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-semibold text-[#202124] hover:border-[#E85D35] hover:bg-[#FFF4F0] hover:text-[#E85D35]"
                        >
                          <LayoutGrid className="h-3.5 w-3.5" />
                          Floor Layout
                        </button>
                        <button
                          type="button"
                          onClick={() => onJumpToInventory(outlet.id)}
                          className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-semibold text-[#202124] hover:border-[#202124] hover:bg-[#F5F6F8]"
                        >
                          <Boxes className="h-3.5 w-3.5" />
                          <span>Stock</span>
                          {lowStock > 0 && (
                            <span className="rounded bg-[#FFF9ED] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#B96C08]">
                              {lowStock} low
                            </span>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                },
              )}
            </div>
          </div>

          {/* Right / Bottom: Add New Outlet Form */}
          <div className="w-full shrink-0 border-t border-[#E5E7EB] bg-[#F5F6F8] p-4 md:w-[296px] md:overflow-y-auto md:border-l md:border-t-0 lg:w-[324px] lg:p-5 dine-scroll">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#E85D35]" />
              <h2 className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
                Add Outlet
              </h2>
            </div>

            <form onSubmit={handleCreateOutlet} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#202124]">Outlet Name</label>
                <input
                  type="text"
                  required
                  value={newOutletName}
                  onChange={(e) => setNewOutletName(e.target.value)}
                  placeholder="e.g., Panchkula or Zirakpur"
                  className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs text-[#202124] focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202124]">City</label>
                <input
                  type="text"
                  required
                  value={newOutletCity}
                  onChange={(e) => setNewOutletCity(e.target.value)}
                  placeholder="e.g., Panchkula"
                  className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs text-[#202124] focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202124]">
                  Short Code (2–5 letters)
                </label>
                <input
                  type="text"
                  required
                  maxLength={5}
                  value={newOutletCode}
                  onChange={(e) =>
                    setNewOutletCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                  }
                  placeholder="e.g., PKL"
                  className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 font-mono text-xs uppercase text-[#202124] focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#E85D35] text-xs font-semibold text-white transition-colors hover:bg-[#D44E28]"
              >
                <Plus className="h-4 w-4" />
                Create Outlet
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 3: STAFF DIRECTORY & EMPLOYEE PERFORMANCE */}
      {activeTab === 'staff' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#E5E7EB] bg-[#FAFAFB] px-4 py-2 lg:px-5">
            <div className="inline-flex h-10 items-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] p-0.5">
              <button
                type="button"
                onClick={() => setStaffViewMode('accounts')}
                className={`inline-flex h-full items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors ${
                  staffViewMode === 'accounts'
                    ? 'bg-white text-[#202124] shadow-2xs'
                    : 'text-[#737780] hover:text-[#202124]'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                Staff Accounts ({staffList.length})
              </button>
              <button
                type="button"
                onClick={() => setStaffViewMode('performance')}
                className={`inline-flex h-full items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors ${
                  staffViewMode === 'performance'
                    ? 'bg-[#202124] text-white'
                    : 'text-[#737780] hover:text-[#202124]'
                }`}
              >
                <TrendingUp className="h-3.5 w-3.5" />
                Performance &amp; Speed
              </button>
            </div>

            {staffViewMode === 'performance' && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter employee performance by outlet"
                  value={perfOutletScope}
                  onChange={(e) => setPerfOutletScope(e.target.value)}
                  className="h-9 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#202124] focus:border-[#E85D35] focus:outline-none"
                >
                  <option value="ALL">All Outlets</option>
                  {outlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>

                <div className="inline-flex h-9 items-center rounded-lg border border-[#E5E7EB] bg-white p-0.5">
                  {(
                    [
                      {id: 'TODAY', label: 'Today'},
                      {id: 'YESTERDAY', label: 'Yesterday'},
                      {id: 'LAST_7_DAYS', label: '7 Days'},
                      {id: 'ALL', label: 'All'},
                    ] as Array<{id: DateRangeFilter; label: string}>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPerfRange(opt.id)}
                      className={`h-full rounded-md px-2.5 text-xs font-medium transition-colors ${
                        perfRange === opt.id
                          ? 'bg-[#202124] text-white'
                          : 'text-[#737780] hover:text-[#202124]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {staffViewMode === 'performance' ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 lg:px-5 dine-scroll">
              {(() => {
                const perfRows = staffPerfQuery.data ?? [];
                const serviceStaff = perfRows.filter(
                  (r) =>
                    r.role === 'OUTLET_STAFF' ||
                    r.ordersOpened > 0 ||
                    r.paymentsCollected > 0 ||
                    r.kotsSubmitted > 0,
                );
                const kitchenStaff = perfRows.filter(
                  (r) => r.role === 'KITCHEN_STAFF' || r.kotsStarted > 0 || r.kotsCompleted > 0,
                );
                const totalClosed = serviceStaff.reduce((s, r) => s + r.ordersClosed, 0);
                const totalKotsDone = kitchenStaff.reduce((s, r) => s + r.kotsCompleted, 0);
                const validPrepTimes = kitchenStaff.filter((r) => r.avgPrepMinutes !== null);
                const avgTeamPrep =
                  validPrepTimes.length > 0
                    ? (
                        validPrepTimes.reduce((s, r) => s + (r.avgPrepMinutes ?? 0), 0) /
                        validPrepTimes.length
                      ).toFixed(1)
                    : null;
                const totalCancellations = perfRows.reduce((s, r) => s + r.cancellationsCount, 0);

                return (
                  <div className="space-y-4">
                    {/* Summary KPIs */}
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                      <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                          Orders Closed
                        </div>
                        <div className="mt-1 font-mono text-2xl font-bold text-[#202124] tabular-nums">
                          {totalClosed}
                        </div>
                        <div className="mt-0.5 text-xs text-[#737780]">By service staff</div>
                      </div>
                      <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                          KOTs Completed
                        </div>
                        <div className="mt-1 font-mono text-2xl font-bold text-[#1E8E5A] tabular-nums">
                          {totalKotsDone}
                        </div>
                        <div className="mt-0.5 text-xs text-[#737780]">Marked Ready in kitchen</div>
                      </div>
                      <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                          Avg Cook Speed
                        </div>
                        <div className="mt-1 font-mono text-2xl font-bold text-[#202124] tabular-nums">
                          {avgTeamPrep !== null ? `${avgTeamPrep}m` : '—'}
                        </div>
                        <div className="mt-0.5 text-xs text-[#737780]">Start Preparing &rarr; Ready</div>
                      </div>
                      <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                          Item Cancellations
                        </div>
                        <div className="mt-1 font-mono text-2xl font-bold text-[#E85D35] tabular-nums">
                          {totalCancellations}
                        </div>
                        <div className="mt-0.5 text-xs text-[#737780]">Submitted items voided</div>
                      </div>
                    </div>

                    {/* Service & Cashier Activity */}
                    <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                      <div className="flex items-center justify-between">
                        <h3 className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
                          POS &amp; Floor Staff Productivity
                        </h3>
                        <Users className="h-4 w-4 text-[#737780]" />
                      </div>
                      <div className="mt-3 overflow-x-auto rounded-lg border border-[#E5E7EB]">
                        <table className="w-full min-w-[700px] border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#E5E7EB] bg-[#F5F6F8] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                              <th className="px-3.5 py-2.5">Staff Member</th>
                              <th className="px-3.5 py-2.5">Outlets</th>
                              <th className="px-3.5 py-2.5 text-right">Orders Opened / Closed</th>
                              <th className="px-3.5 py-2.5 text-right">Live Open</th>
                              <th className="px-3.5 py-2.5 text-right">Sales Handled</th>
                              <th className="px-3.5 py-2.5 text-right">Payments Collected</th>
                              <th className="px-3.5 py-2.5 text-right">KOTs Fired</th>
                              <th className="px-3.5 py-2.5 text-right">Cancels</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E5E7EB]">
                            {serviceStaff.length === 0 ? (
                              <tr>
                                <td colSpan={8} className="px-4 py-6 text-center text-[#737780]">
                                  No POS order activity recorded in this window.
                                </td>
                              </tr>
                            ) : (
                              serviceStaff.map((s) => (
                                <tr key={s.userId} className="hover:bg-[#FAFAFB]">
                                  <td className="px-3.5 py-2.5">
                                    <div className="font-semibold text-[#202124]">{s.fullName}</div>
                                    <div className="text-[11px] text-[#737780]">
                                      {ROLE_META[s.role]?.label ?? s.role}
                                    </div>
                                  </td>
                                  <td className="px-3.5 py-2.5 text-[#737780]">
                                    {s.role === 'BRAND_ADMIN'
                                      ? 'All Outlets'
                                      : s.assignedOutlets.join(', ') || '—'}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#202124]">
                                    <span className="font-semibold">{s.ordersClosed}</span>{' '}
                                    <span className="text-[#737780]">/ {s.ordersOpened}</span>
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#E85D35]">
                                    {s.activeOpenOrders}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#202124]">
                                    {formatINR(s.revenueHandled)}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#1E8E5A]">
                                    {formatINR(s.paymentsCollected)}{' '}
                                    <span className="text-[10px] text-[#737780]">({s.paymentCount})</span>
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#202124]">
                                    {s.kotsSubmitted}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                                    {s.cancellationsCount > 0 ? (
                                      <span className="rounded border border-[#F5C3B3] bg-[#FFF4F0] px-1.5 py-0.5 font-semibold text-[#B84220]">
                                        {s.cancellationsCount} ({s.cancelledQty})
                                      </span>
                                    ) : (
                                      <span className="text-[#9AA0A6]">0</span>
                                    )}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Kitchen Chef Throughput & SLA */}
                    <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                      <div className="flex items-center justify-between">
                        <h3 className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
                          Kitchen Chef Speed &amp; SLA
                        </h3>
                        <ChefHat className="h-4 w-4 text-[#E85D35]" />
                      </div>
                      <div className="mt-3 overflow-x-auto rounded-lg border border-[#E5E7EB]">
                        <table className="w-full min-w-[660px] border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#E5E7EB] bg-[#F5F6F8] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                              <th className="px-3.5 py-2.5">Chef / Kitchen Member</th>
                              <th className="px-3.5 py-2.5">Outlets</th>
                              <th className="px-3.5 py-2.5 text-right">Started</th>
                              <th className="px-3.5 py-2.5 text-right">Completed</th>
                              <th className="px-3.5 py-2.5 text-right">Dishes Cooked</th>
                              <th className="px-3.5 py-2.5 text-right">Queue Pickup</th>
                              <th className="px-3.5 py-2.5 text-right">Cook Time</th>
                              <th className="px-3.5 py-2.5 text-right">&le; 15m SLA</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E5E7EB]">
                            {kitchenStaff.length === 0 ? (
                              <tr>
                                <td colSpan={8} className="px-4 py-6 text-center text-[#737780]">
                                  No kitchen preparation activity recorded in this window.
                                </td>
                              </tr>
                            ) : (
                              kitchenStaff.map((k) => (
                                <tr key={k.userId} className="hover:bg-[#FAFAFB]">
                                  <td className="px-3.5 py-2.5">
                                    <div className="font-semibold text-[#202124]">{k.fullName}</div>
                                    <div className="text-[11px] text-[#737780]">{k.email}</div>
                                  </td>
                                  <td className="px-3.5 py-2.5 text-[#737780]">
                                    {k.assignedOutlets.join(', ') || '—'}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#202124]">
                                    {k.kotsStarted}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums text-[#1E8E5A]">
                                    {k.kotsCompleted}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#202124]">
                                    {k.itemsPrepared}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#737780]">
                                    {k.avgPickupMinutes !== null ? `${k.avgPickupMinutes}m` : '—'}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#202124]">
                                    <span className="inline-flex items-center gap-1">
                                      <Clock className="h-3 w-3 text-[#737780]" />
                                      {k.avgPrepMinutes !== null ? `${k.avgPrepMinutes}m` : '—'}
                                    </span>
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                                    {k.onTimeRate !== null ? (
                                      <span
                                        className={`rounded border px-2 py-0.5 text-[11px] font-bold ${
                                          k.onTimeRate >= 80
                                            ? 'border-[#B7E4CC] bg-[#F4FBF7] text-[#156D44]'
                                            : k.onTimeRate >= 50
                                              ? 'border-[#F6D79A] bg-[#FFF9ED] text-[#B96C08]'
                                              : 'border-[#F5C3B3] bg-[#FFF4F0] text-[#B84220]'
                                        }`}
                                      >
                                        {k.onTimeRate}%
                                      </span>
                                    ) : (
                                      <span className="text-[#9AA0A6]">—</span>
                                    )}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto dine-scroll md:flex-row md:overflow-hidden">
          {/* Left: Staff Roster */}
          <div className="min-w-0 flex-1 px-4 py-3.5 md:overflow-y-auto lg:px-5 dine-scroll">
            <h2 className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
              Staff Accounts
            </h2>

            <div className="mt-3 overflow-x-auto rounded-xl border border-[#E5E7EB] bg-white">
              <table className="w-full min-w-[580px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E7EB] bg-[#F5F6F8] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                    <th className="px-4 py-2.5">Staff Member</th>
                    <th className="px-4 py-2.5">Role</th>
                    <th className="px-4 py-2.5">Outlet</th>
                    <th className="px-4 py-2.5">Lock PIN</th>
                    <th className="px-4 py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {staffList.map((member) => {
                    const meta = ROLE_META[member.role];
                    const isCurrent = member.id === currentUser.id;
                    const outletNames =
                      member.role === 'BRAND_ADMIN'
                        ? 'All Outlets'
                        : member.assignedOutletIds
                            .map((id) => outlets.find((o) => o.id === id)?.name ?? id)
                            .join(', ');
                    return (
                      <tr key={member.id} className="hover:bg-[#FAFAFB]">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#202124] text-[11px] font-semibold text-white">
                              {member.initials}
                            </span>
                            <div>
                              <div className="font-semibold text-[#202124]">{member.name}</div>
                              <div className="text-[11px] text-[#737780]">{member.email}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-medium text-[#202124]">{outletNames}</td>
                        <td className="px-4 py-3">
                          {member.role === 'BRAND_ADMIN' ? (
                            <span className="text-[11px] text-[#9AA0A6]">—</span>
                          ) : member.pinChangedByUser ? (
                            <div className="inline-flex items-center gap-1.5">
                              <span className="font-mono text-xs text-[#202124]">••••</span>
                              <span className="rounded border border-[#B7E4CC] bg-[#F4FBF7] px-1.5 py-0.5 text-[10px] font-semibold text-[#1E8E5A]">
                                Staff set
                              </span>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <span className="font-mono text-xs text-[#202124]">
                                {member.hasPin ? '••••' : 'None'}
                              </span>
                              <span className="rounded border border-[#E5E7EB] bg-[#F5F6F8] px-1.5 py-0.5 text-[10px] font-medium text-[#737780]">
                                {member.hasPin ? 'Initial' : 'Unset'}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {isCurrent ? (
                            <span className="text-[11px] font-semibold text-[#1E8E5A]">
                              Signed In
                            </span>
                          ) : member.email !== 'admin@urbanfork.in' ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditStaffModal(member)}
                                aria-label={`Edit ${member.name}`}
                                title={`Edit ${member.name}`}
                                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#737780] transition-colors hover:border-[#202124] hover:text-[#202124]"
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleStaffActive(member)}
                                className={`h-9 rounded-lg border px-3 text-xs font-medium transition-colors ${
                                  member.isActive
                                    ? 'border-[#E5E7EB] bg-[#F5F6F8] text-[#737780] hover:border-[#F5C3B3] hover:text-[#E85D35]'
                                    : 'border-[#B7E4CC] bg-[#F4FBF7] text-[#156D44]'
                                }`}
                              >
                                {member.isActive ? 'Deactivate' : 'Activate'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteStaffTarget(member)}
                                aria-label={`Delete ${member.name}`}
                                title={`Delete ${member.name}`}
                                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#737780] transition-colors hover:border-[#F5C3B3] hover:bg-[#FFF4F0] hover:text-[#E85D35]"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-[#737780]">Primary</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right / Bottom: Create Staff Form */}
          <div className="w-full shrink-0 border-t border-[#E5E7EB] bg-[#F5F6F8] p-4 md:w-[296px] md:overflow-y-auto md:border-l md:border-t-0 lg:w-[324px] lg:p-5 dine-scroll">
            <div className="flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-[#E85D35]" />
              <h2 className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
                Add Staff
              </h2>
            </div>

            <form onSubmit={handleCreateStaff} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#202124]">Full Name</label>
                <input
                  type="text"
                  required
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="e.g., Kabir Malhotra"
                  className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs text-[#202124] focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202124]">Work Email</label>
                <input
                  type="email"
                  required
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="kabir@urbanfork.in"
                  className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs text-[#202124] focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202124]">Role</label>
                <select
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value as UserRole)}
                  className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs text-[#202124] focus:border-[#E85D35] focus:outline-none"
                >
                  <option value="OUTLET_STAFF">Outlet Staff (Floor & POS)</option>
                  <option value="KITCHEN_STAFF">Kitchen Staff (Kitchen Display)</option>
                  <option value="BRAND_ADMIN">Brand Admin (All Outlets)</option>
                </select>
              </div>

              {staffRole !== 'BRAND_ADMIN' && (
                <div>
                  <label className="block text-xs font-medium text-[#202124]">
                    Assigned Outlet
                  </label>
                  <select
                    value={staffOutletId}
                    onChange={(e) => setStaffOutletId(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs text-[#202124] focus:border-[#E85D35] focus:outline-none"
                  >
                    {outlets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {staffRole === 'BRAND_ADMIN' ? (
                <div>
                  <label className="block text-xs font-medium text-[#202124]">Login Password</label>
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={staffPassword}
                    onChange={(e) => setStaffPassword(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 font-mono text-xs text-[#202124] focus:border-[#E85D35] focus:outline-none"
                  />
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-[#202124]">
                        Login Password
                      </label>
                      <input
                        type="text"
                        required
                        minLength={6}
                        value={staffPassword}
                        onChange={(e) => setStaffPassword(e.target.value)}
                        className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 font-mono text-xs text-[#202124] focus:border-[#E85D35] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#202124]">
                        Initial Lock PIN
                      </label>
                      <input
                        type="text"
                        maxLength={4}
                        pattern="\d{4}"
                        required
                        value={staffPin}
                        onChange={(e) =>
                          setStaffPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                        }
                        className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 font-mono text-sm text-[#202124] focus:border-[#E85D35] focus:outline-none"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-[#737780]">
                    Staff can change their lock PIN later from their profile menu.
                  </p>
                </>
              )}

              <button
                type="submit"
                className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#E85D35] text-xs font-semibold text-white transition-colors hover:bg-[#D44E28]"
              >
                <Shield className="h-4 w-4" />
                Create Staff Account
              </button>
            </form>
          </div>
        </div>
          )}
        </div>
      )}

      {/* TAB 4: TAX & ACTIVITY HISTORY */}
      {activeTab === 'settings' && (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 lg:px-5 dine-scroll">
          <div className="mx-auto max-w-5xl space-y-4">
            {/* Activity History */}
            <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
                    Activity History
                  </h2>
                  <p className="mt-0.5 text-[11px] text-[#737780]">
                    {historyScopeMode === 'IMPORTANT'
                      ? 'Business-impacting changes: admin edits, prices/discounts, stock & thresholds, and order/item cancellations.'
                      : 'Complete activity stream including routine sign-ins, bills, payments, and floor repositioning.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex h-10 items-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] p-0.5">
                    {(
                      [
                        {id: 'TODAY', label: 'Today'},
                        {id: 'LAST_7_DAYS', label: '7 Days'},
                        {id: 'LAST_30_DAYS', label: '30 Days'},
                        {id: 'ALL', label: 'All'},
                      ] as Array<{id: AuditRangeFilter; label: string}>
                    ).map((win) => (
                      <button
                        key={win.id}
                        type="button"
                        onClick={() => setHistoryRange(win.id)}
                        className={`h-full rounded-md px-2.5 text-xs font-semibold transition-colors ${
                          historyRange === win.id
                            ? 'bg-white text-[#202124] shadow-2xs'
                            : 'text-[#737780] hover:text-[#202124]'
                        }`}
                      >
                        {win.label}
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex h-10 items-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] p-0.5">
                    <button
                      type="button"
                      onClick={() => setHistoryScopeMode('IMPORTANT')}
                      className={`h-full rounded-md px-3 text-xs font-semibold transition-colors ${
                        historyScopeMode === 'IMPORTANT'
                          ? 'bg-[#202124] text-white'
                          : 'text-[#737780] hover:text-[#202124]'
                      }`}
                    >
                      Business Impact
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryScopeMode('ALL')}
                      className={`h-full rounded-md px-3 text-xs font-semibold transition-colors ${
                        historyScopeMode === 'ALL'
                          ? 'bg-white text-[#202124] shadow-2xs'
                          : 'text-[#737780] hover:text-[#202124]'
                      }`}
                    >
                      All Activity
                    </button>
                  </div>

                  <select
                    aria-label="Filter history by outlet"
                    value={historyOutletFilter}
                    onChange={(e) => setHistoryOutletFilter(e.target.value)}
                    className="h-10 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#202124] focus:border-[#E85D35] focus:outline-none"
                  >
                    <option value="ALL">All Outlets</option>
                    {allBrandOutlets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}{o.isActive === false ? ' (Inactive)' : ''}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter history by category"
                    value={historyCategoryFilter}
                    onChange={(e) =>
                      setHistoryCategoryFilter(e.target.value as AuditCategoryFilter)
                    }
                    className="h-10 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#202124] focus:border-[#E85D35] focus:outline-none"
                  >
                    <option value="ALL">All Categories</option>
                    <option value="OUTLET">Outlets</option>
                    <option value="FLOOR">Floors & Tables</option>
                    <option value="MENU">Menu & Discounts</option>
                    <option value="INVENTORY">Inventory</option>
                    <option value="STAFF">Staff</option>
                    <option value="ORDER">Orders & Cancellations</option>
                  </select>
                </div>
              </div>

              <div className="mt-3 overflow-x-auto rounded-lg border border-[#E5E7EB]">
                {filteredAuditLogs.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#737780]">
                    No entries found.
                  </div>
                ) : (
                  <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E7EB] bg-[#F5F6F8] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                        <th className="px-3.5 py-2.5">Time</th>
                        <th className="px-3.5 py-2.5">Type</th>
                        <th className="px-3.5 py-2.5">Outlet</th>
                        <th className="px-3.5 py-2.5">Change</th>
                        <th className="px-3.5 py-2.5">By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {filteredAuditLogs.map((entry) => {
                        const catMeta = AUDIT_CATEGORY_META[entry.category];
                        return (
                          <tr key={entry.id} className="hover:bg-[#FAFAFB]">
                            <td className="px-3.5 py-2.5 font-mono text-[11px] text-[#737780] tabular-nums whitespace-nowrap">
                              {formatTimeIST(entry.createdAt)}
                            </td>
                            <td className="px-3.5 py-2.5 whitespace-nowrap">
                              <span
                                className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold ${catMeta.badgeClass}`}
                              >
                                {catMeta.label}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 font-medium text-[#202124] whitespace-nowrap">
                              {getOutletLabel(entry.outletId)}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <div className="font-semibold text-[#202124]">{entry.action}</div>
                              {entry.detail && (
                                <div className="text-[11px] text-[#737780]">{entry.detail}</div>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5 text-[#202124] whitespace-nowrap">
                              {entry.actorName}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
                    Invoice Series
                  </h2>
                  <Receipt className="h-4 w-4 text-[#737780]" />
                </div>
                <div className="mt-3 space-y-2">
                  {outlets.map((o) => (
                    <div
                      key={o.id}
                      className="flex items-center justify-between rounded-lg border border-[#ECEEF2] bg-[#F5F6F8] px-3 py-2.5 text-xs"
                    >
                      <span className="font-semibold text-[#202124]">{o.name}</span>
                      <span className="font-mono text-[#737780]">{o.code}-BILL-{new Date().getFullYear()}-0000XX</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                <h2 className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
                  Dish GST Rates ({allMenuItems.length})
                </h2>

                <div className="mt-3 grid max-h-[220px] grid-cols-2 gap-1.5 overflow-y-auto pr-1 dine-scroll">
                  {allMenuItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between rounded-lg border border-[#ECEEF2] px-2.5 py-2 text-xs"
                    >
                      <span className="truncate font-medium text-[#202124]">{item.name}</span>
                      <span className="ml-2 shrink-0 font-mono font-semibold text-[#737780]">
                        {item.gstRate}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Outlet Modal */}
      {editingOutlet && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveOutletEdit}
            className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#202124]">
                  Edit Outlet
                </h2>
                <p className="mt-0.5 text-xs text-[#737780]">
                  Update restaurant name, city, short code, or active status.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingOutlet(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#202124]">Outlet Name</label>
                <input
                  type="text"
                  required
                  value={editOutletName}
                  onChange={(e) => setEditOutletName(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#202124] focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#202124]">City</label>
                  <input
                    type="text"
                    required
                    value={editOutletCity}
                    onChange={(e) => setEditOutletCity(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#202124] focus:border-[#E85D35] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#202124]">Short Code</label>
                  <input
                    type="text"
                    required
                    maxLength={5}
                    value={editOutletCode}
                    onChange={(e) =>
                      setEditOutletCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] px-3 font-mono text-sm uppercase text-[#202124] focus:border-[#E85D35] focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2.5 text-xs">
                <span className="font-medium text-[#202124]">Outlet Active</span>
                <input
                  type="checkbox"
                  checked={editOutletActive}
                  onChange={(e) => setEditOutletActive(e.target.checked)}
                  className="h-4 w-4 accent-[#E85D35]"
                />
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingOutlet(null)}
                className="h-10 rounded-lg border border-[#E5E7EB] px-4 text-xs font-medium text-[#202124] hover:bg-[#F5F6F8]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white hover:bg-[#D44E28]"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Outlet Confirmation Modal */}
      {deleteOutletTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#202124]">
                Delete {deleteOutletTarget.name}?
              </h2>
              <button
                type="button"
                onClick={() => setDeleteOutletTarget(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#737780]">
              This will permanently remove {deleteOutletTarget.name}, its floors, tables, stock
              balances, and staff assigned only to this outlet.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteOutletTarget(null)}
                className="h-10 rounded-lg border border-[#E5E7EB] px-4 text-xs font-medium text-[#202124] hover:bg-[#F5F6F8]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteOutlet}
                className="h-10 rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white hover:bg-[#D44E28]"
              >
                Delete Outlet
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Staff Confirmation Modal */}
      {deleteStaffTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#202124]">
                Delete {deleteStaffTarget.name}?
              </h2>
              <button
                type="button"
                onClick={() => setDeleteStaffTarget(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#737780]">
              {deleteStaffTarget.roleLabel} ({deleteStaffTarget.email}) will be permanently removed
              and will no longer be able to sign in. Past orders, KOTs, and bills stay preserved in
              records.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingStaff}
                onClick={() => setDeleteStaffTarget(null)}
                className="h-10 rounded-lg border border-[#E5E7EB] px-4 text-xs font-medium text-[#202124] hover:bg-[#F5F6F8] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingStaff}
                onClick={handleConfirmDeleteStaff}
                className="h-10 rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white hover:bg-[#D44E28] disabled:opacity-50"
              >
                {isDeletingStaff ? 'Deleting...' : 'Delete Staff'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Staff Modal */}
      {editingStaff && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveStaffEdit}
            className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#202124]">
                  Edit Staff Account
                </h2>
                <p className="mt-0.5 text-xs text-[#737780]">{editingStaff.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#202124]">Full Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={editStaffName}
                  onChange={(e) => setEditStaffName(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#202124] focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202124]">Role</label>
                <select
                  value={editStaffRole}
                  onChange={(e) => setEditStaffRole(e.target.value as UserRole)}
                  className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#202124] focus:border-[#E85D35] focus:outline-none"
                >
                  <option value="OUTLET_STAFF">Outlet Staff (POS)</option>
                  <option value="KITCHEN_STAFF">Kitchen Staff (KDS)</option>
                  <option value="BRAND_ADMIN">Brand Admin</option>
                </select>
              </div>

              {editStaffRole !== 'BRAND_ADMIN' && (
                <div>
                  <label className="block text-xs font-medium text-[#202124]">
                    Assigned Restaurants
                  </label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {outlets.map((o) => {
                      const checked = editStaffOutletIds.includes(o.id);
                      return (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() =>
                            setEditStaffOutletIds((prev) =>
                              prev.includes(o.id)
                                ? prev.filter((id) => id !== o.id)
                                : [...prev, o.id],
                            )
                          }
                          className={`h-8 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                            checked
                              ? 'border-[#202124] bg-[#202124] text-white'
                              : 'border-[#E5E7EB] bg-white text-[#737780] hover:text-[#202124]'
                          }`}
                        >
                          {o.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#202124]">
                    New Password (Optional)
                  </label>
                  <input
                    type="text"
                    minLength={6}
                    value={editStaffPassword}
                    onChange={(e) => setEditStaffPassword(e.target.value)}
                    placeholder="Leave blank to keep"
                    className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] px-3 font-mono text-xs text-[#202124] focus:border-[#E85D35] focus:outline-none"
                  />
                </div>
                {editStaffRole !== 'BRAND_ADMIN' && (
                  <div>
                    <label className="block text-xs font-medium text-[#202124]">
                      Reset Lock PIN (4 digits)
                    </label>
                    <input
                      type="text"
                      maxLength={4}
                      pattern="\d{4}"
                      value={editStaffPin}
                      onChange={(e) =>
                        setEditStaffPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                      }
                      placeholder="Leave blank to keep"
                      className="mt-1 h-10 w-full rounded-lg border border-[#E5E7EB] px-3 font-mono text-xs text-[#202124] focus:border-[#E85D35] focus:outline-none"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={isSavingStaff}
                onClick={() => setEditingStaff(null)}
                className="h-10 rounded-lg border border-[#E5E7EB] px-4 text-xs font-medium text-[#202124] hover:bg-[#F5F6F8] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingStaff}
                className="h-10 rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white hover:bg-[#D44E28] disabled:opacity-50"
              >
                {isSavingStaff ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
