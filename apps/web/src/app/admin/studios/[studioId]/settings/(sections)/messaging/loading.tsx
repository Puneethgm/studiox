import { SectionSkeleton } from './SectionSkeleton';

export default function Loading() {
  return <SectionSkeleton label="Loading messages and AI timing" cards={[2, 2, 3, 3]} />;
}
