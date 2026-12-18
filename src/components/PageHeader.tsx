'use client';

import type { ReactNode } from 'react';
import { Flex, Heading, Text } from '@radix-ui/themes';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}

export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
  return (
    <Flex
      align="center"
      justify="between"
      gap="3"
      px="4"
      py="3"
      wrap="wrap"
      style={{
        minHeight: 54,
        borderBottom: '1px solid var(--gray-a4)',
        backgroundColor: 'var(--color-background)',
        position: 'sticky',
        top: 0,
        zIndex: 10,
      }}
    >
      <Flex align="baseline" gap="3" wrap="wrap" style={{ minWidth: 0 }}>
        <Heading size="4" weight="medium" style={{ letterSpacing: '-0.015em', whiteSpace: 'nowrap' }}>
          {title}
        </Heading>
        {subtitle ? (
          <Text size="1" color="gray" style={{ whiteSpace: 'nowrap' }}>
            {subtitle}
          </Text>
        ) : null}
      </Flex>
      {actions ? (
        <Flex align="center" gap="2" wrap="wrap">
          {actions}
        </Flex>
      ) : null}
    </Flex>
  );
}
