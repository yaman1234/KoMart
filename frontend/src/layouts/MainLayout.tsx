import { useRef } from 'react';
import { Box, Container } from '@mui/material';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { useScrollRestoration } from '@/hooks/useScrollRestoration';

interface MainLayoutProps {
  title?: string;
}

export function MainLayout({ title }: MainLayoutProps) {
  const { pathname } = useLocation();
  const isPos = pathname === '/pos';
  const isFullWidth = isPos || pathname === '/products/bulk-add';
  const containerRef = useRef<HTMLDivElement | null>(null);

  useScrollRestoration(containerRef);

  return (
    <Box sx={{ display: 'flex', height: ['100vh', '100dvh'], bgcolor: 'background.default', overflow: 'hidden' }}>
      <Sidebar />
      <Box
        component="main"
        sx={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0,
          width: 0,
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        <TopBar title={title} />
        <Container
          ref={containerRef}
          id="main-scroll-container"
          maxWidth={false}
          disableGutters={isFullWidth}
          sx={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            minWidth: 0,
            overflow: 'auto',
            py: isFullWidth ? { xs: 1, sm: 1.5 } : { xs: 2, sm: 3 },
            px: isFullWidth ? { xs: 1, sm: 2 } : { xs: 1.5, sm: 2, md: 3 },
          }}
        >
          <Outlet />
        </Container>
      </Box>
    </Box>
  );
}
