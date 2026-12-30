import { Metadata } from 'next';
import { BulkStudioComponent } from '@gitroom/frontend/components/control-center/bulk-studio.component';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'SMCC-AI Bulk Studio',
  description: 'Bulk CSV/Excel upload, media upload, caption editor, and post preview',
};

export default function BulkStudioPage() {
  return <BulkStudioComponent />;
}
