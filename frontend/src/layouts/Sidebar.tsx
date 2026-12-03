import {
  Box,
  Collapse,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Toolbar,
  Tooltip,
  Typography,
  useTheme,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import MenuOpenIcon from '@mui/icons-material/MenuOpen';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { NavLink, useLocation } from 'react-router-dom';
import DashboardIcon from '@mui/icons-material/Dashboard';
import PointOfSaleIcon from '@mui/icons-material/PointOfSale';
import Inventory2Icon from '@mui/icons-material/Inventory2';
import WarehouseIcon from '@mui/icons-material/Warehouse';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import ReceiptIcon from '@mui/icons-material/Receipt';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import AssignmentReturnIcon from '@mui/icons-material/AssignmentReturn';
import PeopleIcon from '@mui/icons-material/People';
import AssessmentIcon from '@mui/icons-material/Assessment';
import NotificationsIcon from '@mui/icons-material/Notifications';
import SettingsIcon from '@mui/icons-material/Settings';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import BalanceIcon from '@mui/icons-material/Balance';
import PunchClockIcon from '@mui/icons-material/PunchClock';
import AssignmentTurnedInIcon from '@mui/icons-material/AssignmentTurnedIn';
import { NAV_ITEMS } from '@/constants';
import { AppBrand } from '@/components/common/AppBrand';
import { useUIStore, useAuthStore } from '@/store';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { useState } from 'react';
import type { UserRole } from '@/types';

const iconMap: Record<string, React.ReactNode> = {
  Dashboard: <DashboardIcon fontSize="small" />,
  PointOfSale: <PointOfSaleIcon fontSize="small" />,
  ReceiptLong: <ReceiptLongIcon fontSize="small" />,
  Inventory2: <Inventory2Icon fontSize="small" />,
  Warehouse: <WarehouseIcon fontSize="small" />,
  LocalShipping: <LocalShippingIcon fontSize="small" />,
  Receipt: <ReceiptIcon fontSize="small" />,
  AssignmentReturn: <AssignmentReturnIcon fontSize="small" />,
  People: <PeopleIcon fontSize="small" />,
  Assessment: <AssessmentIcon fontSize="small" />,
  Notifications: <NotificationsIcon fontSize="small" />,
  Settings: <SettingsIcon fontSize="small" />,
  AccountBalance: <AccountBalanceIcon fontSize="small" />,
  AccountBalanceWallet: <AccountBalanceWalletIcon fontSize="small" />,
  FactCheck: <FactCheckIcon fontSize="small" />,
  Balance: <BalanceIcon fontSize="small" />,
  PunchClock: <PunchClockIcon fontSize="small" />,
  AssignmentTurnedIn: <AssignmentTurnedInIcon fontSize="small" />,
};

/** Mobile temporary drawer / desktop permanent drawer width (expanded) */
const DRAWER_WIDTH = 260;
/** Desktop collapsed rail (icon + tiny label) width */
const DRAWER_RAIL = 96;
/** Kept for POS cart collapsed width */
const DRAWER_COLLAPSED = 72;

export function Sidebar() {
  const theme = useTheme();
  const location = useLocation();
  const isMobile = useIsMobile();
  const { sidebarOpen, setSidebarOpen, sidebarCollapsed, toggleSidebarCollapsed } = useUIStore();
  const user = useAuthStore((s) => s.user);
  const userRole = (user?.role ?? 'cashier') as UserRole;

  const visibleNavItems = NAV_ITEMS.filter((item) =>
    (item.roles as readonly string[]).includes(userRole),
  );

  /** Preserve NAV_ITEMS order, grouped by consecutive `group` values */
  const visibleGroups = visibleNavItems.reduce<
    Array<{ group: string; items: typeof visibleNavItems }>
  >((acc, item) => {
    const last = acc[acc.length - 1];
    if (last && last.group === item.group) {
      last.items.push(item);
    } else {
      acc.push({ group: item.group, items: [item] });
    }
    return acc;
  }, []);

  // Track which group contains the currently active route so we can auto-open it
  const activeGroup = visibleNavItems.find((item) =>
    location.pathname.startsWith(item.path),
  )?.group ?? '';

  // Collapsed state per group — default: all open except those with no active child
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    try {
      const stored = sessionStorage.getItem('sidebar_collapsed_groups');
      return stored ? (JSON.parse(stored) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });

  const toggleGroup = (group: string) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [group]: !prev[group] };
      try { sessionStorage.setItem('sidebar_collapsed_groups', JSON.stringify(next)); } catch { /* noop */ }
      return next;
    });
  };

  const isGroupOpen = (group: string) =>
    // Always open if it contains the active route; otherwise respect collapsed state
    group === activeGroup ? true : !collapsedGroups[group];

  // ── Rail view (collapsed) — icon + short label, same as the old desktop rail
  const railDrawer = (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <Toolbar sx={{ px: 0.5, minHeight: { xs: 64, sm: 64 }, justifyContent: 'center' }}>
        <AppBrand logoSize={36} showName={false} direction="column" />
      </Toolbar>
      <Divider />
      {/* Expand button */}
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 0.75 }}>
        <Tooltip title="Expand sidebar" placement="right">
          <IconButton size="small" onClick={toggleSidebarCollapsed} aria-label="Expand sidebar">
            <ChevronRightIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
      <Divider />
      <List sx={{ flex: 1, px: 0.5, py: 1, overflowY: 'auto', overflowX: 'hidden' }} disablePadding>
        {visibleGroups.map(({ group, items }) => (
          <Box key={group}>
            {/* thin divider between groups */}
            <Box sx={{ mx: 1, my: 0.75, height: '1px', bgcolor: 'divider' }} />
            {items.map((item) => {
              const active = location.pathname.startsWith(item.path);
              return (
                <ListItem key={item.path} disablePadding sx={{ mb: 0.5, display: 'block' }}>
                  <Tooltip title={`${group} › ${item.label}`} placement="right">
                    <ListItemButton
                      component={NavLink}
                      to={item.path}
                      selected={active}
                      sx={{
                        borderRadius: 2,
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        px: 0.5,
                        py: 1,
                        minHeight: 56,
                        gap: 0.25,
                        '&.Mui-selected': {
                          bgcolor: 'primary.main',
                          color: 'primary.contrastText',
                          '& .MuiListItemIcon-root': { color: 'primary.contrastText' },
                          '&:hover': { bgcolor: 'primary.dark' },
                        },
                      }}
                    >
                      <ListItemIcon sx={{ minWidth: 0, color: active ? 'inherit' : 'text.secondary', justifyContent: 'center' }}>
                        {iconMap[item.icon]}
                      </ListItemIcon>
                      <Typography
                        variant="caption"
                        sx={{
                          fontSize: '0.6rem',
                          fontWeight: active ? 600 : 500,
                          lineHeight: 1.15,
                          textAlign: 'center',
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                          width: '100%',
                          px: 0.25,
                        }}
                      >
                        {item.label}
                      </Typography>
                    </ListItemButton>
                  </Tooltip>
                </ListItem>
              );
            })}
          </Box>
        ))}
      </List>
    </Box>
  );

  // ── Grouped accordion drawer (expanded) ───────────────────────────────────
  const groupedDrawer = (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Toolbar sx={{ px: 2, minHeight: { xs: 64, sm: 64 }, display: 'flex', alignItems: 'center', gap: 1 }}>
        <AppBrand logoSize={44} showName direction="row" />
        {/* Collapse button — desktop only (mobile has its own close behaviour) */}
        {!isMobile && (
          <Tooltip title="Collapse sidebar">
            <IconButton size="small" onClick={toggleSidebarCollapsed} aria-label="Collapse sidebar" sx={{ ml: 'auto' }}>
              <MenuOpenIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </Toolbar>
      <Divider />
      <List sx={{ flex: 1, px: 1, py: 1.5, overflowY: 'auto' }} disablePadding>
        {visibleGroups.map(({ group, items }) => {
          const open = isGroupOpen(group);
          const hasActive = items.some((i) => location.pathname.startsWith(i.path));
          return (
            <Box key={group}>
              {/* Group header — clickable to toggle */}
              <ListItemButton
                onClick={() => toggleGroup(group)}
                sx={{
                  borderRadius: 2,
                  py: 0.75,
                  px: 1.5,
                  mb: 0.25,
                  '&:hover': { bgcolor: 'action.hover' },
                }}
              >
                <ListItemText
                  primary={group}
                  slotProps={{
                    primary: {
                      sx: {
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        letterSpacing: 0.9,
                        textTransform: 'uppercase',
                        color: hasActive ? 'primary.main' : 'text.disabled',
                      },
                    },
                  }}
                />
                {hasActive && (
                  <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: 'primary.main', mr: 0.75 }} />
                )}
                <ExpandMoreIcon
                  fontSize="small"
                  sx={{
                    color: 'text.secondary',
                    fontSize: 16,
                    transition: 'transform 0.2s',
                    transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
                  }}
                />
              </ListItemButton>

              {/* Items */}
              <Collapse in={open} timeout="auto" unmountOnExit>
                <List disablePadding sx={{ pl: 1 }}>
                  {items.map((item) => {
                    const active = location.pathname.startsWith(item.path);
                    return (
                      <ListItem key={item.path} disablePadding sx={{ mb: 0.5 }}>
                        <ListItemButton
                          component={NavLink}
                          to={item.path}
                          selected={active}
                          onClick={() => { if (isMobile) setSidebarOpen(false); }}
                          sx={{
                            borderRadius: 2,
                            minHeight: 40,
                            '&.Mui-selected': {
                              bgcolor: 'primary.main',
                              color: 'primary.contrastText',
                              '& .MuiListItemIcon-root': { color: 'primary.contrastText' },
                              '&:hover': { bgcolor: 'primary.dark' },
                            },
                          }}
                        >
                          <ListItemIcon sx={{ minWidth: 36, color: active ? 'inherit' : 'text.secondary' }}>
                            {iconMap[item.icon]}
                          </ListItemIcon>
                          <ListItemText
                            primary={item.label}
                            slotProps={{
                              primary: {
                                sx: { fontSize: '0.875rem', fontWeight: active ? 600 : 500 },
                              },
                            }}
                          />
                        </ListItemButton>
                      </ListItem>
                    );
                  })}
                </List>
              </Collapse>
            </Box>
          );
        })}
      </List>
    </Box>
  );

  // ── Mobile: temporary overlay drawer, always expanded ─────────────────────
  if (isMobile) {
    return (
      <Drawer
        variant="temporary"
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        ModalProps={{ keepMounted: true }}
        sx={{ '& .MuiDrawer-paper': { width: DRAWER_WIDTH } }}
      >
        {groupedDrawer}
      </Drawer>
    );
  }

  // ── Desktop: permanent drawer, toggles between rail (96px) and full (260px) ─
  // Width changes instantly (no transition): animating while the whole
  // drawer content remounts causes visible jank, an instant swap feels snappy.
  const desktopWidth = sidebarCollapsed ? DRAWER_RAIL : DRAWER_WIDTH;
  return (
    <Drawer
      variant="permanent"
      sx={{
        width: desktopWidth,
        flexShrink: 0,
        '& .MuiDrawer-paper': {
          width: desktopWidth,
          boxSizing: 'border-box',
          borderRight: `1px solid ${theme.palette.divider}`,
          overflowX: 'hidden',
        },
      }}
    >
      {sidebarCollapsed ? railDrawer : groupedDrawer}
    </Drawer>
  );
}

export { DRAWER_WIDTH, DRAWER_RAIL, DRAWER_COLLAPSED };
