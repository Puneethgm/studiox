import { SectionSkeleton } from '../messaging/SectionSkeleton';

export default function Loading() {
  return <SectionSkeleton label="Loading integrations" cards={[2, 3]} />;
}
