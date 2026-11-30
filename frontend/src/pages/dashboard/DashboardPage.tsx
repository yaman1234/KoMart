import { useState, useMemo } from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogTitle,
  Grid,
  IconButton,
  Typography,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Skeleton,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import PointOfSaleIcon from '@mui/icons-material/PointOfSale';
import AddIcon from '@mui/icons-material/Add';
import AssessmentIcon from '@mui/icons-material/Assessment';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import CallReceivedIcon from '@mui/icons-material/CallReceived';
import CallMadeIcon from '@mui/icons-material/CallMade';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import PaymentsIcon from '@mui/icons-material/Payments';
import PhoneAndroidIcon from '@mui/icons-material/PhoneAndroid';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import PunchClockIcon from '@mui/icons-material/PunchClock';
import AssignmentTurnedInIcon from '@mui/icons-material/AssignmentTurnedIn';
import type { ReactNode } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { useNavigate } from 'react-router-dom';
import { useAttendanceSummary } from '@/hooks/useAttendance';
import { useChecklistsOverview } from '@/hooks/useChecklists';
import { useStoreSettings } from '@/hooks/useSettings';
import { StatCard } from '@/components/common/StatCard';
import { DashboardChartCard, type ChartViewMode } from '@/components/charts/DashboardChartCard';
import {
  useDashboardStats,
  useDashboardKpi,
  useDayWiseTransactions,
  useDashboardCashFlow,
  useOperationalExpenses,
  useTopProfitProducts,
  useTopSoldProducts,
  useSalesCollection,
  useKpiFlow,
  type KpiFlowMetric,
} from '@/hooks/useDashboard';
import { useAuthStore } from '@/store';
import { formatCurrency, canViewAdminReports } from '@/utils';
import { useFormatDate } from '@/hooks/useFormatDate';
import { useAllPurchaseReturns } from '@/hooks/usePurchaseReturns';

const PIE_COLORS = ['#0d7377', '#14919b', '#2a9d8f', '#e9c46a', '#f4a261', '#e76f51', '#264653'];

type WalletMethod = 'cash' | 'bank' | 'esewa';

const WALLET_LABELS: Record<WalletMethod, string> = {
  cash: 'Cash',
  bank: 'Bank',
  esewa: 'eSewa',
};

const KPI_FLOW_TITLES: Record<KpiFlowMetric, string> = {
  sales: 'Sales',
  purchase: 'Purchase',
  receivables: 'Receivables',
  payables: 'Payables',
  cash: 'Cash Inflow / Outflow',
  bank: 'Bank Inflow / Outflow',
  esewa: 'eSewa Inflow / Outflow',
};

const KPI_FLOW_SERIES: Record<KpiFlowMetric, { inflow: string; outflow: string }> = {
  sales: { inflow: 'Sales', outflow: '—' },
  purchase: { inflow: '—', outflow: 'Purchase paid' },
  receivables: { inflow: 'Refunds received', outflow: '—' },
  payables: { inflow: '—', outflow: 'Payments' },
  cash: { inflow: 'Inflow', outflow: 'Outflow' },
  bank: { inflow: 'Inflow', outflow: 'Outflow' },
  esewa: { inflow: 'Inflow', outflow: 'Outflow' },
};

const WALLET_ICONS: Record<WalletMethod, ReactNode> = {
  cash: <PaymentsIcon sx={{ fontSize: 14 }} />,
  bank: <AccountBalanceIcon sx={{ fontSize: 14 }} />,
  esewa: <PhoneAndroidIcon sx={{ fontSize: 14 }} />,
};

function KpiTile({
  title,
  main,
  sub,
  loading,
  icon,
  onClick,
  gradient = 'linear-gradient(135deg, rgba(13,115,119,0.18) 0%, rgba(13,115,119,0.04) 100%)',
}: {
  title: string;
  main: string;
  sub: string;
  loading?: boolean;
  icon: ReactNode;
  onClick?: () => void;
  gradient?: string;
}) {
  return (
    <Card
      sx={{
        height: '100%',
        background: gradient,
        cursor: onClick ? 'pointer' : 'default',
        transition: 'box-shadow 0.15s',
        '&:hover': onClick ? { boxShadow: 4 } : undefined,
      }}
      onClick={onClick}
    >
      <CardContent sx={{ py: 1.5, px: 2, '&:last-child': { pb: 1.5 } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Box sx={{ display: 'flex', color: 'action.active', lineHeight: 0 }}>{icon}</Box>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, letterSpacing: 0.4 }}>
            {title}
          </Typography>
        </Box>
        {loading ? (
          <Skeleton width="70%" height={32} />
        ) : (
          <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.2, my: 0.5 }}>
            {main}
          </Typography>
        )}
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
          {loading ? '…' : sub}
        </Typography>
      </CardContent>
    </Card>
  );
}

