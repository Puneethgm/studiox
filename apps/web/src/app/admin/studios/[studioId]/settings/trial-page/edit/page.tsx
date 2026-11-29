import { TrialPageEditor } from '../TrialPageEditor';

// The drag-and-drop builder, full content width and outside the Settings section menu (screen 36).
// It reads its data in the browser (see TrialPageEditor); the Trial page section links here.
export default async function TrialPageBuilderPage({ params }: { params: Promise<{ studioId: string }> }) {
  const { studioId } = await params;
  return <TrialPageEditor studioId={studioId} />;
}
