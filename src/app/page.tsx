import { Heading, Text } from '@radix-ui/themes';

export default function HomePage() {
  return (
    <main style={{ padding: 24 }}>
      <Heading size="5">BenchStock</Heading>
      <Text size="2" color="gray">
        Backend API available under /api.
      </Text>
    </main>
  );
}
