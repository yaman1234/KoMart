import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Dialog,
  InputBase,
  keyframes,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Paper,
  Typography,
  useTheme,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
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
import DarkModeIcon from '@mui/icons-material/DarkMode';
import { useNavigate } from 'react-router-dom';
import { NAV_ITEMS } from '@/constants';
import { useAuthStore, useThemeStore } from '@/store';
import { getInitials } from '@/utils';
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

const popIn = keyframes({
  '0%': { opacity: 0, transform: 'translateY(-8px) scale(0.98)' },
  '100%': { opacity: 1, transform: 'translateY(0) scale(1)' },
});

interface SearchEntry {
  id: string;
  label: string;
  hint?: string;
  keywords: string;
  icon: React.ReactNode;
  action: () => void;
}

interface SearchCommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function SearchCommandPalette({ open, onClose }: SearchCommandPaletteProps) {
  const theme = useTheme();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const { mode, toggleMode } = useThemeStore();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const userRole = (user?.role ?? 'cashier') as UserRole;

  // Reset on each open and focus the input once the dialog has mounted
  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      // The dialog transition can steal focus, so focus after a short delay
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [open]);

  const go = (path: string) => {
    onClose();
    navigate(path);
  };

  const entries: SearchEntry[] = useMemo(() => {
    const navEntries: SearchEntry[] = NAV_ITEMS
      .filter((item) => (item.roles as readonly string[]).includes(userRole))
      .map((item) => ({
        id: `nav-${item.path}`,
        label: item.label,
        hint: item.path,
        keywords: `${item.label} ${item.path}`.toLowerCase(),
        icon: iconMap[item.icon] ?? <SearchIcon fontSize="small" />,
        action: () => go(item.path),
      }));

    const actionEntries: SearchEntry[] = [
      {
        id: 'action-theme',
        label: `Switch to ${mode === 'dark' ? 'light' : 'dark'} theme`,
        hint: 'Action',
        keywords: 'theme dark light mode toggle appearance',
        icon: <DarkModeIcon fontSize="small" />,
        action: () => {
          onClose();
          toggleMode();
        },
      },
      {
        id: 'action-notifications',
        label: 'Open Notifications',
        hint: 'Action',
        keywords: 'notifications alerts unread',
        icon: <NotificationsIcon fontSize="small" />,
        action: () => go('/notifications'),
      },
    ];

    return [...navEntries, ...actionEntries];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userRole, mode, onClose, toggleMode]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => e.keywords.includes(q));
  }, [entries, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  // Keep the highlighted row in view
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (!open) return null;

  const select = (index: number) => {
    const entry = filtered[index];
    if (entry) entry.action();
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      select(activeIndex);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      disableEnforceFocus
      slotProps={{
        backdrop: { sx: { backdropFilter: 'blur(2px)' } },
        paper: {
          sx: {
            position: 'absolute',
            top: { xs: 16, sm: 80 },
            m: 0,
            width: '100%',
            maxWidth: 560,
            borderRadius: 2.5,
            overflow: 'hidden',
            boxShadow: theme.shadows[18],
            animation: `${popIn} 0.15s ease-out`,
          },
        },
      }}
    >
      {/* Search input */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1.25,
          px: 2,
          py: 1.5,
          borderBottom: `1px solid ${theme.palette.divider}`,
        }}
      >
        <SearchIcon color="action" />
        <InputBase
          inputRef={inputRef}
          autoFocus
          fullWidth
          placeholder="Search pages and actions…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          sx={{ fontSize: '1rem' }}
        />
        <Typography
          variant="caption"
          sx={{
            border: `1px solid ${theme.palette.divider}`,
            borderRadius: 1,
            px: 0.75,
            py: 0.25,
            color: 'text.secondary',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          ESC
        </Typography>
      </Box>

      {/* Results */}
      <Box ref={listRef} sx={{ maxHeight: 380, overflowY: 'auto' }}>
        {filtered.length === 0 ? (
          <Box sx={{ py: 5, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              No results for “{query.trim()}”
            </Typography>
            <Typography variant="caption" color="text.disabled" sx={{ display: 'block', mt: 0.5 }}>
              Try a page name like “sales”, “reports”, or an action like “theme”
            </Typography>
          </Box>
        ) : (
          <List disablePadding dense>
            {filtered.map((entry, index) => (
              <ListItemButton
                key={entry.id}
                data-index={index}
                selected={index === activeIndex}
                onClick={() => select(index)}
                onMouseEnter={() => setActiveIndex(index)}
                sx={{
                  px: 2,
                  py: 1,
                  '&.Mui-selected': {
                    bgcolor: theme.palette.action.selected,
                    '& .MuiListItemIcon-root': { color: 'primary.main' },
                  },
                }}
              >
                <ListItemIcon sx={{ minWidth: 36, color: 'text.secondary' }}>
                  {entry.icon}
                </ListItemIcon>
                <ListItemText
                  primary={
                    <Typography variant="body2" sx={{ fontWeight: index === activeIndex ? 600 : 500 }}>
                      {entry.label}
                    </Typography>
                  }
                  secondary={entry.hint}
                />
              </ListItemButton>
            ))}
          </List>
        )}
      </Box>

      {/* Footer hints */}
      <Paper
        square
        elevation={0}
        variant="outlined"
        sx={{
          px: 2,
          py: 0.75,
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          borderColor: theme.palette.divider,
          bgcolor: theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.02)',
        }}
      >
        <Typography variant="caption" color="text.secondary">
          <Box component="kbd" sx={{ fontSize: '0.65rem', border: '1px solid', borderColor: 'divider', borderRadius: 0.5, px: 0.5, mr: 0.5 }}>↑ ↓</Box>
          navigate
        </Typography>
        <Typography variant="caption" color="text.secondary">
          <Box component="kbd" sx={{ fontSize: '0.65rem', border: '1px solid', borderColor: 'divider', borderRadius: 0.5, px: 0.5, mr: 0.5 }}>↵</Box>
          open
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
          {user ? `${user.name} (${getInitials(user.name)})` : ''}
        </Typography>
      </Paper>
    </Dialog>
  );
}