function CashWalletTile({
  total,
  cash,
  bank,
  esewa,
  loading,
  onSelect,
}: {
  total: number;
  cash: number;
  bank: number;
  esewa: number;
  loading?: boolean;
  onSelect: (method: WalletMethod) => void;
}) {
  const rows: { method: WalletMethod; amount: number }[] = [
    { method: 'cash', amount: cash },
    { method: 'bank', amount: bank },
    { method: 'esewa', amount: esewa },
  ];

  return (
    <Card sx={{ height: '100%', background: 'linear-gradient(135deg, rgba(99,60,180,0.18) 0%, rgba(99,60,180,0.04) 100%)' }}>
      <CardContent sx={{ py: 1.5, px: 2, '&:last-child': { pb: 1.5 } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Box sx={{ display: 'flex', color: 'action.active', lineHeight: 0 }}>
            <AccountBalanceIcon fontSize="small" />
          </Box>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, letterSpacing: 0.4 }}>
            Cash / Bank / eSewa
          </Typography>
        </Box>
        {loading ? (
          <Skeleton width="70%" height={32} />
        ) : (
          <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.2, my: 0.5 }}>
            {formatCurrency(total)}
          </Typography>
        )}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
          {rows.map(({ method, amount }) => (
            <Box
              key={method}
              component="button"
              type="button"
              onClick={() => onSelect(method)}
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                border: 0,
                bgcolor: 'transparent',
                p: 0.25,
                m: 0,
                cursor: 'pointer',
                borderRadius: 0.5,
                textAlign: 'left',
                color: 'text.secondary',
                '&:hover': { bgcolor: 'action.hover', color: 'primary.main' },
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                {WALLET_ICONS[method]}
                <Typography variant="caption" sx={{ fontWeight: 600 }}>
                  {WALLET_LABELS[method]}
                </Typography>
              </Box>
              <Typography variant="caption" sx={{ fontWeight: 600 }}>
                {loading ? '…' : formatCurrency(amount)}
              </Typography>
            </Box>
          ))}
        </Box>
      </CardContent>
    </Card>
  );
}

