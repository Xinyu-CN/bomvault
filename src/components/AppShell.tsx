'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Box, Button, Flex, Heading, Separator, Text, Theme } from '@radix-ui/themes';
import {
  ArchiveIcon,
  BarChartIcon,
  Component1Icon,
  DashboardIcon,
  FileTextIcon,
  LayersIcon,
  MoonIcon,
  SunIcon,
} from '@radix-ui/react-icons';
import { BackupDialog } from './BackupDialog';

const NAV_ITEMS = [
  { href: '/', label: '工作台', icon: DashboardIcon },
  { href: '/inventory', label: '元器件与订单', icon: ArchiveIcon },
  { href: '/bom', label: 'BOM 选型台', icon: FileTextIcon },
  { href: '/builds', label: '焊接配料台', icon: LayersIcon },
  { href: '/pcb', label: '项目与 PCB', icon: Component1Icon },
  { href: '/analytics', label: '花销与试错', icon: BarChartIcon },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [appearance, setAppearance] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('benchstock-appearance');
      if (saved === 'dark' || saved === 'light') {
        setAppearance(saved);
      }
    } catch {
      // Ignore storage errors in restricted environments.
    }
  }, []);

  function toggleAppearance() {
    setAppearance((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      try {
        window.localStorage.setItem('benchstock-appearance', next);
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }

  return (
    <Theme appearance={appearance} accentColor="gray" grayColor="gray" radius="small" scaling="95%">
      <Flex style={{ minHeight: '100vh', backgroundColor: 'var(--color-background)' }}>
        <Flex
          direction="column"
          px="3"
          py="3"
          gap="3"
          style={{
            width: 212,
            flexShrink: 0,
            borderRight: '1px solid var(--gray-a4)',
            backgroundColor: 'var(--gray-2)',
            position: 'sticky',
            top: 0,
            height: '100vh',
            boxSizing: 'border-box',
          }}
        >
          <Box style={{ paddingInline: 10, paddingTop: 2, paddingBottom: 2 }}>
            <Heading size="3" weight="bold" style={{ letterSpacing: '-0.02em' }}>
              BenchStock
            </Heading>
            <Text as="div" size="1" color="gray" mt="1">
              BOM / 库存 / PCB 台账
            </Text>
          </Box>

          <Separator size="4" />

          <Flex direction="column" gap="1" asChild>
            <nav aria-label="主导航">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Button
                    key={item.href}
                    asChild
                    variant={active ? 'soft' : 'ghost'}
                    color="gray"
                    highContrast={active}
                    size="2"
                    style={{
                      justifyContent: 'flex-start',
                      width: '100%',
                      boxSizing: 'border-box',
                      margin: 0,
                      paddingInline: 10,
                      paddingBlock: 0,
                      height: 32,
                      fontWeight: active ? 600 : 400,
                    }}
                  >
                    <Link href={item.href}>
                      <Icon />
                      {item.label}
                    </Link>
                  </Button>
                );
              })}
            </nav>
          </Flex>

          <Flex direction="column" gap="1" style={{ marginTop: 'auto', paddingBottom: 56 }}>
            <Separator size="4" mb="2" />
            <BackupDialog />
            <Button
              variant="ghost"
              color="gray"
              size="2"
              onClick={toggleAppearance}
              style={{
                justifyContent: 'flex-start',
                width: '100%',
                boxSizing: 'border-box',
                margin: 0,
                paddingInline: 10,
                paddingBlock: 0,
                height: 32,
              }}
            >
              {appearance === 'light' ? <MoonIcon /> : <SunIcon />}
              {appearance === 'light' ? '深色模式' : '浅色模式'}
            </Button>
          </Flex>
        </Flex>

        <Flex direction="column" style={{ flex: 1, minWidth: 0 }}>
          {children}
        </Flex>
      </Flex>
    </Theme>
  );
}
