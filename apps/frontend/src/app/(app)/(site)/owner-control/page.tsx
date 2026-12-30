import { Metadata } from 'next';
import { OwnerControlComponent } from '@gitroom/frontend/components/control-center/owner-control.component';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'SMCC-AI Owner Master Control',
  description: 'Platform owner governance, user roles, health, and publishing queue',
};

export default function OwnerControlPage() {
  return <OwnerControlComponent />;
}
