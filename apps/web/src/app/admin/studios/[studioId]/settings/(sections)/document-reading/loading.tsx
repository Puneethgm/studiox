import { SectionSkeleton } from '../messaging/SectionSkeleton';

export default function Loading() {
  return <SectionSkeleton label="Loading document reading" cards={[1, 1]} />;
}
