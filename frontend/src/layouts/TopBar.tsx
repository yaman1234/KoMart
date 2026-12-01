import {
  AppBar,
  Toolbar,
  IconButton,
  Button,
  Typography,
  Box,
  Avatar,
  Menu,
  MenuItem,
  Badge,
  Tooltip,
  useTheme,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import Brightness4Icon from '@mui/icons-material/Brightness4';
import Brightness7Icon from '@mui/icons-material/Brightness7';
import HomeIcon from '@mui/icons-material/Home';
import NotificationsIcon from '@mui/icons-material/Notifications';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore, useThemeStore, useUIStore } from '@/store';
import { authService } from '@/services';
import { showSuccess } from '@/utils/toast';
import { useNotifications, useMarkNotificationRead, useMarkAllNotificationsRead } from '@/hooks/useNotifications';
import { NotificationPanel } from '@/components/common/NotificationPanel';
import { TopBarAttendanceWidget } from '@/components/attendance/TopBarAttendanceWidget';
import { TopBarChecklistWidget } from '@/components/checklists/TopBarChecklistWidget';
import { getInitials } from '@/utils';
import { useIsMobile } from '@/hooks/useMediaQuery';

interface TopBarProps {
  title?: string;
}

export function TopBar({ title }: TopBarProps) {
  const theme = useTheme();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { user, logout } = useAuthStore();
  const { mode, toggleMode } = useThemeStore();
  const {
    toggleSidebar,
    notificationPanelOpen,
    setNotificationPanelOpen,
  } = useUIStore();
  const { data: notifications = [] } = useNotifications();
  const markReadMutation = useMarkNotificationRead();
  const markAllMutation = useMarkAllNotificationsRead();
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleLogout = async () => {
    await authService.logout();
    logout();
    showSuccess('Logged out successfully.');
    navigate('/login');
  };

  return (
    <>
      <AppBar
        position="sticky"
        elevation={0}
        sx={{
          bgcolor: 'background.paper',
          color: 'text.primary',
          borderBottom: `1px solid ${theme.palette.divider}`,
        }}
      >
        <Toolbar sx={{ gap: { xs: 0.5, sm: 1 }, px: { xs: 1, sm: 2 }, minHeight: { xs: 56, sm: 64 } }}>
          {isMobile && (
            <IconButton edge="start" onClick={toggleSidebar} aria-label="Open navigation menu">
              <MenuIcon />
            </IconButton>
          )}

          {title && (
            <Typography variant="h6" noWrap sx={{ fontWeight: 600, minWidth: 0, fontSize: { xs: '1rem', sm: '1.125rem' } }}>
              {title}
            </Typography>
          )}

          <Box sx={{ flex: 1, minWidth: 0 }} />

          <TopBarAttendanceWidget />
          <TopBarChecklistWidget />

          <Tooltip title="Go to Home">
            {isMobile ? (
              <IconButton onClick={() => navigate('/')} color="primary" size="small" aria-label="Go to Home">
                <HomeIcon />
              </IconButton>
            ) : (
              <Button
                startIcon={<HomeIcon />}
                onClick={() => navigate('/')}
                variant="contained"
                size="small"
              >
                Home
              </Button>
            )}
          </Tooltip>

          <Tooltip title="Toggle theme">
            <IconButton onClick={toggleMode}>
              {mode === 'dark' ? <Brightness7Icon /> : <Brightness4Icon />}
            </IconButton>
          </Tooltip>

          <Tooltip title="Notifications">
            <IconButton onClick={() => setNotificationPanelOpen(true)}>
              <Badge badgeContent={unreadCount} color="error">
                <NotificationsIcon />
              </Badge>
            </IconButton>
          </Tooltip>

          <IconButton onClick={(e) => setAnchorEl(e.currentTarget)}>
            <Avatar sx={{ width: 32, height: 32, bgcolor: 'primary.main', fontSize: '0.875rem' }}>
              {user ? getInitials(user.name) : '?'}
            </Avatar>
          </IconButton>

          <Menu
            anchorEl={anchorEl}
            open={Boolean(anchorEl)}
            onClose={() => setAnchorEl(null)}
            transformOrigin={{ horizontal: 'right', vertical: 'top' }}
            anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
          >
            <MenuItem disabled>
              <Box>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {user?.name}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {user?.email}
                </Typography>
              </Box>
            </MenuItem>
            <MenuItem onClick={() => { setAnchorEl(null); navigate('/settings'); }}>
              Settings
            </MenuItem>
            <MenuItem onClick={handleLogout}>Logout</MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      <NotificationPanel
        open={notificationPanelOpen}
        onClose={() => setNotificationPanelOpen(false)}
        notifications={notifications}
        onMarkRead={(id) => markReadMutation.mutate(id)}
        onMarkAllRead={() => markAllMutation.mutate()}
        markingAll={markAllMutation.isPending}
        onNavigate={(link) => {
          setNotificationPanelOpen(false);
          navigate(link);
        }}
      />
    </>
  );
}
