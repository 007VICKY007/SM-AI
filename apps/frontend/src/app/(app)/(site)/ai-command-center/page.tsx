import { Metadata } from 'next';
import { AiCommandCenterComponent } from '@gitroom/frontend/components/control-center/ai-command-center.component';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'SocialAI Control Center — AI Command Center',
  description: 'Claude AI Command Center and Human Approval Center',
};

export default function AiCommandCenterPage() {
  return <AiCommandCenterComponent />;
}