function FlowSeriesChart({
  mode,
  height,
  data,
  inflowLabel = 'Inflow',
  outflowLabel = 'Outflow',
}: {
  mode: ChartViewMode;
  height: number;
  data: { date: string; inflow: number; outflow: number }[];
  inflowLabel?: string;
  outflowLabel?: string;
}) {
  if (mode === 'pie') {
    const inflow = data.reduce((s, d) => s + d.inflow, 0);
    const outflow = data.reduce((s, d) => s + d.outflow, 0);
    const pieData = [
      { name: inflowLabel, amount: inflow },
      { name: outflowLabel, amount: outflow },
    ].filter((d) => d.amount > 0 || (inflow === 0 && outflow === 0 && d.name === inflowLabel));
    return (
      <ResponsiveContainer width="100%" height={height}>
        <PieChart>
          <Pie
            data={pieData.length ? pieData : [{ name: inflowLabel, amount: 0 }]}
            dataKey="amount"
            nameKey="name"
            cx="50%"
            cy="50%"
            outerRadius={Math.min(height / 2.8, 120)}
            label={(props: { name?: string; percent?: number }) =>
              `${props.name ?? ''} ${((props.percent ?? 0) * 100).toFixed(0)}%`
            }
          >
            <Cell fill="#2a9d8f" />
            <Cell fill="#e76f51" />
          </Pie>
          <Tooltip formatter={(v) => formatCurrency(Number(v))} />
        </PieChart>
      </ResponsiveContainer>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(d) => d.slice(5)} />
        <YAxis tick={{ fontSize: 11 }} />
        <Tooltip formatter={(v) => formatCurrency(Number(v))} />
        <Legend />
        <Area type="monotone" dataKey="inflow" name={inflowLabel} stroke="#2a9d8f" fill="#2a9d8f55" />
        <Area type="monotone" dataKey="outflow" name={outflowLabel} stroke="#e76f51" fill="#e76f5155" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

function CategoricalChart({
  mode,
  height,
  data,
  nameKey,
  valueKey,
  barColor = '#0d7377',
  valueIsCurrency = true,
}: {
  mode: ChartViewMode;
  height: number;
  data: Record<string, string | number>[];
  nameKey: string;
  valueKey: string;
  barColor?: string;
  valueIsCurrency?: boolean;
}) {
  const fmt = (v: number) => (valueIsCurrency ? formatCurrency(v) : String(v));
  if (mode === 'pie') {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <PieChart>
          <Pie
            data={data}
            dataKey={valueKey}
            nameKey={nameKey}
            cx="50%"
            cy="50%"
            outerRadius={Math.min(height / 2.8, 100)}
            label={(props: { name?: string; percent?: number }) =>
              `${props.name ?? ''} ${((props.percent ?? 0) * 100).toFixed(0)}%`
            }
          >
            {data.map((_, i) => (
              <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip formatter={(v) => fmt(Number(v))} />
        </PieChart>
      </ResponsiveContainer>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey={nameKey} tick={{ fontSize: 11 }} />
        <YAxis tick={{ fontSize: 11 }} />
        <Tooltip formatter={(v) => fmt(Number(v))} />
        <Bar dataKey={valueKey} fill={barColor} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

function TodaySalesTile({
  data,
  loading,
  today,
  onNavigate,
}: {
  data?: {
    todaySale: number;
    todayCashSale: number;
    todayBankSale: number;
    todayEsewaSale: number;
  };
  loading: boolean;
  today: string;
  onNavigate: (path: string) => void;
}) {
  const rows: { label: string; method: 'cash' | 'esewa' | 'bank'; amount: number; icon: ReactNode }[] = [
    { label: 'Cash', method: 'cash', amount: data?.todayCashSale ?? 0, icon: <PaymentsIcon sx={{ fontSize: 14 }} /> },
    { label: 'eSewa', method: 'esewa', amount: data?.todayEsewaSale ?? 0, icon: <PhoneAndroidIcon sx={{ fontSize: 14 }} /> },
    { label: 'Bank', method: 'bank', amount: data?.todayBankSale ?? 0, icon: <AccountBalanceIcon sx={{ fontSize: 14 }} /> },
  ];

  return (
    <Card
      sx={{
        height: '100%',
        background: 'linear-gradient(135deg, rgba(16,185,129,0.18) 0%, rgba(16,185,129,0.04) 100%)',
        cursor: 'pointer',
        transition: 'box-shadow 0.15s',
        '&:hover': { boxShadow: 4 },
      }}
      onClick={() => onNavigate(`/sales?startDate=${today}&endDate=${today}&status=completed`)}
    >
      <CardContent sx={{ py: 1.5, px: 2, '&:last-child': { pb: 1.5 } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Box sx={{ display: 'flex', color: 'action.active', lineHeight: 0 }}>
            <PointOfSaleIcon fontSize="small" />
          </Box>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, letterSpacing: 0.4 }}>
            Today Sale
          </Typography>
        </Box>
        {loading ? (
          <Skeleton width="70%" height={32} />
        ) : (
          <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.2, my: 0.5 }}>
            {formatCurrency(data?.todaySale ?? 0)}
          </Typography>
        )}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
          {rows.map((row) => (
            <Box
              key={row.method}
              component="button"
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onNavigate(`/sales?startDate=${today}&endDate=${today}&paymentMethod=${row.method}&status=completed`);
              }}
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                border: 0,
                bgcolor: 'transparent',
                p: 0.25,
                m: 0,
                cursor: 'pointer',
                borderRadius: 0.5,
                textAlign: 'left',
                color: 'text.secondary',
                '&:hover': { bgcolor: 'action.hover', color: 'primary.main', '& .nav-arrow': { opacity: 1 } },
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                {row.icon}
                <Typography variant="caption" sx={{ fontWeight: 600 }}>{row.label}</Typography>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Typography variant="caption" sx={{ fontWeight: 600 }}>
                  {loading ? '…' : formatCurrency(row.amount)}
                </Typography>
                <ArrowForwardIcon className="nav-arrow" sx={{ fontSize: 11, opacity: 0, transition: 'opacity 0.15s' }} />
              </Box>
            </Box>
          ))}
        </Box>
      </CardContent>
    </Card>
  );
}

function TodayExpenseTile({
  data,
  loading,
  today,
  onNavigate,
}: {
  data?: {
    todayExpense: number;
    todayCashExpense: number;
    todayBankExpense: number;
    todayEsewaExpense: number;
  };
  loading: boolean;
  today: string;
  onNavigate: (path: string) => void;
}) {
  const rows: { label: string; method: string; amount: number; icon: ReactNode }[] = [
    { label: 'Cash', method: 'cash', amount: data?.todayCashExpense ?? 0, icon: <PaymentsIcon sx={{ fontSize: 14 }} /> },
    { label: 'eSewa', method: 'esewa', amount: data?.todayEsewaExpense ?? 0, icon: <PhoneAndroidIcon sx={{ fontSize: 14 }} /> },
    { label: 'Bank', method: 'bank', amount: data?.todayBankExpense ?? 0, icon: <AccountBalanceIcon sx={{ fontSize: 14 }} /> },
  ];

  return (
    <Card
      sx={{
        height: '100%',
        background: 'linear-gradient(135deg, rgba(239,68,68,0.22) 0%, rgba(239,68,68,0.05) 100%)',
        cursor: 'pointer',
        transition: 'box-shadow 0.15s',
        '&:hover': { boxShadow: 4 },
      }}
      onClick={() => onNavigate(`/expenses?startDate=${today}&endDate=${today}`)}
    >
      <CardContent sx={{ py: 1.5, px: 2, '&:last-child': { pb: 1.5 } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Box sx={{ display: 'flex', color: 'action.active', lineHeight: 0 }}>
            <ReceiptLongIcon fontSize="small" />
          </Box>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, letterSpacing: 0.4 }}>
            Today Expense
          </Typography>
        </Box>
        {loading ? (
          <Skeleton width="70%" height={32} />
        ) : (
          <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.2, my: 0.5 }}>
            {formatCurrency(data?.todayExpense ?? 0)}
          </Typography>
        )}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
          {rows.map((row) => (
            <Box
              key={row.method}
              component="button"
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onNavigate(`/expenses?startDate=${today}&endDate=${today}&paymentMethod=${row.method}`);
              }}
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                border: 0,
                bgcolor: 'transparent',
                p: 0.25,
                m: 0,
                cursor: 'pointer',
                borderRadius: 0.5,
                textAlign: 'left',
                color: 'text.secondary',
                '&:hover': { bgcolor: 'action.hover', color: 'error.main', '& .nav-arrow': { opacity: 1 } },
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                {row.icon}
                <Typography variant="caption" sx={{ fontWeight: 600 }}>{row.label}</Typography>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Typography variant="caption" sx={{ fontWeight: 600 }}>
                  {loading ? '…' : formatCurrency(row.amount)}
                </Typography>
                <ArrowForwardIcon className="nav-arrow" sx={{ fontSize: 11, opacity: 0, transition: 'opacity 0.15s' }} />
              </Box>
            </Box>
          ))}
        </Box>
      </CardContent>
    </Card>
  );
}

