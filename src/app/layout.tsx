import type { Metadata } from 'next';
import { Theme } from '@radix-ui/themes';
import './globals.css';

export const metadata: Metadata = {
  title: 'BenchStock',
  description: 'BOM, component and PCB inventory',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <Theme appearance="light" accentColor="blue" grayColor="slate" radius="small" scaling="95%">
          {children}
        </Theme>
      </body>
    </html>
  );
}
