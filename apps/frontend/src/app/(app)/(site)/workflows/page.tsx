import { Metadata } from 'next';
import { WorkflowMonitorComponent } from '@gitroom/frontend/components/control-center/workflow-monitor.component';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'SMCC-AI Workflows',
  description: 'Live n8n workflow execution monitor',
};

export default function WorkflowMonitorPage() {
  return <WorkflowMonitorComponent />;
}