function DayWiseTransactionsSection({
  data,
  loading,
  dateLabel,
  onNavigate,
}: {
  data?: {
    todaySale: number;
    todayCashSale: number;
    todayBankSale: number;
    todayEsewaSale: number;
    todayExpense: number;
    todayCashExpense: number;
    todayBankExpense: number;
    todayEsewaExpense: number;
  };
  loading: boolean;
  dateLabel: string;
  onNavigate: (path: string) => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Box sx={{ mb: 2 }}>
      <Typography variant="h6" sx={{ fontWeight: 700, mb: 1.25 }}>
        Day Wise Transactions
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: -0.75, mb: 1.25 }}>
        {dateLabel}
      </Typography>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
          gap: 1.5,
        }}
      >
        <TodaySalesTile data={data} loading={loading} today={today} onNavigate={onNavigate} />
        <TodayExpenseTile data={data} loading={loading} today={today} onNavigate={onNavigate} />
      </Box>
    </Box>
  );
}

export function DashboardPage() {
  const navigate = useNavigate();
  const formatDate = useFormatDate();
  const today = new Date().toISOString().slice(0, 10);
  const user = useAuthStore((s) => s.user);
  const isAdminOrManager = canViewAdminReports(user?.role);
  const [kpiMetric, setKpiMetric] = useState<KpiFlowMetric | null>(null);

  const { data: stats, isLoading: statsLoading } = useDashboardStats(!isAdminOrManager);
  const { data: kpi, isLoading: kpiLoading } = useDashboardKpi(isAdminOrManager);
  const { data: dayWiseTransactions, isLoading: dayWiseTransactionsLoading } = useDayWiseTransactions();
  const { data: cashFlow = [], isLoading: cashFlowLoading } = useDashboardCashFlow(30, isAdminOrManager);
  const { data: opex = [], isLoading: opexLoading } = useOperationalExpenses(30, isAdminOrManager);
  const { data: storeSettings } = useStoreSettings();
  const attendanceEnabled = storeSettings?.attendanceConfig?.attendanceEnabled !== false;
  const { data: attendanceSummary, isLoading: attendanceLoading } = useAttendanceSummary(
    undefined,
    isAdminOrManager && attendanceEnabled,
  );
  const { data: checklistsOverview, isLoading: checklistsLoading } = useChecklistsOverview(
    undefined,
    isAdminOrManager,
  );

  const checklistStats = useMemo(() => {
    if (!checklistsOverview || !Array.isArray(checklistsOverview) || checklistsOverview.length === 0) {
      return { rate: 0, totalItems: 0, completedItems: 0, totalChecklists: 0 };
    }
    const totalItems = checklistsOverview.reduce((acc, c) => acc + (c?.totalItemsCount || 0), 0);
    const completedItems = checklistsOverview.reduce((acc, c) => acc + (c?.completedItemsCount || 0), 0);
    const rate = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;
    return { rate, totalItems, completedItems, totalChecklists: checklistsOverview.length };
  }, [checklistsOverview]);
  const { data: topProfit = [], isLoading: profitLoading } = useTopProfitProducts(30, 6, isAdminOrManager);
  const { data: topSold = [], isLoading: soldLoading } = useTopSoldProducts(30, 6, isAdminOrManager);
  const { data: salesCollection = [], isLoading: scLoading } = useSalesCollection(30, isAdminOrManager);
  const { data: kpiFlow = [], isLoading: kpiFlowLoading } = useKpiFlow(kpiMetric);
  const { data: openReceivables } = useAllPurchaseReturns(
    {
      status: 'requested',
      settlementType: 'refund',
      page: 1,
      pageSize: 10,
    },
    isAdminOrManager && kpiMetric === 'receivables',
  );
  const openReceivableRows = openReceivables?.data ?? [];

  const allQuickActions = [
    { label: 'New Sale', icon: <PointOfSaleIcon />, path: '/pos', adminOnly: false },
    { label: 'Add Product', icon: <AddIcon />, path: '/products/new', adminOnly: true },
    { label: 'Expenses', icon: <ReceiptLongIcon />, path: '/expenses', adminOnly: true },
    { label: 'Purchase Orders', icon: <LocalShippingIcon />, path: '/purchase-orders', adminOnly: true },
    { label: 'Day Cash Book', icon: <AccountBalanceWalletIcon />, path: '/reports/daily', adminOnly: true },
    { label: 'Accounts', icon: <AccountBalanceWalletIcon />, path: '/accounts', adminOnly: true },
    { label: 'Floor Roster', icon: <PunchClockIcon />, path: '/attendance', adminOnly: false, requiresAttendance: true },
    { label: 'Checklists', icon: <AssignmentTurnedInIcon />, path: '/checklists', adminOnly: false },
    { label: 'View Reports', icon: <AssessmentIcon />, path: '/reports', adminOnly: true },
  ];
  const quickActions = allQuickActions.filter(
    (a) => (!a.adminOnly || isAdminOrManager) && (!('requiresAttendance' in a && a.requiresAttendance) || attendanceEnabled),
  );

  if (!isAdminOrManager) {
    return (
      <Box>
        <DayWiseTransactionsSection data={dayWiseTransactions} loading={dayWiseTransactionsLoading} dateLabel={formatDate(today)} onNavigate={navigate} />
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, sm: 6, md: 4 }}>
            <StatCard
              title="Today's Sales"
              value={formatCurrency(stats?.todaySales ?? 0)}
              loading={statsLoading}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 8 }}>
            <Card sx={{ background: 'linear-gradient(135deg, rgba(233,196,106,0.15) 0%, rgba(233,196,106,0.04) 100%)' }}>
              <CardContent>
                <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>Quick Links</Typography>
                <List dense>
                  {quickActions.map((a) => (
                    <ListItemButton key={a.path} onClick={() => navigate(a.path)}>
                      <ListItemIcon sx={{ minWidth: 40 }}>{a.icon}</ListItemIcon>
                      <ListItemText primary={a.label} />
                    </ListItemButton>
                  ))}
                </List>
              </CardContent>
            </Card>
          </Grid>
        </Grid>
      </Box>
    );
  }

  const opexChart = opex.map((r) => ({
    name: r.name.replace(/_/g, ' '),
    amount: r.amount,
  }));
  const profitChart = topProfit.map((r) => ({ name: r.name, profit: r.profit }));
  const soldChart = topSold.map((r) => ({ name: r.name, qty: r.quantitySold }));

  return (
    <Box>
      <DayWiseTransactionsSection data={dayWiseTransactions} loading={dayWiseTransactionsLoading} dateLabel={formatDate(today)} onNavigate={navigate} />
      <Box
        sx={{
          pt: 0.5,
          pb: 1.5,
          mb: 2,
          display: 'grid',
          gridTemplateColumns: {
            xs: '1fr',
            sm: '1fr 1fr',
            md: 'repeat(5, minmax(0, 1fr))',
          },
          gap: 1.5,
        }}
      >
        <KpiTile
          title="Sales"
          icon={<TrendingUpIcon fontSize="small" />}
          main={formatCurrency(kpi?.sales.fiscalYear ?? 0)}
          sub={`Month ${formatCurrency(kpi?.sales.month ?? 0)} · Day ${formatCurrency(kpi?.sales.day ?? 0)}`}
          loading={kpiLoading}
          onClick={() => setKpiMetric('sales')}
          gradient="linear-gradient(135deg, rgba(16,185,129,0.22) 0%, rgba(16,185,129,0.05) 100%)"
        />
        <KpiTile
          title="Purchase"
          icon={<LocalShippingIcon fontSize="small" />}
          main={formatCurrency(kpi?.purchase.fiscalYear ?? 0)}
          sub={`Month ${formatCurrency(kpi?.purchase.month ?? 0)} · Day ${formatCurrency(kpi?.purchase.day ?? 0)}`}
          loading={kpiLoading}
          onClick={() => setKpiMetric('purchase')}
          gradient="linear-gradient(135deg, rgba(245,158,11,0.22) 0%, rgba(245,158,11,0.05) 100%)"
        />
        <KpiTile
          title="Receivables"
          icon={<CallReceivedIcon fontSize="small" />}
          main={formatCurrency(kpi?.receivables.outstanding ?? 0)}
          sub="Open supplier refunds — see Purchase Returns"
          loading={kpiLoading}
          onClick={() => setKpiMetric('receivables')}
          gradient="linear-gradient(135deg, rgba(59,130,246,0.22) 0%, rgba(59,130,246,0.05) 100%)"
        />
        <KpiTile
          title="Payables"
          icon={<CallMadeIcon fontSize="small" />}
          main={formatCurrency(kpi?.payables.outstanding ?? 0)}
          sub={`Month paid ${formatCurrency(kpi?.payables.monthPaid ?? 0)} · Day ${formatCurrency(kpi?.payables.dayPaid ?? 0)}`}
          loading={kpiLoading}
          onClick={() => setKpiMetric('payables')}
          gradient="linear-gradient(135deg, rgba(239,68,68,0.22) 0%, rgba(239,68,68,0.05) 100%)"
        />
        <CashWalletTile
          total={kpi?.cashBank.total ?? 0}
          cash={kpi?.cashBank.cash ?? 0}
          bank={kpi?.cashBank.bank ?? 0}
          esewa={kpi?.cashBank.esewa ?? 0}
          loading={kpiLoading}
          onSelect={(method) => setKpiMetric(method)}
        />
      </Box>

      <Dialog
        open={kpiMetric != null}
        onClose={() => setKpiMetric(null)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pr: 1 }}>
          {kpiMetric ? KPI_FLOW_TITLES[kpiMetric] : ''}
          <IconButton size="small" onClick={() => setKpiMetric(null)} aria-label="Close">
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Fiscal year start
            {kpi?.fiscalYearStart ? ` (${formatDate(kpi.fiscalYearStart)})` : ''} → today
          </Typography>
          {kpiMetric === 'receivables' && (
            <Box sx={{ mb: 2 }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                <Typography variant="subtitle2">Open supplier refunds (receivable)</Typography>
                <Button size="small" onClick={() => { setKpiMetric(null); navigate('/purchase-returns?status=requested'); }}>
                  Open list
                </Button>
              </Box>
              {openReceivableRows.length === 0 ? (
                <Typography variant="body2" color="text.secondary">No open receivables.</Typography>
              ) : (
                <List dense disablePadding>
                  {openReceivableRows.slice(0, 12).map((row) => (
                    <ListItemButton
                      key={row.id}
                      onClick={() => {
                        setKpiMetric(null);
                        navigate('/purchase-returns?status=requested');
                      }}
                    >
                      <ListItemText
                        primary={`${row.returnNumber} · ${row.supplierName || 'Supplier'}`}
                        secondary={`${row.returnDate} · due ${formatCurrency(row.amountOutstanding ?? row.totalAmount)}`}
                      />
                    </ListItemButton>
                  ))}
                </List>
              )}
            </Box>
          )}
          <DashboardChartCard
            title={kpiMetric ? KPI_FLOW_TITLES[kpiMetric] : 'KPI Flow'}
            loading={kpiFlowLoading}
            allowPie
            filename={`${kpiMetric ?? 'kpi'}-flow`}
            height={360}
          >
            {(mode, height) => (
              <FlowSeriesChart
                mode={mode}
                height={height}
                data={kpiFlow}
                inflowLabel={kpiMetric ? KPI_FLOW_SERIES[kpiMetric].inflow : 'Inflow'}
                outflowLabel={kpiMetric ? KPI_FLOW_SERIES[kpiMetric].outflow : 'Outflow'}
              />
            )}
          </DashboardChartCard>
        </DialogContent>
      </Dialog>

      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, md: 8 }}>
          <DashboardChartCard
            title="Cash Inflow / Outflow"
            loading={cashFlowLoading}
            allowPie={false}
            filename="cash-flow"
            height={300}
          >
            {(_mode, height) => (
              <ResponsiveContainer width="100%" height={height}>
                <AreaChart
                  data={cashFlow.map((d) => ({
                    ...d,
                    salesInflow: d.salesInflow ?? d.inflow,
                    returnInflow: d.returnInflow ?? 0,
                  }))}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(d) => d.slice(5)} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v) => formatCurrency(Number(v))} />
                  <Legend />
                  <Area type="monotone" dataKey="salesInflow" name="Sales" stroke="#2a9d8f" fill="#2a9d8f44" stackId="in" />
                  <Area type="monotone" dataKey="returnInflow" name="Supplier refunds" stroke="#3b82f6" fill="#3b82f644" stackId="in" />
                  <Area type="monotone" dataKey="outflow" name="Outflow" stroke="#e76f51" fill="#e76f5155" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </DashboardChartCard>
        </Grid>
        <Grid size={{ xs: 12, md: 4 }} sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Card sx={{ flex: 1, background: 'linear-gradient(135deg, rgba(233,196,106,0.15) 0%, rgba(233,196,106,0.04) 100%)' }}>
            <CardContent>
              <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>Quick Links</Typography>
              <List dense disablePadding>
                {quickActions.map((a) => (
                  <ListItemButton key={a.path} onClick={() => navigate(a.path)} sx={{ borderRadius: 1 }}>
                    <ListItemIcon sx={{ minWidth: 40 }}>{a.icon}</ListItemIcon>
                    <ListItemText primary={a.label} />
                  </ListItemButton>
                ))}
              </List>
              <Button
                fullWidth
                variant="outlined"
                sx={{ mt: 1 }}
                onClick={() => navigate('/pos')}
                startIcon={<PointOfSaleIcon />}
              >
                Open POS
              </Button>
            </CardContent>
          </Card>

          {/* Store Operations Snapshot Card */}
          <Card sx={{ borderRadius: 2, border: '1px solid', borderColor: 'divider' }}>
            <CardContent sx={{ pb: '16px !important' }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1, display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <PunchClockIcon fontSize="small" color="primary" /> Store Operations & Staff
              </Typography>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                {attendanceEnabled && (
                  <Box>
                    <Typography variant="caption" color="text.secondary">On Floor</Typography>
                    {attendanceLoading ? (
                      <Skeleton width={72} height={32} />
                    ) : (
                      <Typography variant="h6" sx={{ fontWeight: 700, color: 'success.main' }}>
                        {attendanceSummary?.onFloorCount ?? 0}
                        <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 0.5 }}>
                          / {attendanceSummary?.totalStaff ?? 0} staff
                        </Typography>
                      </Typography>
                    )}
                  </Box>
                )}
                <Box sx={{ textAlign: attendanceEnabled ? 'right' : 'left' }}>
                  <Typography variant="caption" color="text.secondary">Checklist Rate</Typography>
                  {checklistsLoading ? (
                    <Skeleton width={64} height={32} sx={{ ml: attendanceEnabled ? 'auto' : 0 }} />
                  ) : (
                    <Typography variant="h6" sx={{ fontWeight: 700, color: 'primary.main' }}>
                      {checklistStats.rate}%
                      <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 0.5 }}>
                        {checklistStats.totalChecklists === 0
                          ? '(no checklists)'
                          : `(${checklistStats.completedItems}/${checklistStats.totalItems})`}
                      </Typography>
                    </Typography>
                  )}
                </Box>
              </Box>
              <Box sx={{ display: 'flex', gap: 1, mt: 1.5 }}>
                {attendanceEnabled && (
                  <Button
                    size="small"
                    fullWidth
                    variant="outlined"
                    onClick={() => navigate('/attendance')}
                  >
                    Floor Roster
                  </Button>
                )}
                <Button
                  size="small"
                  fullWidth
                  variant="outlined"
                  onClick={() => navigate('/checklists')}
                >
                  Checklists
                </Button>
              </Box>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 6 }}>
          <DashboardChartCard title="Operational Expenses" loading={opexLoading} filename="opex">
            {(mode, height) => (
              <CategoricalChart mode={mode} height={height} data={opexChart} nameKey="name" valueKey="amount" />
            )}
          </DashboardChartCard>
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <DashboardChartCard title="Top 6 Profit Items" loading={profitLoading} filename="top-profit">
            {(mode, height) => (
              <CategoricalChart
                mode={mode}
                height={height}
                data={profitChart}
                nameKey="name"
                valueKey="profit"
                barColor="#264653"
              />
            )}
          </DashboardChartCard>
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <DashboardChartCard title="Top 6 Items Sold (30 Days)" loading={soldLoading} filename="top-sold">
            {(mode, height) => (
              <CategoricalChart
                mode={mode}
                height={height}
                data={soldChart}
                nameKey="name"
                valueKey="qty"
                barColor="#e9c46a"
                valueIsCurrency={false}
              />
            )}
          </DashboardChartCard>
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <DashboardChartCard
            title="Sales / Collection"
            loading={scLoading}
            allowPie={false}
            filename="sales-collection"
          >
            {(_mode, height) => (
              <ResponsiveContainer width="100%" height={height}>
                <BarChart data={salesCollection} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(d) => d.slice(5)} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v) => formatCurrency(Number(v))} />
                  <Legend />
                  <Bar dataKey="sales" name="Sales" fill="#0d7377" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="collection" name="Collection" fill="#e9c46a" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </DashboardChartCard>
        </Grid>
      </Grid>
    </Box>
  );
}
